-- =====================================================================
--  BAR GESTIÓN · Script completo de base de datos para Supabase
--  Crea las tablas, los cálculos automáticos, la seguridad por rol
--  (Row Level Security) y activa Realtime.
--
--  Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
--  Se puede volver a ejecutar sin perder datos (sirve para actualizar).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. USUARIOS Y ROLES
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  role        text not null default 'empleado' check (role in ('dueno', 'empleado')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ¿El usuario actual es el dueño?
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'dueno' and active
  );
$$;

-- ¿El usuario actual es parte del personal (dueño o empleado activo)?
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active
  );
$$;

-- Cada usuario nuevo de Supabase recibe un perfil.
-- El PRIMER usuario que se crea queda como dueño; los demás, como empleados.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    case when exists (select 1 from public.profiles where role = 'dueno') then 'empleado' else 'dueno' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Si ya había usuarios creados antes de correr este script, se les crea el perfil.
insert into public.profiles (id, email, full_name, role)
select u.id, u.email, split_part(u.email, '@', 1), 'empleado'
from auth.users u
on conflict (id) do nothing;

update public.profiles set role = 'dueno'
where id = (select id from public.profiles order by created_at limit 1)
  and not exists (select 1 from public.profiles where role = 'dueno');

-- ---------------------------------------------------------------------
-- 2. AJUSTES DEL LOCAL (una sola fila)
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  id                int primary key default 1 check (id = 1),
  bar_name          text    not null default 'Mi Bar',
  kitchen_enabled   boolean not null default true,
  table_count       int     not null default 20 check (table_count between 1 and 200),
  day_cutoff_hour   int     not null default 6 check (day_cutoff_hour between 0 and 12),
  low_margin_pct    numeric not null default 30 check (low_margin_pct between 0 and 100),
  kitchen_warn_min  int     not null default 10 check (kitchen_warn_min > 0),
  kitchen_late_min  int     not null default 20 check (kitchen_late_min > 0),
  updated_at        timestamptz not null default now()
);
-- Pedidos por link (WhatsApp) y delivery
alter table public.settings add column if not exists online_orders_enabled boolean not null default true;
alter table public.settings add column if not exists delivery_enabled boolean not null default true;
alter table public.settings add column if not exists delivery_fee numeric(12, 2) not null default 0;
alter table public.settings add column if not exists whatsapp_number text not null default '';
alter table public.settings add column if not exists transfer_info text not null default '';
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- Día de trabajo actual (hora de Argentina). Si el bar cierra a la madrugada,
-- lo vendido antes de la "hora de corte" cuenta para el día anterior.
create or replace function public.current_business_day()
returns date language sql stable security definer set search_path = public as $$
  select ((now() at time zone 'America/Argentina/Buenos_Aires')
          - make_interval(hours => coalesce((select day_cutoff_hour from public.settings where id = 1), 6)))::date;
$$;

-- ---------------------------------------------------------------------
-- 3. MENÚ
-- ---------------------------------------------------------------------
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  sort_order  int  not null default 0,
  to_kitchen  boolean not null default true,              -- ¿se muestra en cocina?
  kind        text not null default 'comida' check (kind in ('comida', 'bebida', 'otro')),
  created_at  timestamptz not null default now()
);

create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id) on delete restrict,
  name        text not null,
  price       numeric(12, 2) not null default 0 check (price >= 0),
  in_stock    boolean not null default true,
  active      boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists products_category_idx on public.products (category_id);

-- ---------------------------------------------------------------------
-- 4. COSTOS, INSUMOS Y RECETAS (solo dueño)
-- ---------------------------------------------------------------------
create table if not exists public.supplies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  unit        text not null check (unit in ('kg', 'litro', 'unidad')),
  price       numeric(12, 2) not null default 0 check (price >= 0),   -- precio por kg, litro o unidad
  updated_at  timestamptz not null default now()
);

create table if not exists public.product_costs (
  product_id  uuid primary key references public.products (id) on delete cascade,
  cost_mode   text not null default 'manual' check (cost_mode in ('manual', 'receta')),
  manual_cost numeric(12, 2) not null default 0 check (manual_cost >= 0),
  cost        numeric(12, 2) not null default 0,                     -- costo actual (calculado)
  updated_at  timestamptz not null default now()
);

create table if not exists public.recipe_items (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id) on delete cascade,
  supply_id   uuid not null references public.supplies (id) on delete restrict,
  quantity    numeric(12, 4) not null check (quantity > 0)           -- en la unidad del insumo
);
create index if not exists recipe_items_product_idx on public.recipe_items (product_id);
create index if not exists recipe_items_supply_idx on public.recipe_items (supply_id);

