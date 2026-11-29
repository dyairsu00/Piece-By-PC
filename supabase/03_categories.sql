-- =====================================================================
-- Piece by PC  |  03: part categories (CPU, GPU, RAM, ...)
--
-- RUN THIS BEFORE uploading the new site files. The shop and admin pages
-- ask the database for products.category.
--
-- Safe to run more than once. It
--   1. adds products.category (text, required, default 'Other'),
--   2. gives existing products a best-guess category from their name
--      (only those still on 'Other'; review them in Admin > Products),
--   3. restricts the column to the eleven allowed names (Monitor included),
--   4. adds an index so category filters stay fast.
-- The allowed names must match js/categories.js.
-- =====================================================================

alter table public.products
  add column if not exists category text not null default 'Other';

update public.products set category = case
  when name ~* '(cpu cooler|cooler(?! master)|cooling|heatsink|radiator|\maio\M|thermal|\mfan\M)' then 'Cooling'
  when name ~* '(ryzen|threadripper|core i[3579]|core ultra|pentium|celeron|athlon|xeon|\mcpu\M|processor)' then 'CPU'
  when name ~* '(rtx|gtx|radeon|geforce|\mrx ?[0-9]|arc [ab][0-9]|graphics card|\mgpu\M)' then 'GPU'
  when name ~* '(ddr[345]|\mram\M|dimm|memory kit)' then 'RAM'
  when name ~* '(\mssd\M|nvme|m\.2|\mhdd\M|hard drive|hard disk|sata)' then 'Storage'
  when name ~* '(motherboard|mainboard|\m[abxzh][0-9]{2,3}m?\M.*(board|wifi|plus|pro))' then 'Motherboard'
  when name ~* '(power supply|\mpsu\M|[0-9]{3,4} ?w\M)' then 'Power Supply'
  when name ~* '(\mcase\M|chassis|tower|mid.?tower)' then 'Case'
  when name ~* '(monitor|\mfhd\M|\m(144|165|240)hz\M)' then 'Monitor'
  when name ~* '(keyboard|mouse|headset|webcam|speaker|mousepad)' then 'Peripherals'
  else 'Other'
end
where category = 'Other';

alter table public.products
  drop constraint if exists products_category_check;

alter table public.products
  add constraint products_category_check check (category in (
    'CPU','Motherboard','GPU','RAM','Storage','Monitor',
    'Power Supply','Case','Cooling','Peripherals','Other'
  ));

create index if not exists products_category_idx on public.products (category);
