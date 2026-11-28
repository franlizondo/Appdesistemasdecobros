\set ON_ERROR_STOP 1
update settings set delivery_fee = 1500, whatsapp_number='5491122334455', transfer_info='Alias: mi.bar.mp';
select id as muzza from products where name='Muzzarella' limit 1 \gset
set role anon;
set request.jwt.claims = '{"role":"anon"}';
select jsonb_array_length(public_menu()->'categories') as categorias, public_menu()->>'bar_name' as bar;
select submit_web_order(jsonb_build_object('customer_name','Juan','customer_phone','11 2233-4455','mode','delivery','address','Av. Siempreviva 742','payment','transferencia',
  'items', jsonb_build_array(jsonb_build_object('product_id',:'muzza','quantity',2,'notes','bien cocida','unit_price',1)))) as r \gset
select :'r'::jsonb ->> 'total' as total_esperado_24500;
do $$ begin
  begin perform count(*) from web_orders; raise notice 'anon ve web_orders: %', (select count(*) from web_orders);
  exception when others then raise notice 'OK anon no lee web_orders: %', sqlerrm; end;
  begin perform submit_web_order('{"customer_name":"X","customer_phone":"1","mode":"retiro","payment":"al_retirar","items":[]}'); raise notice 'FALLA';
  exception when others then raise notice 'OK validación: %', sqlerrm; end;
end $$;
select web_order_status((:'r'::jsonb->>'id')::uuid) ->> 'status' as estado;
reset role;
select (select id from profiles where email='mozo@bar.test') as mozo \gset
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'mozo', 'role','authenticated')::text, false);
select accept_web_order((:'r'::jsonb->>'id')::uuid, 30) ->> 'number' as numero;
select type, customer_name, customer_phone, delivery_address, delivery_fee, total, source, payment_note from orders where source='web';
set role anon;
select web_order_status((:'r'::jsonb->>'id')::uuid) - 'created_at' - 'handled_at' as estado_cliente;
