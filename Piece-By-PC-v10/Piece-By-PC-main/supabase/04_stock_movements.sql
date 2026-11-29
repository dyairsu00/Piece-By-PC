-- =====================================================================
-- Piece by PC  |  04: item codes + stock history
--
-- RUN AFTER 01 (re-run it first, it now tags sales), 02 and 03.
-- Safe to run more than once.
--
-- What it does
--   1. products.item_code: a required, unique code such as CPU-0001.
--      Existing products get a code made from their category.
--      A duplicate code is rejected by the database (error 23505).
--   2. (Nothing to add: price >= 0 and stock >= 0 are already enforced by
--      the existing CHECK rules products_price_check / products_stock_check.)
--   3. stock_movements: one row for every change of products.stock
--      (opening stock, stock in, stock out, sale, correction), with the
--      quantity before and after, a reason, who did it and when.
--      It is a log: the website can read it (admins only) but nobody
--      can edit or delete rows from the browser.
--   4. A trigger writes the log row, so no stock change can skip it.
--   5. record_stock_movement(): the one function the Admin page calls
--      for Stock In, Stock Out and Correction. It locks the product
--      row, refuses to take stock below zero and updates the stock and
--      the log in one transaction.
-- =====================================================================

-- ---- 1. item codes --------------------------------------------------
alter table public.products add column if not exists item_code text;

-- Prefixes must match Categories in js/categories.js.
with numbered as (
  select id, category,
         row_number() over (order by id)
           + (select count(*) from public.products where item_code is not null) as rn
  from public.products
  where item_code is null
)
update public.products p
set item_code =
  case n.category
    when 'CPU'          then 'CPU'
    when 'Motherboard'  then 'MOB'
    when 'GPU'          then 'GPU'
    when 'RAM'          then 'RAM'
    when 'Storage'      then 'STO'
    when 'Monitor'      then 'MON'
    when 'Power Supply' then 'PSU'
    when 'Case'         then 'CAS'
    when 'Cooling'      then 'COL'
    when 'Peripherals'  then 'PER'
    else 'OTH'
  end || '-' || lpad(n.rn::text, 4, '0')
from numbered n
where p.id = n.id;

alter table public.products alter column item_code set not null;

