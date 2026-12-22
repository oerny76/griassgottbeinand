-- Zitatebuch: Sprüche vom Stammtisch, die anderen geben 😂, einmal pro Woche (Freitag 17 Uhr) geht einer als Push an alle.
-- Regeln: Eintragen am Stammtischtag und am Tag danach. Löschen darf, wer eingetragen hat, wer zitiert wird, und der Admin.
-- Lesen und Schreiben nur über die Funktionen mit Token. Push über public._push_send (siehe push.sql).
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  meeting_date date not null,
  body text not null check (char_length(body) between 1 and 200),
  said_by_id uuid references public.members(id) on delete set null,
  said_by text not null check (char_length(said_by) between 1 and 40),
  author_id uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  pushed_at timestamptz
);
alter table public.quotes enable row level security;
revoke all on public.quotes from anon, authenticated;

create table if not exists public.quote_laughs (
  quote_id uuid not null references public.quotes(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  primary key (quote_id, member_id)
);
alter table public.quote_laughs enable row level security;
revoke all on public.quote_laughs from anon, authenticated;

-- Stammtisch, zu dem gerade eingetragen werden kann: heute oder gestern, ohne Ausfall.
create or replace function public._quote_date()
returns date language sql stable security definer set search_path to 'public' as $function$
  select max(meeting_date) from public.meetings
  where meeting_date between public._today() - 1 and public._today() and coalesce(note, '') not ilike 'AUSFALL%'
$function$;
revoke all on function public._quote_date() from public, anon, authenticated;

create or replace function public.app_quotes(p_token text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  return jsonb_build_object(
    'add_date', public._quote_date(),
    'week', (select id from public.quotes where pushed_at > now() - interval '7 days' order by pushed_at desc limit 1),
    'quotes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'date', q.meeting_date, 'text', q.body, 'by', q.said_by,
        'author', (select name from public.members where id = q.author_id),
        'laughs', (select count(*) from public.quote_laughs l where l.quote_id = q.id),
        'laughed', exists (select 1 from public.quote_laughs l where l.quote_id = q.id and l.member_id = me.id),
        'can_delete', coalesce(me.is_admin or q.author_id = me.id or q.said_by_id = me.id, false))
        order by q.meeting_date desc, q.created_at)
      from public.quotes q), '[]'::jsonb));
end $function$;

create or replace function public.app_quote_add(p_token text, p_text text, p_by text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token); d date := public._quote_date();
  txt text := btrim(coalesce(p_text, '')); who text := btrim(coalesce(p_by, '')); who_id uuid;
begin
  if d is null then raise exception 'Sprueche gehen nur am Stammtischtag und am Tag danach' using errcode = '55000'; end if;
  if char_length(txt) not between 1 and 200 or char_length(who) not between 1 and 40 then
    raise exception 'Bitte Spruch (bis 200 Zeichen) und Namen angeben' using errcode = '22023'; end if;
  select id into who_id from public.members where kind = 'member' and name = who;
  insert into public.quotes(meeting_date, body, said_by_id, said_by, author_id) values (d, txt, who_id, who, me.id);
  return jsonb_build_object('ok', true);
end $function$;

-- 😂 geben oder zurücknehmen.
create or replace function public.app_quote_laugh(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  delete from public.quote_laughs where quote_id = p_id and member_id = me.id;
  if not found then
    insert into public.quote_laughs(quote_id, member_id) select id, me.id from public.quotes where id = p_id on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.app_quote_delete(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me public.members := public._auth_member(p_token);
begin
  delete from public.quotes where id = p_id and (me.is_admin or author_id = me.id or said_by_id = me.id);
  if not found then raise exception 'Nicht berechtigt' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.app_quotes(text), public.app_quote_add(text, text, text), public.app_quote_laugh(text, uuid), public.app_quote_delete(text, uuid) from public;
grant execute on function public.app_quotes(text), public.app_quote_add(text, text, text), public.app_quote_laugh(text, uuid), public.app_quote_delete(text, uuid) to anon, authenticated;

-- Spruch der Woche: der noch nicht verschickte mit den meisten 😂. Gibt es keinen, ein alter als "Weißt du noch?" (frühestens nach 8 Wochen wieder).
-- Leeres Buch: nichts. Der Zeitplan läuft um 15 und 16 Uhr UTC, gesendet wird nur, wenn es in Deutschland 17 Uhr ist (Sommer- und Winterzeit).
create or replace function public._push_weekly_quote()
returns void language plpgsql security definer set search_path to 'public' as $function$
declare q public.quotes; fresh boolean := true;
begin
  if extract(hour from now() at time zone 'Europe/Berlin') <> 17 then return; end if;
  select * into q from public.quotes x where x.pushed_at is null
    order by (select count(*) from public.quote_laughs l where l.quote_id = x.id) desc, x.created_at desc limit 1;
  if q.id is null then
    fresh := false;
    select * into q from public.quotes x where x.pushed_at < now() - interval '56 days' order by random() limit 1;
  end if;
  if q.id is null then return; end if;
  update public.quotes set pushed_at = now() where id = q.id;
  perform public._push_send(jsonb_build_array(jsonb_build_object(
    'title', case when fresh then 'Spruch der Woche' else 'Weißt du noch?' end,
    'body', '„' || q.body || '“ (' || q.said_by || ', ' || to_char(q.meeting_date, 'DD.MM.YYYY') || ')')));
end $function$;
revoke all on function public._push_weekly_quote() from public, anon, authenticated;

select cron.unschedule('push_weekly_quote') where exists (select 1 from cron.job where jobname = 'push_weekly_quote');
select cron.schedule('push_weekly_quote', '0 15,16 * * 5', 'select public._push_weekly_quote()');