-- Calcula el costo del producto antes de guardarlo.
create or replace function public.compute_product_cost()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cost_mode = 'receta' then
    select coalesce(round(sum(ri.quantity * s.price), 2), 0) into new.cost
    from public.recipe_items ri join public.supplies s on s.id = ri.supply_id
    where ri.product_id = new.product_id;
  else
    new.cost := new.manual_cost;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists product_costs_compute on public.product_costs;
create trigger product_costs_compute
  before insert or update on public.product_costs
  for each row execute function public.compute_product_cost();

-- Cada producto nuevo recibe su fila de costo.
create or replace function public.create_product_cost_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_costs (product_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists products_create_cost on public.products;
create trigger products_create_cost
  after insert on public.products
  for each row execute function public.create_product_cost_row();

insert into public.product_costs (product_id)
select id from public.products on conflict do nothing;

-- Si cambia una receta, se recalcula el costo del producto.
create or replace function public.recipe_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.product_costs set updated_at = now()
  where product_id in (
    select (case when tg_op = 'DELETE' then old.product_id else new.product_id end)
    union select (case when tg_op = 'UPDATE' then old.product_id end)
  );
  return null;
end;
$$;
drop trigger if exists recipe_items_changed on public.recipe_items;
create trigger recipe_items_changed
  after insert or update or delete on public.recipe_items
  for each row execute function public.recipe_changed();

-- Si cambia el precio de un insumo, se recalculan todos los productos que lo usan.
create or replace function public.supply_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists supplies_touch on public.supplies;
create trigger supplies_touch
  before update on public.supplies
  for each row execute function public.supply_changed();

create or replace function public.supply_price_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.product_costs set updated_at = now()
  where product_id in (select product_id from public.recipe_items where supply_id = new.id);
  return null;
end;
$$;
drop trigger if exists supplies_recalc on public.supplies;
create trigger supplies_recalc
  after update of price on public.supplies
  for each row execute function public.supply_price_changed();

-- ---------------------------------------------------------------------
-- 5. PEDIDOS
-- ---------------------------------------------------------------------
create table if not exists public.daily_counters (
  day         date primary key,
  last_number int not null default 0
);

create table if not exists public.orders (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid unique,                       -- evita duplicados al reintentar sin internet
  business_day   date not null,
  number         int  not null,                     -- número correlativo del día
  type           text not null check (type in ('mesa', 'barra', 'llevar', 'delivery')),
  table_number   int,
  customer_name  text,
  status         text not null default 'abierto' check (status in ('abierto', 'cerrado', 'anulado')),
  total          numeric(12, 2) not null default 0,
  payment_method text check (payment_method in ('efectivo', 'transferencia', 'tarjeta', 'mercadopago')),
  cash_received  numeric(12, 2),
  change_given   numeric(12, 2),
  opened_at      timestamptz not null default now(),
  closed_at      timestamptz,
  created_by     uuid references public.profiles (id) on delete set null,
  closed_by      uuid references public.profiles (id) on delete set null,
  void_reason    text,
  voided_at      timestamptz,
  voided_by      uuid references public.profiles (id) on delete set null,
  unique (business_day, number)
);
-- Datos de retiro / delivery (se agregan si la tabla ya existía)
alter table public.orders add column if not exists customer_phone   text;
alter table public.orders add column if not exists delivery_address text;
alter table public.orders add column if not exists delivery_fee     numeric(12, 2) not null default 0;
alter table public.orders add column if not exists source           text not null default 'local';
alter table public.orders add column if not exists payment_note     text;
alter table public.orders drop constraint if exists orders_type_check;
alter table public.orders add constraint orders_type_check check (type in ('mesa', 'barra', 'llevar', 'delivery'));
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('local', 'web'));
create index if not exists orders_day_idx on public.orders (business_day);
create index if not exists orders_status_idx on public.orders (status);
create unique index if not exists orders_one_open_per_table
  on public.orders (table_number) where status = 'abierto' and type = 'mesa';

