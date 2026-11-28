\set ON_ERROR_STOP 1
-- Usuarios: el primero es dueño
insert into auth.users(id,email,encrypted_password) values
 ('00000000-0000-0000-0000-00000000000a','dueno@bar.test',crypt('dueno123',gen_salt('bf'))),
 ('00000000-0000-0000-0000-00000000000b','mozo@bar.test',crypt('mozo123',gen_salt('bf')));
select email, role from profiles order by created_at;

-- Como DUEÑO
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into categories(id,name,sort_order,to_kitchen,kind) values
 ('10000000-0000-0000-0000-000000000001','Hamburguesas',1,true,'comida'),
 ('10000000-0000-0000-0000-000000000002','Cervezas',2,false,'bebida');
insert into products(id,category_id,name,price) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Hamburguesa completa',12500),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','Pinta IPA',4500);
insert into supplies(id,name,unit,price) values
 ('30000000-0000-0000-0000-000000000001','Carne picada','kg',9000),
 ('30000000-0000-0000-0000-000000000002','Pan de hamburguesa','unidad',400);
update product_costs set cost_mode='receta' where product_id='20000000-0000-0000-0000-000000000001';
insert into recipe_items(product_id,supply_id,quantity) values
 ('20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',0.15),
 ('20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002',1);
update product_costs set manual_cost=1500 where product_id='20000000-0000-0000-0000-000000000002';
select p.name, pc.cost_mode, pc.cost from products p join product_costs pc on pc.product_id=p.id order by 1;
-- Esperado: Hamburguesa 0.15*9000+400 = 1750; Pinta 1500
update supplies set price=10000 where id='30000000-0000-0000-0000-000000000001';
select 'tras subir carne' as paso, cost from product_costs where product_id='20000000-0000-0000-0000-000000000001'; -- 1900

-- Como EMPLEADO
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select 'empleado ve costos' as test, count(*) from product_costs;      -- 0
select 'empleado ve insumos' as test, count(*) from supplies;          -- 0
select 'empleado ve productos' as test, count(*) from products;        -- 2
select 'empleado ve perfiles' as test, count(*) from profiles;         -- 1
-- Pedido mesa 4
select submit_ticket('{"client_id":"40000000-0000-0000-0000-000000000001","type":"mesa","table_number":4,
  "items":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":2,"notes":"sin cebolla"},
           {"product_id":"20000000-0000-0000-0000-000000000002","quantity":3}]}'::jsonb);
-- Reintento (mismo client_id) → duplicate true
select submit_ticket('{"client_id":"40000000-0000-0000-0000-000000000001","type":"mesa","table_number":4,
  "items":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":2}]}'::jsonb) ->> 'duplicate' as dup;
-- Otro envío a mesa 4 → se agrega al mismo pedido, seq 2, solo bebida → no va a cocina
select submit_ticket('{"client_id":"40000000-0000-0000-0000-000000000002","type":"mesa","table_number":4,
  "items":[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":1}]}'::jsonb);
-- Barra → número 2
select submit_ticket('{"client_id":"40000000-0000-0000-0000-000000000003","type":"barra",
  "items":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]}'::jsonb);
select number, type, table_number, status, total from orders order by number;
select o.number, t.seq, t.to_kitchen, t.status from kitchen_tickets t join orders o on o.id=t.order_id order by 1,2;
select 'empleado ve costos de venta' as test, count(*) from order_item_costs; -- 0
select 'empleado ve sales_lines' as test, count(*), sum(cost_total) from sales_lines; -- 0 (sin cerrados)
-- Cocina marca en preparación y listo
update kitchen_tickets set status='preparando' where seq=1;
update kitchen_tickets set status='listo' where seq=1 and order_id=(select id from orders where number=1);
select o.number, t.seq, t.status, t.started_at is not null as started, t.ready_at is not null as ready from kitchen_tickets t join orders o on o.id=t.order_id order by 1,2;
-- Intentos prohibidos
do $$ begin
  begin insert into orders(business_day,number,type) values (current_date,99,'barra'); raise notice 'FALLA: pudo insertar orden';
  exception when others then raise notice 'OK no puede insertar orders: %', sqlerrm; end;
  begin update products set price=1 where true; raise notice 'filas producto modificadas: %', (select count(*) from products where price=1);
  exception when others then raise notice 'OK %', sqlerrm; end;
  begin insert into expenses(category,amount) values ('otros',100); raise notice 'FALLA gasto';
  exception when others then raise notice 'OK no puede cargar gastos: %', sqlerrm; end;
  begin update profiles set role='dueno' where id=auth.uid(); raise notice 'rol ahora: %', (select role from profiles where id=auth.uid());
  exception when others then raise notice 'OK %', sqlerrm; end;
end $$;
-- Anular un item y cobrar
select void_item((select id from order_items where quantity=3), 'se equivocó el mozo');
select number, total from orders where number=1; -- 25000 + 4500 = 29500
select (close_order((select id from orders where number=1), 'efectivo', 30000)).change_given as vuelto;
do $$ begin
  begin perform void_order((select id from orders where number=1), 'prueba'); raise notice 'FALLA anuló cerrado';
  exception when others then raise notice 'OK empleado no anula cobrado: %', sqlerrm; end;
end $$;
select void_order((select id from orders where number=2), 'cliente se fue');
select number, status, total, void_reason from orders order by number;
-- Sin stock
select set_product_stock('20000000-0000-0000-0000-000000000001', false);
do $$ begin
  begin perform submit_ticket('{"client_id":"40000000-0000-0000-0000-000000000009","type":"barra","items":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]}'::jsonb);
  raise notice 'FALLA vendió sin stock'; exception when others then raise notice 'OK %', sqlerrm; end;
end $$;
select set_product_stock('20000000-0000-0000-0000-000000000001', true);

-- Como DUEÑO: estadísticas
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select product_name, quantity, unit_price, unit_cost, subtotal, cost_total from sales_lines;
-- Cambio de precio no altera ventas pasadas
update products set price=99999 where id='20000000-0000-0000-0000-000000000001';
update supplies set price=1 where true;
select 'ventas tras cambiar precios' as test, sum(subtotal), sum(cost_total) from sales_lines;
-- Anónimo
reset role; set role anon;
do $$ begin
  begin perform count(*) from products; raise notice 'anon products: %', (select count(*) from products);
  exception when others then raise notice 'OK anon sin acceso: %', sqlerrm; end;
end $$;
