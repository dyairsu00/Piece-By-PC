-- =====================================================================
-- Piece by PC  |  02: row-level security lock-down
--
-- RUN ORDER: run 01_place_order.sql first, deploy the v6 site, and confirm
-- that placing an order works. Only then run this.
--
-- STEP A: look at your current policies first (they are replaced below):
--     select tablename, policyname, cmd, roles
--     from pg_policies
--     where schemaname = 'public'
--       and tablename in ('products','orders','order_items','profiles')
--     order by tablename, cmd;
--
-- Then run this whole file. It drops EVERY existing policy on those four
-- tables and recreates a minimal set, so it is idempotent.
--
-- If you have other tables or custom rules (e.g. a support inbox), they are
-- not touched.
-- =====================================================================

-- ---- drop all existing policies on the four tables -------------------
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('products','orders','order_items','profiles')
  loop
    execute format('drop policy %I on %I.%I',
                   p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

alter table public.products    enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;
alter table public.profiles    enable row level security;

-- ---- products: everyone browses available items; admins manage -------
create policy "products: public read available"
  on public.products for select
  to anon, authenticated
  using (is_available = true or public.is_admin());

create policy "products: admin insert"
  on public.products for insert to authenticated
  with check (public.is_admin());

create policy "products: admin update"
  on public.products for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "products: admin delete"
  on public.products for delete to authenticated
  using (public.is_admin());

-- ---- orders: customers read their own; only admins change status -----
-- (No insert policy: orders are created ONLY by place_order().)
create policy "orders: read own or admin"
  on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy "orders: admin update"
  on public.orders for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---- order_items: read through the parent order; no client writes -----
create policy "order_items: read own or admin"
  on public.order_items for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.orders o
      where o.id = order_items.order_id and o.user_id = auth.uid()
    )
  );

-- ---- profiles: own row (or admin); role is protected by a trigger -----
create policy "profiles: read own or admin"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy "profiles: update own or admin"
  on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Nobody but an admin (or the SQL editor / service role) may change a role.
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null          -- SQL editor / service role pass
     and not public.is_admin() then
    raise exception 'Only an admin can change roles.';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- ---- note: INSERT on profiles ----------------------------------------
-- New profiles are normally created by your signup trigger on auth.users
-- (security definer), which bypasses these policies. If your app instead
-- inserts the profile from the browser, add:
--   create policy "profiles: insert own" on public.profiles
--     for insert to authenticated with check (id = auth.uid() and role = 'customer');

-- ---- name-to-email lookup used by the login page ---------------------
-- get_login_email(p_name) lets anyone turn a name into an email address.
-- Safest fix: remove name login, then:
--     drop function if exists public.get_login_email(text);
-- (and drop the "name or email" lookup in js/login.js).