-- Cada envío a cocina (el pedido inicial y cada agregado posterior)
create table if not exists public.kitchen_tickets (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid unique,
  order_id      uuid not null references public.orders (id) on delete cascade,
  seq           int  not null,                      -- 1 = pedido inicial, 2, 3... = agregados
  to_kitchen    boolean not null default true,      -- ¿tiene algo para la cocina?
  status        text not null default 'pendiente'
                check (status in ('pendiente', 'preparando', 'listo', 'entregado')),
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  ready_at      timestamptz,
  delivered_at  timestamptz,
  created_by    uuid references public.profiles (id) on delete set null,
  unique (order_id, seq)
);
create index if not exists kitchen_tickets_status_idx on public.kitchen_tickets (status);

create table if not exists public.order_items (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders (id) on delete cascade,
  ticket_id      uuid not null references public.kitchen_tickets (id) on delete cascade,
  product_id     uuid references public.products (id) on delete set null,
  product_name   text not null,                     -- copia del nombre al momento de la venta
  category_id    uuid references public.categories (id) on delete set null,
  category_name  text not null,
  kind           text not null,                     -- comida / bebida / otro
  to_kitchen     boolean not null,
  quantity       int  not null check (quantity > 0),
  unit_price     numeric(12, 2) not null,           -- precio al momento de la venta
  notes          text,
  status         text not null default 'activo' check (status in ('activo', 'anulado')),
  void_reason    text,
  voided_at      timestamptz,
  voided_by      uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_items_ticket_idx on public.order_items (ticket_id);

-- Costo al momento de la venta (separado para que los empleados no lo vean)
create table if not exists public.order_item_costs (
  order_item_id uuid primary key references public.order_items (id) on delete cascade,
  unit_cost     numeric(12, 2) not null default 0
);

-- El total del pedido se mantiene solo.
create or replace function public.refresh_order_total()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_order uuid := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
begin
  update public.orders
     set total = coalesce((select sum(quantity * unit_price) from public.order_items
                           where order_id = v_order and status = 'activo'), 0)
                 + case when exists (select 1 from public.order_items where order_id = v_order and status = 'activo')
                        then delivery_fee else 0 end
   where id = v_order;
  return null;
end;
$$;
drop trigger if exists order_items_total on public.order_items;
create trigger order_items_total
  after insert or update or delete on public.order_items
  for each row execute function public.refresh_order_total();

-- Marca horarios cuando cambia el estado en cocina.
create or replace function public.ticket_status_times()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'preparando' then new.started_at := coalesce(new.started_at, now()); new.ready_at := null; end if;
    if new.status = 'listo' then new.ready_at := now(); new.started_at := coalesce(new.started_at, now()); end if;
    if new.status = 'entregado' then new.delivered_at := now(); end if;
  end if;
  -- Solo se puede cambiar el estado: lo demás queda como estaba.
  new.order_id := old.order_id; new.seq := old.seq; new.to_kitchen := old.to_kitchen;
  new.created_at := old.created_at; new.client_id := old.client_id; new.created_by := old.created_by;
  return new;
end;
$$;
drop trigger if exists kitchen_tickets_times on public.kitchen_tickets;
create trigger kitchen_tickets_times
  before update on public.kitchen_tickets
  for each row execute function public.ticket_status_times();

-- ---------------------------------------------------------------------
-- 6 bis. PEDIDOS POR LINK (los hace el cliente desde el celular)
-- ---------------------------------------------------------------------
create table if not exists public.web_orders (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  customer_name  text not null,
  customer_phone text not null,
  mode           text not null check (mode in ('retiro', 'delivery')),
  address        text,
  notes          text,
  payment        text not null check (payment in ('transferencia', 'al_retirar')),
  items          jsonb not null,               -- productos con el precio del momento
  subtotal       numeric(12, 2) not null,
  delivery_fee   numeric(12, 2) not null default 0,
  total          numeric(12, 2) not null,
  status         text not null default 'nuevo' check (status in ('nuevo', 'aceptado', 'rechazado')),
  reject_reason  text,
  eta_minutes    int,
  order_id       uuid references public.orders (id) on delete set null,
  handled_by     uuid references public.profiles (id) on delete set null,
  handled_at     timestamptz
);
create index if not exists web_orders_status_idx on public.web_orders (status, created_at);
create index if not exists web_orders_phone_idx on public.web_orders (customer_phone, created_at);

-- Menú público (sin costos) para la página de pedidos
create or replace function public.public_menu()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'bar_name', s.bar_name,
    'online_orders_enabled', s.online_orders_enabled,
    'delivery_enabled', s.delivery_enabled,
    'delivery_fee', s.delivery_fee,
    'whatsapp_number', s.whatsapp_number,
    'transfer_info', s.transfer_info,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name,
        'products', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'in_stock', p.in_stock)
                                               order by p.sort_order, p.name), '[]'::jsonb)
                     from public.products p where p.category_id = c.id and p.active)
      ) order by c.sort_order, c.name)
      from public.categories c
      where exists (select 1 from public.products p where p.category_id = c.id and p.active)
    ), '[]'::jsonb))
  from public.settings s where s.id = 1;
