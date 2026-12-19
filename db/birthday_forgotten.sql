-- Geburtstag vergessen: Das Geburtstagskind meldet am Tag nach dem eigenen Geburtstag, wer nicht gratuliert hat.
-- Für jedes gemeldete Mitglied wird "Geburtstag vergessen" aus dem Katalog gebucht (Betrag aus fee_types, Zusatz = Name des Geburtstagskindes,
-- birthday_member_id = Geburtstagskind). Danach geht eine Push-Meldung an alle.
-- Haben alle gratuliert, meldet das Geburtstagskind das ebenfalls (leere Liste): keine Buchung, aber eine Push-Meldung an alle.
-- Die Meldung ist nur am Tag nach dem Geburtstag möglich und nur einmal. Korrekturen macht der Admin (Buchung stornieren).

-- Merkt sich, dass das Geburtstagskind gemeldet hat (auch wenn alle gratuliert haben und nichts gebucht wird).
create table if not exists public.birthday_reports (
  member_id uuid not null references public.members(id) on delete cascade,
  birthday date not null,
  created_at timestamptz not null default now(),
  primary key (member_id, birthday)
);
alter table public.birthday_reports enable row level security;

-- Meldung des Geburtstagskindes. p_members: Namen der Mitglieder, die nicht gratuliert haben (leer = alle haben gratuliert).
create or replace function public.app_report_birthday(p_token text, p_members text[])
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare me public.members; today date := public._today(); fee numeric; names text[]; n int := 0; ids uuid[]; txt text; wanted int; body text;
begin
  me := public._auth_member(p_token);
  if me.birth_date is null or to_char(me.birth_date, 'MM-DD') <> to_char(today - 1, 'MM-DD') then
    raise exception 'Die Meldung ist nur am Tag nach deinem Geburtstag moeglich' using errcode = '55000'; end if;
  if exists (select 1 from public.birthday_reports where member_id = me.id and birthday = today - 1) then
    raise exception 'Du hast schon gemeldet, wer nicht gratuliert hat' using errcode = '23505'; end if;
  select coalesce(array_agg(distinct x), '{}') into names from unnest(coalesce(p_members, '{}')) x where x is not null and x <> '';
  wanted := coalesce(array_length(names, 1), 0);
  if wanted > 30 or me.name = any (names) then raise exception 'Ungueltige Auswahl' using errcode = '22023'; end if;
  select default_amount into fee from public.fee_types where name = 'Geburtstag vergessen';
  if fee is null then raise exception 'Katalog unvollstaendig' using errcode = '55000'; end if;
  if wanted > 0 then
    select array_agg(m.id order by m.name), array_agg(m.name order by m.name) into ids, names
      from public.members m where m.kind = 'member' and m.name = any (names);
    if coalesce(array_length(ids, 1), 0) <> wanted then raise exception 'Unbekanntes Mitglied' using errcode = '22023'; end if;
    insert into public.entries(entry_date, meeting_id, member_id, category, subcategory, birthday_member_id, amount, paid, source)
    select today, (select id from public.meetings where meeting_date = today), m.id, 'Geburtstag vergessen', me.name, me.id, fee, 0, 'app'
    from public.members m where m.id = any (ids);
    get diagnostics n = row_count;
    txt := case when n = 1 then names[1] else array_to_string(names[1:n - 1], ', ') || ' und ' || names[n] end;
    body := me.name || ' meldet: ' || txt || case when n = 1 then ' hat' else ' haben' end || ' nicht gratuliert ('
            || replace(to_char(fee, 'FM999990.00'), '.', ',') || ' € ' || case when n = 1 then '' else 'je ' end || 'Strafe).';
  else
    names := '{}';
    body := me.name || ' meldet: Alle haben zum Geburtstag gratuliert. Danke!';
  end if;
  insert into public.birthday_reports(member_id, birthday) values (me.id, today - 1);
  perform public._push_send(jsonb_build_array(jsonb_build_object(
    'title', case when n = 0 then 'Alle haben gratuliert' else 'Geburtstag vergessen' end, 'body', body)));
  return jsonb_build_object('count', n, 'amount', fee, 'members', to_jsonb(names));
