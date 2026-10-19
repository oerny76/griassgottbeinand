-- Live-Suche nach Locations (Vorschläge beim Tippen, Bierdeggl und Location eintragen).
-- Treffer im Namen oder Ort, Namensanfang zuerst, höchstens 8 Stück.
create or replace function public.app_search_locations(p_token text, p_q text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare q text := btrim(coalesce(p_q, ''));
begin
  perform public._auth_member(p_token);
  if length(q) < 1 then return '[]'::jsonb; end if;
  q := replace(replace(replace(left(q, 80), '\', '\\'), '%', '\%'), '_', '\_');
  return coalesce((
    select jsonb_agg(jsonb_build_object('name', x.name, 'city', x.city) order by x.rank, x.name)
    from (
      select l.name, l.city, case when l.name ilike q || '%' then 0 when l.name ilike '%' || q || '%' then 1 else 2 end as rank
      from public.locations l
      where l.name ilike '%' || q || '%' or coalesce(l.city, '') ilike '%' || q || '%'
      order by 3, 1 limit 8
    ) x), '[]'::jsonb);
end $function$;
grant execute on function public.app_search_locations(text, text) to anon, authenticated;
