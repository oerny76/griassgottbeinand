-- Wunschliste "Da sollten wir mal hin" und Daten für die Stammtisch-Landkarte.
-- Lesen und Schreiben nur über die Funktionen mit Token. Ein Wunsch verschwindet aus der Liste, sobald ein Stammtisch dort war.
create table if not exists public.location_wishes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  note text not null default '' check (char_length(note) <= 140),
  author_id uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists location_wishes_name_idx on public.location_wishes (lower(name));
alter table public.location_wishes enable row level security;
revoke all on public.location_wishes from anon, authenticated;

create table if not exists public.wish_votes (
  wish_id uuid not null references public.location_wishes(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  primary key (wish_id, member_id)
);
alter table public.wish_votes enable row level security;
revoke all on public.wish_votes from anon, authenticated;

create or replace function public._wish_visited(w public.location_wishes)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from public.meetings m join public.locations l on l.id = m.location_id
    where lower(l.name) = lower(w.name) and m.meeting_date >= w.created_at::date and m.meeting_date < public._today())
$function$;
revoke all on function public._wish_visited(public.location_wishes) from public, anon, authenticated;

create or replace function public.app_places(p_token text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  return jsonb_build_object(
    'map', coalesce((
      select jsonb_agg(jsonb_build_object('name', l.name, 'city', l.city, 'lat', l.lat, 'lon', l.lon, 'visits', v.visits, 'last', v.last_visit,
        'avg', (select round((avg(food) + avg(drinks) + avg(service) + avg(ambience) + avg(value_for_money)) / 5, 1) from public.ratings r where r.location_id = l.id)))
      from public.locations l
      join (select location_id, count(*) visits, max(meeting_date) last_visit from public.meetings
            where meeting_date < public._today() and location_id is not null group by 1) v on v.location_id = l.id
      where l.lat is not null and l.name <> 'Webstammtisch @home'), '[]'::jsonb),
    'wishes', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'note', w.note,
        'author', (select name from public.members where id = w.author_id),
        'votes', (select count(*) from public.wish_votes x where x.wish_id = w.id),
        'voted', exists (select 1 from public.wish_votes x where x.wish_id = w.id and x.member_id = me.id),
        'can_delete', coalesce(me.is_admin or w.author_id = me.id, false))
        order by (select count(*) from public.wish_votes x where x.wish_id = w.id) desc, w.created_at)
      from public.location_wishes w where not public._wish_visited(w)), '[]'::jsonb));
end $function$;

create or replace function public.app_wish_add(p_token text, p_name text, p_note text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token); wid uuid;
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); nt text := btrim(coalesce(p_note, ''));
begin
  if char_length(nm) not between 2 and 80 or char_length(nt) > 140 then
    raise exception 'Bitte einen Namen (2 bis 80 Zeichen) angeben' using errcode = '22023'; end if;
  delete from public.location_wishes w where lower(w.name) = lower(nm) and public._wish_visited(w);
  if exists (select 1 from public.location_wishes where lower(name) = lower(nm)) then
    raise exception 'Steht schon auf der Liste' using errcode = '23505'; end if;
  insert into public.location_wishes(name, note, author_id) values (nm, nt, me.id) returning id into wid;
  insert into public.wish_votes(wish_id, member_id) values (wid, me.id);
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.app_wish_vote(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  delete from public.wish_votes where wish_id = p_id and member_id = me.id;
  if not found then
    insert into public.wish_votes(wish_id, member_id) select id, me.id from public.location_wishes where id = p_id on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.app_wish_delete(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  delete from public.location_wishes where id = p_id and (me.is_admin or author_id = me.id);
  if not found then raise exception 'Nicht berechtigt' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.app_places(text), public.app_wish_add(text, text, text), public.app_wish_vote(text, uuid), public.app_wish_delete(text, uuid) from public;
grant execute on function public.app_places(text), public.app_wish_add(text, text, text), public.app_wish_vote(text, uuid), public.app_wish_delete(text, uuid) to anon, authenticated;

-- Einmaliger Nachlauf: Koordinaten für schon besuchte Locations, eine pro Minute (Edge Function "geocode", OpenStreetMap-Suche).
-- Jede wird nur einmal versucht (geo_tried). Ist nichts mehr offen, entfernt sich der Zeitplan selbst.
alter table public.locations add column if not exists geo_tried timestamptz;
create or replace function public._geocode_backfill()
returns void language plpgsql security definer set search_path to 'public' as $function$
declare cfg public.push_config; lid uuid;
begin
  select * into cfg from public.push_config where id = 1;
  if cfg.id is null then return; end if;
  select l.id into lid from public.locations l
    where l.lat is null and l.geo_tried is null and (l.street is not null or l.city is not null) and l.name <> 'Webstammtisch @home'
      and exists (select 1 from public.meetings m where m.location_id = l.id)
    order by l.name limit 1;
  if lid is null then perform cron.unschedule('geocode_backfill'); return; end if;
  update public.locations set geo_tried = now() where id = lid;
  perform net.http_post(
    url := 'https://iyaxsxxkyxjxkffqtnmn.supabase.co/functions/v1/geocode',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('secret', cfg.hook_secret, 'location_id', lid),
    timeout_milliseconds := 30000);
end $function$;
revoke all on function public._geocode_backfill() from public, anon, authenticated;
select cron.unschedule('geocode_backfill') where exists (select 1 from cron.job where jobname = 'geocode_backfill');
-- Zeitplan bewusst nicht aktiv: Aus Supabase heraus lehnen die Suchdienste derzeit ab (Stand 22.12.2026). Zum Starten:
-- select cron.schedule('geocode_backfill', '* * * * *', 'select public._geocode_backfill()');

-- Koordinaten für neu eingetragene Locations: Das Handy des Vorsitzes sucht sie bei Photon (places.js), weil die Suchdienste
-- Anfragen aus Supabase heraus ablehnen. Gesetzt wird nur, was noch leer ist, und nur für neue Locations (kommender Termin, noch nie besucht).
create or replace function public.app_geo_todo(p_token text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select l.id, l.name, l.street, l.zip, l.city from public.locations l
    where l.lat is null and l.name <> 'Webstammtisch @home'
      and exists (select 1 from public.meetings m where m.location_id = l.id and m.meeting_date >= public._today())
      and not exists (select 1 from public.meetings m where m.location_id = l.id and m.meeting_date < public._today())
    limit 3) x), '[]'::jsonb);
end $function$;

create or replace function public.app_geo_set(p_token text, p_id uuid, p_lat double precision, p_lon double precision)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  update public.locations l set lat = p_lat, lon = p_lon
    where l.id = p_id and l.lat is null and p_lat is not null and p_lon is not null
      and exists (select 1 from public.meetings m where m.location_id = l.id and m.meeting_date >= public._today())
      and not exists (select 1 from public.meetings m where m.location_id = l.id and m.meeting_date < public._today());
  return jsonb_build_object('ok', found);
end $function$;

revoke all on function public.app_geo_todo(text), public.app_geo_set(text, uuid, double precision, double precision) from public;
grant execute on function public.app_geo_todo(text), public.app_geo_set(text, uuid, double precision, double precision) to anon, authenticated;
