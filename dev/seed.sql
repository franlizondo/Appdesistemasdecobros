-- Datos de prueba (solo desarrollo)
insert into categories(name,sort_order,to_kitchen,kind) values
 ('Hamburguesas',1,true,'comida'),('Pizzas',2,true,'comida'),('Picadas',3,true,'comida'),
 ('Cervezas',4,false,'bebida'),('Tragos',5,false,'bebida'),('Gaseosas',6,false,'bebida');
insert into products(category_id,name,price,sort_order)
select c.id, p.name, p.price, p.ord from (values
 ('Hamburguesas','Hamburguesa clásica',9500,1),('Hamburguesas','Hamburguesa completa',12500,2),('Hamburguesas','Doble cheddar y bacon',14800,3),('Hamburguesas','Veggie de lentejas',11000,4),
 ('Pizzas','Muzzarella',11500,1),('Pizzas','Napolitana',13000,2),('Pizzas','Fugazzeta',12500,3),
 ('Picadas','Picada para 2',18000,1),('Picadas','Papas con cheddar',8500,2),('Picadas','Rabas',15500,3),
 ('Cervezas','Pinta IPA',4500,1),('Cervezas','Pinta Honey',4200,2),('Cervezas','Porrón Stella',5000,3),
 ('Tragos','Fernet con coca',6500,1),('Tragos','Gin tonic',7500,2),('Tragos','Aperol spritz',7800,3),
 ('Gaseosas','Coca-Cola 500 ml',2800,1),('Gaseosas','Agua sin gas',2000,2)
) as p(cat,name,price,ord) join categories c on c.name=p.cat;
update product_costs pc set manual_cost = round(p.price * 0.32) from products p where p.id = pc.product_id;