$$;

-- El cliente envía su pedido. Los precios se toman del menú, no de lo que manda el celular.
create or replace function public.submit_web_order(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_set     public.settings;
  v_name    text := left(trim(coalesce(p ->> 'customer_name', '')), 60);
  v_phone   text := regexp_replace(coalesce(p ->> 'customer_phone', ''), '[^0-9+]', '', 'g');
  v_mode    text := p ->> 'mode';
  v_address text := left(nullif(trim(coalesce(p ->> 'address', '')), ''), 200);
  v_notes   text := left(nullif(trim(coalesce(p ->> 'notes', '')), ''), 300);
  v_payment text := p ->> 'payment';
  v_item    jsonb;
  v_prod    record;
  v_qty     int;
  v_items   jsonb := '[]'::jsonb;
  v_sub     numeric := 0;
  v_fee     numeric := 0;
  v_id      uuid;
begin
  select * into v_set from public.settings where id = 1;
  if not v_set.online_orders_enabled then raise exception 'En este momento no estamos tomando pedidos por acá. Escribinos por WhatsApp.'; end if;
  if length(v_name) < 2 then raise exception 'Escribí tu nombre.'; end if;
  if length(regexp_replace(v_phone, '\D', '', 'g')) not between 6 and 15 then raise exception 'Escribí un teléfono válido.'; end if;
  if v_mode not in ('retiro', 'delivery') then raise exception 'Elegí retiro o delivery.'; end if;
  if v_mode = 'delivery' and not v_set.delivery_enabled then raise exception 'Hoy no hacemos delivery, solo retiro.'; end if;
  if v_mode = 'delivery' and v_address is null then raise exception 'Escribí la dirección de entrega.'; end if;
  if v_payment not in ('transferencia', 'al_retirar') then raise exception 'Elegí cómo vas a pagar.'; end if;
  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') = 0 then raise exception 'Tu pedido está vacío.'; end if;
  if jsonb_array_length(p -> 'items') > 40 then raise exception 'El pedido tiene demasiados productos.'; end if;

  -- Freno a pedidos repetidos o falsos
  if (select count(*) from public.web_orders where customer_phone = v_phone and status = 'nuevo' and created_at > now() - interval '3 hours') >= 3 then
    raise exception 'Ya tenés pedidos esperando confirmación. Escribinos por WhatsApp.';
  end if;
  if (select count(*) from public.web_orders where status = 'nuevo') >= 60 then
    raise exception 'Estamos con muchos pedidos. Probá en unos minutos o escribinos por WhatsApp.';
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    select pr.id, pr.name, pr.price, pr.in_stock, pr.active into v_prod from public.products pr where pr.id = (v_item ->> 'product_id')::uuid;
    if not found or not v_prod.active then raise exception 'Un producto ya no está en el menú. Actualizá la página.'; end if;
    if not v_prod.in_stock then raise exception 'Se terminó: %. Sacalo del pedido.', v_prod.name; end if;
    v_qty := (v_item ->> 'quantity')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 50 then raise exception 'Cantidad inválida para %.', v_prod.name; end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'product_id', v_prod.id, 'name', v_prod.name, 'quantity', v_qty, 'unit_price', v_prod.price,
      'notes', left(nullif(trim(coalesce(v_item ->> 'notes', '')), ''), 120)));
    v_sub := v_sub + v_qty * v_prod.price;
  end loop;

  if v_mode = 'delivery' then v_fee := v_set.delivery_fee; end if;

  insert into public.web_orders (customer_name, customer_phone, mode, address, notes, payment, items, subtotal, delivery_fee, total)
  values (v_name, v_phone, v_mode, case when v_mode = 'delivery' then v_address end, v_notes, v_payment, v_items, v_sub, v_fee, v_sub + v_fee)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'total', v_sub + v_fee);
end;
$$;

