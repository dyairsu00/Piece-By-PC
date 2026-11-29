-- =====================================================================
-- Piece by PC  |  01: secure order placement   (safe to run: additive)
--
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.
--
-- What it does
--   * place_order(items, address): the ONLY way the shop creates an order.
--     The server reads real prices and stock, so the browser can no longer
--     choose its own price. Order, items and stock change succeed or fail
--     together (one transaction).
--   * is_admin(): helper used by the lock-down script (02).
--
-- Assumed columns (matches what the app already reads/writes)
--   products(id, name, price, stock, is_available)
--   orders(id, user_id, total_amount, status, shipping_address,
--          estimated_arrival, created_at)
--   order_items(order_id, product_id, product_name, unit_price,
--               quantity, subtotal)
--   profiles(id, role)
-- =====================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;


create or replace function public.place_order(p_items jsonb, p_address jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user      uuid := auth.uid();
  v_order     public.orders%rowtype;
  v_total     numeric(12,2) := 0;
  v_count     int;
  v_key       text;
  r           record;
  v_items     jsonb;
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.';
  end if;

  if jsonb_array_length(p_items) > 100 then
    raise exception 'Too many items in one order.';
  end if;

  -- Delivery address: every field required, text only.
  if p_address is null or jsonb_typeof(p_address) <> 'object' then
    raise exception 'Delivery address needed.';
  end if;

  foreach v_key in array array[
    'recipient_name','contact_number','street',
    'barangay','city','province','postal_code'
  ] loop
    if coalesce(btrim(p_address ->> v_key), '') = '' then
      raise exception 'Delivery address needed: % is missing.', v_key;
    end if;
  end loop;

  -- Clean address: keep only the known keys, trimmed, length-limited.
  p_address := (
    select jsonb_object_agg(k, left(btrim(p_address ->> k), 200))
    from unnest(array[
      'recipient_name','contact_number','street',
      'barangay','city','province','postal_code'
    ]) as k
  );

  -- Validate quantities, then merge duplicate product lines.
  create temporary table _po_lines (
    pid text primary key,
    qty int not null
  ) on commit drop;

  insert into _po_lines (pid, qty)
  select (e ->> 'id'),
         sum( case
                when (e ->> 'quantity') ~ '^[0-9]{1,4}$'
                     and (e ->> 'quantity')::int between 1 and 1000
                then (e ->> 'quantity')::int
                else null
              end )
  from jsonb_array_elements(p_items) as e
  where (e ->> 'id') is not null
  group by (e ->> 'id')
  having sum( case
                when (e ->> 'quantity') ~ '^[0-9]{1,4}$'
                     and (e ->> 'quantity')::int between 1 and 1000
                then (e ->> 'quantity')::int
                else null
              end ) is not null;

  select count(*) into v_count from _po_lines;
  if v_count <> (select count(distinct e ->> 'id')
                 from jsonb_array_elements(p_items) e) then
    raise exception 'Invalid quantity in cart.';
  end if;

  -- Lock the product rows (consistent order avoids deadlocks) and check them.
  for r in
    select p.id, p.name, p.price, p.stock, p.is_available, l.qty
    from public.products p
    join _po_lines l on l.pid = p.id::text
    order by p.id
    for update of p
  loop
    if not coalesce(r.is_available, false) then
      raise exception '% is no longer available.', r.name;
    end if;
    if coalesce(r.stock, 0) < r.qty then
      raise exception 'Not enough stock for %: % left.', r.name, coalesce(r.stock, 0);
    end if;
    v_total := v_total + r.price * r.qty;
  end loop;

  if (select count(*)
      from public.products p join _po_lines l on l.pid = p.id::text) <> v_count then
    raise exception 'A product in your cart no longer exists.';
  end if;

  insert into public.orders
    (user_id, total_amount, status, shipping_address, estimated_arrival, created_at)
  values
    (v_user, v_total, 'Pending', p_address, current_date + 5, now())
  returning * into v_order;

  insert into public.order_items
    (order_id, product_id, product_name, unit_price, quantity, subtotal)
  select v_order.id, p.id, p.name, p.price, l.qty, p.price * l.qty
  from public.products p
  join _po_lines l on l.pid = p.id::text;

  -- Describe the change for the stock history trigger (file 04).
  -- Harmless if file 04 has not been run yet.
  perform set_config('app.movement_type', 'sale', true);
  perform set_config('app.movement_reason', 'Customer order', true);
  perform set_config('app.movement_ref', 'PPC-' || v_order.id::text, true);

  update public.products p
  set stock = p.stock - l.qty
  from _po_lines l
  where l.pid = p.id::text;

  select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) into v_items
  from public.order_items i
  where i.order_id = v_order.id;

  return jsonb_build_object('order', to_jsonb(v_order), 'items', v_items);
end;
$$;

revoke all on function public.place_order(jsonb, jsonb) from public, anon;
grant execute on function public.place_order(jsonb, jsonb) to authenticated;
