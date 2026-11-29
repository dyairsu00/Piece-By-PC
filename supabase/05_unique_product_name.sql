-- =====================================================================
-- Piece by PC  |  05: no two products with the same name
--
-- RUN AFTER 04. Safe to run more than once.
--
-- Names are compared ignoring capital letters and spaces at the ends, so
-- "RTX 4060", "rtx 4060" and " RTX 4060 " count as the same name.
--
-- If products with the same name ALREADY exist, this script stops and lists
-- them. Rename or delete the extras (Admin > Products), then run it again.
-- To look at them first:
--     select lower(btrim(name)) as name, count(*), array_agg(item_code)
--     from public.products
--     group by 1 having count(*) > 1;
-- =====================================================================

do $$
declare
  v_dupes text;
begin
  select string_agg(format('%s (%s items: %s)', n, c, codes), '; ')
  into v_dupes
  from (
    select lower(btrim(name)) as n,
           count(*) as c,
           string_agg(item_code, ', ' order by item_code) as codes
    from public.products
    group by lower(btrim(name))
    having count(*) > 1
  ) d;

  if v_dupes is not null then
    raise exception 'Duplicate product names found, fix them first: %', v_dupes;
  end if;
end $$;

create unique index if not exists products_name_unique
  on public.products (lower(btrim(name)));