-- El cliente consulta cómo va su pedido (necesita el código único del pedido)
create or replace function public.web_order_status(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'status', w.status, 'reject_reason', w.reject_reason, 'eta_minutes', w.eta_minutes,
    'handled_at', w.handled_at, 'created_at', w.created_at, 'total', w.total, 'mode', w.mode,
    'number', o.number,
    'order_status', o.status,
    'kitchen', (select case
                  when bool_or(t.status in ('pendiente')) then 'pendiente'
                  when bool_or(t.status = 'preparando') then 'preparando'
                  when bool_and(t.status in ('listo', 'entregado')) then 'listo'
                  else null end
                from public.kitchen_tickets t where t.order_id = o.id and t.to_kitchen),
    'bar_name', (select bar_name from public.settings where id = 1),
    'whatsapp_number', (select whatsapp_number from public.settings where id = 1),
    'transfer_info', (select transfer_info from public.settings where id = 1)
  )
  from public.web_orders w left join public.orders o on o.id = w.order_id
  where w.id = p_id;
$$;

-- La caja acepta el pedido: se crea el pedido real y va a cocina
create or replace function public.accept_web_order(p_id uuid, p_eta int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.web_orders; r jsonb;
begin
  if not public.is_staff() then raise exception 'No tenés permiso.' using errcode = '42501'; end if;
  select * into w from public.web_orders where id = p_id for update;
  if not found then raise exception 'No se encontró el pedido.'; end if;
  if w.status <> 'nuevo' then raise exception 'Ese pedido ya fue %.', w.status; end if;
  r := public.submit_ticket(jsonb_build_object(
    'client_id', w.id,
    'type', case when w.mode = 'delivery' then 'delivery' else 'llevar' end,
    'customer_name', w.customer_name,
    'customer_phone', w.customer_phone,
    'delivery_address', w.address,
    'delivery_fee', w.delivery_fee,
    'source', 'web',
    'payment_note', case when w.payment = 'transferencia' then 'Paga por transferencia' else 'Paga al retirar / recibir' end
                    || coalesce(' · ' || w.notes, ''),
    'items', w.items));
  update public.web_orders
     set status = 'aceptado', order_id = (r ->> 'order_id')::uuid, eta_minutes = p_eta,
         handled_by = auth.uid(), handled_at = now()
   where id = p_id;
  return r;
end;
$$;

create or replace function public.reject_web_order(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'No tenés permiso.' using errcode = '42501'; end if;
  update public.web_orders
     set status = 'rechazado', reject_reason = nullif(trim(p_reason), ''), handled_by = auth.uid(), handled_at = now()
   where id = p_id and status = 'nuevo';
  if not found then raise exception 'Ese pedido ya fue atendido.'; end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. GASTOS (solo dueño)
-- ---------------------------------------------------------------------
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  date        date not null default current_date,
  category    text not null check (category in ('mercaderia', 'alquiler', 'servicios', 'sueldos', 'otros')),
  description text,
  amount      numeric(12, 2) not null check (amount > 0),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists expenses_date_idx on public.expenses (date);

-- ---------------------------------------------------------------------
-- 7. OPERACIONES (funciones que usa la app)
-- ---------------------------------------------------------------------

-- Envía un pedido (nuevo o agregado a uno abierto). Es seguro reintentarlo:
-- si ya llegó, devuelve el mismo resultado sin duplicar nada.
create or replace function public.submit_ticket(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_client_id   uuid := (p ->> 'client_id')::uuid;
  v_order_id    uuid := nullif(p ->> 'order_id', '')::uuid;
  v_order_cid   uuid := nullif(p ->> 'order_client_id', '')::uuid;
  v_type        text := p ->> 'type';
  v_table       int  := nullif(p ->> 'table_number', '')::int;
  v_customer    text := nullif(trim(coalesce(p ->> 'customer_name', '')), '');
  v_phone       text := nullif(trim(coalesce(p ->> 'customer_phone', '')), '');
  v_address     text := nullif(trim(coalesce(p ->> 'delivery_address', '')), '');
  v_fee         numeric := coalesce(nullif(p ->> 'delivery_fee', '')::numeric, 0);
  v_source      text := coalesce(nullif(p ->> 'source', ''), 'local');
  v_pay_note    text := nullif(trim(coalesce(p ->> 'payment_note', '')), '');
  v_order       public.orders;
  v_ticket      public.kitchen_tickets;
  v_day         date := public.current_business_day();
  v_number      int;
  v_seq         int;
  v_kitchen_on  boolean;
  v_has_kitchen boolean;
  v_item        jsonb;
  v_prod        record;
  v_qty         int;
  v_item_id     uuid;
  v_count       int := 0;
begin
  if not public.is_staff() then
    raise exception 'No tenés permiso para cargar pedidos.' using errcode = '42501';
  end if;
  if v_client_id is null then raise exception 'Falta el identificador del envío.'; end if;

  -- ¿Ya se recibió este envío? (reintento después de un corte)
  select * into v_ticket from public.kitchen_tickets where client_id = v_client_id;
  if found then
    select * into v_order from public.orders where id = v_ticket.order_id;
    return jsonb_build_object('order_id', v_order.id, 'ticket_id', v_ticket.id,
      'number', v_order.number, 'seq', v_ticket.seq, 'duplicate', true);
  end if;

  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'El pedido no tiene productos.';
  end if;

  -- Buscar o crear la cuenta
  if v_order_id is not null then
    select * into v_order from public.orders where id = v_order_id for update;
    if not found then raise exception 'No se encontró el pedido.'; end if;
  elsif v_order_cid is not null and exists (select 1 from public.orders where client_id = v_order_cid) then
    select * into v_order from public.orders where client_id = v_order_cid for update;
  else
    if v_type not in ('mesa', 'barra', 'llevar', 'delivery') then raise exception 'Tipo de pedido inválido.'; end if;
    if v_type = 'delivery' and v_customer is null then raise exception 'Indicá el nombre del cliente.'; end if;
    if v_type = 'delivery' and v_address is null then raise exception 'Indicá la dirección de entrega.'; end if;
    if v_source not in ('local', 'web') then v_source := 'local'; end if;
    if v_type = 'mesa' and (v_table is null or v_table <= 0) then raise exception 'Indicá el número de mesa.'; end if;
    if v_type = 'llevar' and v_customer is null then raise exception 'Indicá el nombre del cliente.'; end if;

    if v_type = 'mesa' then
      select * into v_order from public.orders
       where type = 'mesa' and status = 'abierto' and table_number = v_table for update;
    end if;

    if v_order.id is null then
      insert into public.daily_counters (day, last_number) values (v_day, 1)
      on conflict (day) do update set last_number = public.daily_counters.last_number + 1
      returning last_number into v_number;

      insert into public.orders (client_id, business_day, number, type, table_number, customer_name, created_by,
                                 customer_phone, delivery_address, delivery_fee, source, payment_note)
      values (v_order_cid, v_day, v_number, v_type,
              case when v_type = 'mesa' then v_table end,
              v_customer, auth.uid(), v_phone,
              case when v_type = 'delivery' then v_address end,
              case when v_type = 'delivery' then greatest(v_fee, 0) else 0 end,
              v_source, v_pay_note)
      on conflict (table_number) where status = 'abierto' and type = 'mesa' do nothing
      returning * into v_order;

      if v_order.id is null then  -- otra caja abrió la misma mesa en el mismo instante
        select * into v_order from public.orders
         where type = 'mesa' and status = 'abierto' and table_number = v_table for update;
      end if;
    end if;
  end if;

  if v_order.status <> 'abierto' then
    raise exception 'El pedido #% ya está %.', v_order.number, v_order.status;
  end if;

  select kitchen_enabled into v_kitchen_on from public.settings where id = 1;

  -- Validar productos
  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    select pr.id, pr.name, pr.price, pr.in_stock, pr.active, c.id as cat_id, c.name as cat_name, c.kind, c.to_kitchen
      into v_prod
      from public.products pr join public.categories c on c.id = pr.category_id
     where pr.id = (v_item ->> 'product_id')::uuid;
    if not found or not v_prod.active then
      raise exception 'Un producto del pedido ya no existe en el menú.';
    end if;
    if not v_prod.in_stock then
      raise exception 'Sin stock: %', v_prod.name;
    end if;
    v_qty := (v_item ->> 'quantity')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then raise exception 'Cantidad inválida para %.', v_prod.name; end if;
  end loop;

  select exists (
    select 1 from jsonb_array_elements(p -> 'items') it
      join public.products pr on pr.id = (it ->> 'product_id')::uuid
      join public.categories c on c.id = pr.category_id
     where c.to_kitchen
  ) into v_has_kitchen;

  select coalesce(max(seq), 0) + 1 into v_seq from public.kitchen_tickets where order_id = v_order.id;

  insert into public.kitchen_tickets (client_id, order_id, seq, to_kitchen, status, created_by)
  values (v_client_id, v_order.id, v_seq, v_kitchen_on and v_has_kitchen,
          case when v_kitchen_on and v_has_kitchen then 'pendiente' else 'entregado' end, auth.uid())
  returning * into v_ticket;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    select pr.id, pr.name, pr.price, c.id as cat_id, c.name as cat_name, c.kind, c.to_kitchen,
           coalesce(pc.cost, 0) as cost
      into v_prod
      from public.products pr
      join public.categories c on c.id = pr.category_id
      left join public.product_costs pc on pc.product_id = pr.id
     where pr.id = (v_item ->> 'product_id')::uuid;

    insert into public.order_items (order_id, ticket_id, product_id, product_name, category_id, category_name,
                                    kind, to_kitchen, quantity, unit_price, notes)
    values (v_order.id, v_ticket.id, v_prod.id, v_prod.name, v_prod.cat_id, v_prod.cat_name,
            v_prod.kind, v_prod.to_kitchen, (v_item ->> 'quantity')::int, v_prod.price,
            nullif(trim(coalesce(v_item ->> 'notes', '')), ''))
    returning id into v_item_id;

    insert into public.order_item_costs (order_item_id, unit_cost) values (v_item_id, v_prod.cost);
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('order_id', v_order.id, 'ticket_id', v_ticket.id,
    'number', v_order.number, 'seq', v_ticket.seq, 'items', v_count, 'duplicate', false);
end;
$$;

-- Cobrar y cerrar la cuenta
create or replace function public.close_order(p_order_id uuid, p_method text, p_cash_received numeric default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if not public.is_staff() then raise exception 'No tenés permiso.' using errcode = '42501'; end if;
  if p_method not in ('efectivo', 'transferencia', 'tarjeta', 'mercadopago') then
    raise exception 'Medio de pago inválido.';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'No se encontró el pedido.'; end if;
  if v_order.status <> 'abierto' then raise exception 'El pedido ya está %.', v_order.status; end if;
  if not exists (select 1 from public.order_items where order_id = p_order_id and status = 'activo') then
    raise exception 'El pedido no tiene productos para cobrar. Si no se va a usar, anulalo.';
  end if;
  if p_method = 'efectivo' and p_cash_received is not null and p_cash_received < v_order.total then
    raise exception 'El efectivo recibido es menor que el total.';
  end if;

  update public.orders set
    status = 'cerrado', payment_method = p_method, closed_at = now(), closed_by = auth.uid(),
    cash_received = case when p_method = 'efectivo' then coalesce(p_cash_received, v_order.total) end,
    change_given  = case when p_method = 'efectivo' then coalesce(p_cash_received, v_order.total) - v_order.total end
  where id = p_order_id
  returning * into v_order;
  return v_order;
end;
$$;

-- Anular un producto de un pedido
create or replace function public.void_item(p_item_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if not public.is_staff() then raise exception 'No tenés permiso.' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indicá el motivo de la anulación.'; end if;
  select o.status into v_status from public.order_items i join public.orders o on o.id = i.order_id where i.id = p_item_id;
  if not found then raise exception 'No se encontró el producto.'; end if;
  if v_status <> 'abierto' and not public.is_owner() then
    raise exception 'Solo el dueño puede anular productos de un pedido ya cobrado.';
  end if;
  if v_status = 'anulado' then raise exception 'El pedido ya está anulado.'; end if;
  update public.order_items
     set status = 'anulado', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid()
   where id = p_item_id and status = 'activo';
end;
$$;

-- Anular un pedido completo
create or replace function public.void_order(p_order_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if not public.is_staff() then raise exception 'No tenés permiso.' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indicá el motivo de la anulación.'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'No se encontró el pedido.'; end if;
  if v_order.status = 'anulado' then return; end if;
  if v_order.status = 'cerrado' and not public.is_owner() then
    raise exception 'Solo el dueño puede anular un pedido ya cobrado.';
  end if;
  update public.order_items
     set status = 'anulado', void_reason = 'Pedido anulado: ' || trim(p_reason), voided_at = now(), voided_by = auth.uid()
   where order_id = p_order_id and status = 'activo';
  update public.orders
     set status = 'anulado', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid()
   where id = p_order_id;
end;
$$;

-- Marcar un producto con o sin stock (lo pueden hacer todos, en plena hora pico)
create or replace function public.set_product_stock(p_product_id uuid, p_in_stock boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'No tenés permiso.' using errcode = '42501'; end if;
  update public.products set in_stock = p_in_stock, updated_at = now() where id = p_product_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. VISTA PARA ESTADÍSTICAS (respeta la seguridad de quien consulta)
-- ---------------------------------------------------------------------
create or replace view public.sales_lines with (security_invoker = true) as
select
  oi.id              as item_id,
  o.id               as order_id,
  o.number,
  o.business_day,
  o.opened_at,
  o.closed_at,
  o.type,
  o.table_number,
  o.customer_name,
  o.payment_method,
  oi.product_id,
  oi.product_name,
  oi.category_id,
  oi.category_name,
  oi.kind,
  oi.quantity,
  oi.unit_price,
  coalesce(c.unit_cost, 0)                as unit_cost,
  oi.quantity * oi.unit_price             as subtotal,
  oi.quantity * coalesce(c.unit_cost, 0)  as cost_total
from public.order_items oi
join public.orders o on o.id = oi.order_id
left join public.order_item_costs c on c.order_item_id = oi.id
where o.status = 'cerrado' and oi.status = 'activo';

-- ---------------------------------------------------------------------
-- 9. SEGURIDAD: ROW LEVEL SECURITY EN TODAS LAS TABLAS
-- ---------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.settings         enable row level security;
alter table public.categories       enable row level security;
alter table public.products         enable row level security;
alter table public.supplies         enable row level security;
alter table public.product_costs    enable row level security;
alter table public.recipe_items     enable row level security;
alter table public.daily_counters   enable row level security;
alter table public.orders           enable row level security;
alter table public.kitchen_tickets  enable row level security;
alter table public.order_items      enable row level security;
alter table public.order_item_costs enable row level security;
alter table public.expenses         enable row level security;
alter table public.web_orders       enable row level security;

drop policy if exists web_orders_select on public.web_orders;
create policy web_orders_select on public.web_orders for select to authenticated using (public.is_staff());

-- Perfiles: cada uno ve el suyo; el dueño ve y edita todos.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_owner());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- Ajustes: todos leen, solo el dueño modifica.
drop policy if exists settings_select on public.settings;
create policy settings_select on public.settings for select to authenticated using (public.is_staff());
drop policy if exists settings_update on public.settings;
create policy settings_update on public.settings for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- Menú: todos leen, solo el dueño modifica.
drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories for select to authenticated using (public.is_staff());
drop policy if exists categories_owner on public.categories;
create policy categories_owner on public.categories for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

drop policy if exists products_select on public.products;
create policy products_select on public.products for select to authenticated using (public.is_staff());
drop policy if exists products_owner on public.products;
create policy products_owner on public.products for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- Costos, insumos, recetas, costos de venta y gastos: SOLO el dueño.
drop policy if exists supplies_owner on public.supplies;
create policy supplies_owner on public.supplies for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists product_costs_owner on public.product_costs;
create policy product_costs_owner on public.product_costs for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists recipe_items_owner on public.recipe_items;
create policy recipe_items_owner on public.recipe_items for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists order_item_costs_owner on public.order_item_costs;
create policy order_item_costs_owner on public.order_item_costs for select to authenticated
  using (public.is_owner());
drop policy if exists expenses_owner on public.expenses;
create policy expenses_owner on public.expenses for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- Pedidos: el dueño ve todo el historial. Los empleados ven los pedidos abiertos
-- y los de hoy y ayer (para cobrar y hacer el cierre de caja).
-- Nadie los modifica directamente: solo a través de las funciones de arriba.
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders for select to authenticated
  using (public.is_owner()
         or (public.is_staff() and (status = 'abierto' or business_day >= public.current_business_day() - 1)));

drop policy if exists kitchen_tickets_select on public.kitchen_tickets;
create policy kitchen_tickets_select on public.kitchen_tickets for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));
drop policy if exists kitchen_tickets_update on public.kitchen_tickets;
create policy kitchen_tickets_update on public.kitchen_tickets for update to authenticated
  using (public.is_staff() and exists (select 1 from public.orders o where o.id = order_id))
  with check (public.is_staff());

drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

-- daily_counters: sin políticas → nadie la lee directamente (solo submit_ticket).

-- Permisos básicos (la seguridad real la dan las políticas de arriba)
revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.sales_lines to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.public_menu(), public.submit_web_order(jsonb), public.web_order_status(uuid) to anon, authenticated;
grant execute on function public.accept_web_order(uuid, int), public.reject_web_order(uuid, text) to authenticated;
grant execute on function public.is_owner(), public.is_staff(), public.current_business_day(),
  public.submit_ticket(jsonb), public.close_order(uuid, text, numeric), public.void_item(uuid, text),
  public.void_order(uuid, text), public.set_product_stock(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 10. REALTIME (avisos al instante entre caja y cocina)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['orders', 'kitchen_tickets', 'order_items', 'products', 'categories', 'settings', 'web_orders'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Listo. 🍻
