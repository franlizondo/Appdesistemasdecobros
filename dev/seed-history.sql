-- Ventas simuladas de los últimos 45 días (solo desarrollo)
do $$
declare d date; n int; i int; oid uuid; tid uuid; num int; nitems int; pr record; q int; methods text[] := array['efectivo','transferencia','tarjeta','mercadopago'];
  opened timestamptz; iid uuid;
begin
  for d in select generate_series(current_date - 45, current_date - 1, interval '1 day')::date loop
    n := case extract(dow from d) when 5 then 35 when 6 then 42 when 0 then 20 when 1 then 0 else 14 end + (random()*8)::int;
    num := 100;
    for i in 1..n loop
      num := num + 1;
      opened := (d::timestamp + interval '19 hours' + (random()*6.5) * interval '1 hour') at time zone 'America/Argentina/Buenos_Aires';
      insert into orders(business_day, number, type, table_number, customer_name, status, payment_method, opened_at, closed_at)
      values (d, num, (array['mesa','mesa','barra','llevar'])[1+(random()*3)::int], null, 'Cliente', 'cerrado', methods[1+(random()*3.4)::int], opened, opened + interval '50 min')
      returning id into oid;
      update orders set table_number = 1+(random()*19)::int, customer_name = null where id = oid and type='mesa';
      insert into kitchen_tickets(order_id, seq, to_kitchen, status) values (oid, 1, true, 'entregado') returning id into tid;
      nitems := 1 + (random()*4)::int;
      for pr in select p.*, c.name cname, c.kind, c.to_kitchen, pc.cost from products p join categories c on c.id=p.category_id join product_costs pc on pc.product_id=p.id
                where p.name not in ('Agua sin gas','Veggie de lentejas') or random() < 0.05 order by random() limit nitems loop
        q := 1 + (random()*2)::int;
        insert into order_items(order_id, ticket_id, product_id, product_name, category_id, category_name, kind, to_kitchen, quantity, unit_price, created_at)
        values (oid, tid, pr.id, pr.name, pr.category_id, pr.cname, pr.kind, pr.to_kitchen, q, round(pr.price * (0.9 + 0.1 * (d - (current_date-45))::numeric/45)), opened)
        returning id into iid;
        insert into order_item_costs values (iid, round(pr.cost * 0.9));
      end loop;
    end loop;
    insert into daily_counters values (d, num) on conflict (day) do update set last_number = excluded.last_number;
  end loop;
  insert into expenses(date, category, description, amount) values
    (date_trunc('month', current_date)::date, 'alquiler', 'Alquiler', 450000),
    (date_trunc('month', current_date)::date - 30, 'alquiler', 'Alquiler', 420000),
    (current_date - 3, 'sueldos', 'Quincena', 600000), (current_date - 33, 'sueldos', 'Quincena', 560000),
    (current_date - 10, 'servicios', 'Luz', 95000), (current_date - 40, 'servicios', 'Luz', 88000),
    (current_date - 2, 'mercaderia', 'Carnicería', 180000), (current_date - 31, 'mercaderia', 'Carnicería', 160000);
end $$;