end $function$;
revoke all on function public.app_report_birthday(text, text[]) from public;
grant execute on function public.app_report_birthday(text, text[]) to anon, authenticated;

-- Dashboard: Schlüssel "birthday_after": nächster Geburtstag strikt nach heute (für die Kachel, wenn heute jemand Geburtstag hat).
-- Dashboard: Schlüssel "bday_report". Nur am Tag nach dem eigenen Geburtstag gefüllt:
--   { date: Datum des Geburtstags, fee: Betrag, done: schon gemeldet, reported: [Namen, die nicht gratuliert haben] }
create or replace function public._dashboard_json(me members)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare n_members int; today date := public._today(); bday jsonb; base jsonb;
begin
  select count(*) into n_members from public.members where kind = 'member';
  base := public._dashboard_json_base(me);
  if me.birth_date is not null and to_char(me.birth_date, 'MM-DD') = to_char(today - 1, 'MM-DD') then
    select jsonb_build_object(
      'date', today - 1,
      'fee', (select default_amount from public.fee_types where name = 'Geburtstag vergessen'),
      'done', exists (select 1 from public.birthday_reports where member_id = me.id and birthday = today - 1),
      'reported', coalesce((select jsonb_agg(m.name order by m.name) from public.entries e join public.members m on m.id = e.member_id
                            where e.birthday_member_id = me.id and e.category = 'Geburtstag vergessen' and e.entry_date = today and e.source = 'app' and e.cancelled_at is null), '[]'::jsonb))
      into bday;
  end if;
  return base || jsonb_build_object('bday_report', bday,
    -- Laufende Nummer des angezeigten Stammtischs (ohne Ausfälle), für runde Jubiläen auf der Startseite
    'meeting_no', case when base->'meeting'->>'date' is not null then (select count(*) from public.meetings mt
        where coalesce(mt.note, '') not ilike 'AUSFALL%' and mt.meeting_date <= (base->'meeting'->>'date')::date) end,
    'birthday_after', (select jsonb_build_object('name', b.name, 'date', b.nd, 'turns', extract(year from age(b.nd, b.birth_date))::int)
        from (select m.name, m.birth_date,
                case when make_date(extract(year from today)::int, extract(month from m.birth_date)::int, extract(day from m.birth_date)::int) > today
                     then make_date(extract(year from today)::int, extract(month from m.birth_date)::int, extract(day from m.birth_date)::int)
                     else make_date(extract(year from today)::int + 1, extract(month from m.birth_date)::int, extract(day from m.birth_date)::int) end as nd
              from public.members m where m.kind = 'member' and m.birth_date is not null) b order by b.nd, b.name limit 1),
    'upcoming', coalesce((
    select jsonb_agg(jsonb_build_object(
      'date', u.meeting_date,
      'regular', public._first_friday_of(u.meeting_date),
      'chair', (select name from public.members where id = u.chair_id),
      'deadline_passed', public._deadline_passed(u.meeting_date),
      'absent', a.names, 'guests', g.list,
      'my_absent', me.name = any (select jsonb_array_elements_text(a.names)),
      'count', greatest(n_members - jsonb_array_length(a.names), 0) + jsonb_array_length(g.list)) order by u.meeting_date)
    from public._upcoming_meetings() u
    cross join lateral (select coalesce(jsonb_agg(m.name order by m.name), '[]'::jsonb) names
      from public.entries e join public.members m on m.id = e.member_id
      where e.meeting_id = u.id and e.cancelled_at is null and e.category in ('Abwesenheit (1x)','Abwesenheit unentschuldigt')) a
    cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('guest', e.subcategory, 'host', m.name) order by m.name), '[]'::jsonb) list
      from public.entries e join public.members m on m.id = e.member_id
      where e.meeting_id = u.id and e.cancelled_at is null and e.category in ('Gastbeitrag','Gast unangemeldet')) g), '[]'::jsonb));
end $function$;