alter table public.products drop constraint if exists products_item_code_format;
alter table public.products add constraint products_item_code_format
  check (item_code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$');

create unique index if not exists products_item_code_key
  on public.products (item_code);

-- ---- 2. quantity and price rules ------------------------------------
-- Already in the database: products_price_check (price >= 0) and
-- products_stock_check (stock >= 0). Nothing to add here.

-- ---- 3. the stock history table -------------------------------------
-- product_id gets the same type as products.id (read from the catalog),
-- so this works whatever type your products table uses.
do $$
declare
  v_type text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_type
  from pg_attribute a
  where a.attrelid = 'public.products'::regclass
    and a.attname = 'id' and not a.attisdropped;

  execute format($f$
    create table if not exists public.stock_movements (
      id               bigint generated always as identity primary key,
      product_id       %s references public.products (id) on delete set null,
      item_code        text not null,
      product_name     text not null,
      movement_type    text not null
                       check (movement_type in
                         ('initial','stock_in','stock_out','sale','adjustment')),
      quantity_change  integer not null check (quantity_change <> 0),
      stock_before     integer not null check (stock_before >= 0),
      stock_after      integer not null check (stock_after >= 0),
      reason           text,
      reference        text,
      created_by       uuid,
      created_at       timestamptz not null default now()
    )$f$, v_type);
end $$;

-- item_code and product_name are copied into each row, so the history
-- still makes sense after a product is renamed or deleted.

create index if not exists stock_movements_created_idx
  on public.stock_movements (created_at desc);
create index if not exists stock_movements_product_idx
  on public.stock_movements (product_id);

alter table public.stock_movements enable row level security;

drop policy if exists "stock_movements: admin read" on public.stock_movements;
create policy "stock_movements: admin read"
  on public.stock_movements for select to authenticated
  using (public.is_admin());

-- No insert/update/delete policy: only the trigger below writes rows.
revoke all on public.stock_movements from anon, authenticated;
grant select on public.stock_movements to authenticated;

-- ---- 4. the trigger that writes the log -----------------------------
-- record_stock_movement() and place_order() describe the change with
-- transaction-local settings (app.movement_type / _reason / _ref).
-- A plain edit of products.stock with no description is logged as a
-- 'adjustment'; a new product with stock is logged as 'initial'.
create or replace function public.log_stock_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before  integer;
  v_change  integer;
  v_type    text;
begin
  if tg_op = 'INSERT' then
    v_before := 0;
  else
    v_before := old.stock;
  end if;

  v_change := new.stock - v_before;
  if v_change = 0 then
    return new;
  end if;

  v_type := coalesce(
    nullif(current_setting('app.movement_type', true), ''),
    case when tg_op = 'INSERT' then 'initial' else 'adjustment' end
  );

  insert into public.stock_movements
    (product_id, item_code, product_name, movement_type,
     quantity_change, stock_before, stock_after,
     reason, reference, created_by)
  values
    (new.id, new.item_code, new.name, v_type,
     v_change, v_before, new.stock,
     nullif(current_setting('app.movement_reason', true), ''),
     nullif(current_setting('app.movement_ref', true), ''),
     auth.uid());

  return new;
end;
$$;

drop trigger if exists products_log_stock on public.products;
create trigger products_log_stock
  after insert or update of stock on public.products
  for each row execute function public.log_stock_change();

-- ---- 5. Stock In / Stock Out / Correction ---------------------------
--   stock_in    p_quantity is added            (1 or more)
--   stock_out   p_quantity is removed          (1 or more, never below 0)
--   adjustment  p_quantity is the NEW counted stock (0 or more);
--               a reason is required
create or replace function public.record_stock_movement(
  p_product_id text,
  p_type       text,
  p_quantity   integer,
  p_reason     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r         record;
  v_new     integer;
  v_reason  text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can change stock.';
  end if;

  if p_type not in ('stock_in', 'stock_out', 'adjustment') then
    raise exception 'Unknown movement type.';
  end if;

  if p_quantity is null or p_quantity < 0
     or (p_type <> 'adjustment' and p_quantity < 1) then
    raise exception 'Enter a whole number: 1 or more for stock in/out, 0 or more for a correction.';
  end if;

  if p_quantity > 100000 then
    raise exception 'That quantity is too large.';
  end if;

  if p_type = 'adjustment' and v_reason is null then
    raise exception 'A reason is required for a stock correction.';
  end if;

  select id, name, coalesce(stock, 0) as stock
  into r
  from public.products
  where id::text = p_product_id
  for update;

  if not found then
    raise exception 'Product not found.';
  end if;

  v_new := case p_type
             when 'stock_in'  then r.stock + p_quantity
             when 'stock_out' then r.stock - p_quantity
             else p_quantity
           end;

  if v_new < 0 then
    raise exception 'Not enough stock: % has % on hand, cannot remove %.',
      r.name, r.stock, p_quantity;
  end if;

  if v_new = r.stock then
    raise exception 'Stock is already %, nothing to change.', r.stock;
  end if;

  perform set_config('app.movement_type', p_type, true);
  perform set_config('app.movement_reason', coalesce(v_reason, ''), true);

  update public.products set stock = v_new where id = r.id;

  return jsonb_build_object(
    'product_id',   r.id,
    'stock_before', r.stock,
    'stock_after',  v_new
  );
end;
$$;

revoke all on function public.record_stock_movement(text, text, integer, text)
  from public, anon;
grant execute on function public.record_stock_movement(text, text, integer, text)
  to authenticated;
