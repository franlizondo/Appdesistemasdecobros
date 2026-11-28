# Guía de instalación (todo desde la tablet)

Vas a hacer cuatro cosas, en este orden:

1. Crear la base de datos en **Supabase** (gratis).
2. Publicar la app en **Vercel** (gratis).
3. Crear los usuarios.
4. Instalar la app en la tablet de la caja y en el celular de la cocina.

Tardás más o menos 30 minutos. Usá **Chrome** en la tablet para todo. Si una página se ve chiquita o le faltan botones, tocá los tres puntitos de Chrome (arriba a la derecha) y marcá **"Sitio de escritorio"**.

> Las pantallas de Supabase y Vercel cambian seguido. Si un botón tiene otro nombre, buscá uno parecido: los pasos son los mismos.

---

## Paso 1 · Crear el proyecto en Supabase

1. Entrá a **supabase.com** y tocá **Start your project**. Registrate con tu cuenta de **GitHub** (la misma donde está el código de la app).
2. Tocá **New project**.
   - **Name:** el nombre de tu bar (por ejemplo `mi-bar`).
   - **Database Password:** tocá **Generate a password** y **guardala** en un lugar seguro (por ejemplo, en tus notas).
   - **Region:** elegí **South America (São Paulo)**, que es la más cercana.
   - Tocá **Create new project** y esperá un par de minutos hasta que termine de prepararse.

### 1.1 · Cargar la base de datos (el "script SQL")

1. Abrí este archivo de tu repositorio en GitHub: `supabase/schema.sql`.
   - En GitHub, tocá el archivo y después el botón **Raw** (muestra solo el texto).
   - Mantené apretado el texto → **Seleccionar todo** → **Copiar**.
2. En Supabase, en el menú de la izquierda, tocá **SQL Editor** (ícono de una ventanita con `>_`).
3. Tocá **New query**, mantené apretado el cuadro vacío → **Pegar**.
4. Tocá **Run** (abajo a la derecha). Tiene que aparecer **"Success. No rows returned"**.
   - Si aparece un cartel que dice que la consulta tiene operaciones "destructivas", confirmá con **Run this query**: es normal, porque el script prepara la seguridad.

Este script crea todas las tablas, la seguridad por rol (los empleados no pueden ver costos ni ganancias, ni siquiera "por atrás"), y activa los avisos al instante entre caja y cocina (Realtime). Si algún día te paso una versión nueva, se pega y se ejecuta igual: **no borra tus datos**.

### 1.2 · Desactivar el registro de usuarios nuevos (importante)

Así nadie de afuera puede crearse una cuenta en tu sistema.

1. Menú de la izquierda → **Authentication** → **Sign In / Providers** (a veces aparece como **Providers** o dentro de **Settings**).
2. Buscá **"Allow new users to sign up"** y **apagalo**.
3. Tocá **Save**.

Más abajo, en esa misma pantalla, fijate que **Email** esté activado (es el método para entrar con email y contraseña).

### 1.3 · Copiar los dos datos de conexión

Los vas a necesitar en el Paso 2. Copialos en tus notas:

1. Arriba de todo en Supabase tocá el botón **Connect** (o andá a **Project Settings** → **API Keys** / **Data API**).
2. Copiá:
   - **Project URL**: algo como `https://abcdefgh.supabase.co`.
   - **Publishable key** (empieza con `sb_publishable_...`). Si tu proyecto muestra **anon public key** (empieza con `eyJ...`), usá esa: funciona igual.

> ⚠️ **Nunca** uses la clave **secret** ni la **service_role**: esas son solo para vos y saltean toda la seguridad.

---

## Paso 2 · Publicar la app en Vercel

1. Entrá a **vercel.com** → **Sign Up** → **Continue with GitHub** (la misma cuenta).
   - Si te pregunta el tipo de uso, elegí **Hobby** (gratis).
2. Tocá **Add New…** → **Project**.
3. En la lista de repositorios buscá **Appdesistemasdecobros** y tocá **Import**.
   - Si no aparece, tocá **Adjust GitHub App Permissions** (o **Configure GitHub App**) y dale acceso a ese repositorio.
4. Vercel detecta solo que es una app **Vite**. No cambies nada de *Build* ni de *Output*.
5. Abrí **Environment Variables** y agregá estas dos (nombre exacto, en mayúsculas):

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | la **Project URL** que copiaste |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | la **Publishable key** (o la anon key) |

6. Tocá **Deploy** y esperá un minuto. Cuando termine vas a ver confeti 🎉 y la dirección de tu app, algo como `https://appdesistemasdecobros.vercel.app`.
   - Podés cambiarla por una más linda en **Settings** → **Domains**, por ejemplo `labarra.vercel.app`.

Si abrís la app y dice **"Falta conectar la base de datos"**, revisá que los nombres de las dos variables estén bien escritos. Después andá a **Deployments** → tres puntitos del último → **Redeploy**.

**Actualizaciones:** cada vez que el código cambie en GitHub, Vercel publica la nueva versión solo. Las tablets se actualizan la próxima vez que abran la app.

---

## Paso 3 · Crear los usuarios

**El primer usuario que crees va a ser el dueño.** Todos los demás quedan como empleados.

1. En Supabase → **Authentication** → **Users** → **Add user** → **Create new user**.
2. Escribí el email y una contraseña. Dejá marcado **Auto Confirm User**. Tocá **Create user**.
3. Hacé esto primero con **tu** email (el del dueño) y después con cada empleado.
   - Para la cocina podés crear un usuario propio, por ejemplo `cocina@tubar.com`.
   - Los emails no tienen que existir de verdad. Solo sirven para entrar a la app.
4. Entrá a la app con tu usuario. En **Ajustes** → **Usuarios** podés:
   - Ponerle nombre a cada uno.
   - Cambiar el rol (Dueño / Empleado).
   - **Desactivar** a alguien que ya no trabaja con vos. Queda bloqueado al instante.

Para cambiar la contraseña de alguien: Supabase → **Authentication** → **Users** → tocá el usuario → **Send password recovery** (si el email es real) o borralo y crealo de nuevo.

---

## Paso 4 · Instalar la app en los dispositivos

### Tablet de la caja

1. Abrí **Chrome** y entrá a la dirección de tu app (la de Vercel).
2. Ingresá con tu usuario.
3. Tocá los tres puntitos de Chrome → **Agregar a la pantalla principal** (o **Instalar aplicación**) → **Instalar**.
4. Desde ahora abrila con el ícono nuevo: se abre a pantalla completa, como cualquier app.
5. Dentro de la app: **Ajustes** → **Este dispositivo** → **Caja** (viene así de fábrica).

### Celular o tablet de la cocina

1. Igual que arriba: Chrome → tu app → ingresá con el usuario de la cocina → **Instalar**.
2. En la app: **Ajustes** → **Este dispositivo** → tocá **Cocina**. Desde ahora siempre abre en la pantalla de pedidos.
3. Tocá **"Activar sonido"** (los celulares no permiten sonidos hasta que tocás algo una vez). Subí el volumen del multimedia.
4. Recomendado:
   - Dejá el celular **enchufado**.
   - En los ajustes de Android, desactivá el **ahorro de batería** para Chrome. La app ya pide que la pantalla no se apague, pero con el ahorro de batería Android puede cortarla igual.

### Probá que todo ande

1. En la caja: **Nuevo pedido** → Mesa 1 → tocá un producto de comida → **Enviar pedido**.
2. En la cocina tiene que aparecer al instante, con sonido.
3. En la cocina tocá **En preparación** y después **Listo**: en la caja aparece el aviso verde.
4. En la caja, cobrá ese pedido. Si era de prueba, mejor **anulalo** con el motivo "Prueba", así no cuenta en las ventas.

---

## Paso 5 · Cargar tu menú

1. Entrá como dueño → **Menú**.
2. Podés tocar **"Cargar menú de ejemplo"** y después cambiar nombres y precios, o crear todo desde cero:
   - **Nueva categoría**: nombre, si es **Comida** o **Bebida**, y si **se muestra en cocina** (la comida sí, las bebidas que servís vos no).
   - **Nuevo producto**: nombre, precio y costo.
3. **Costos con receta (opcional):** primero cargá tus **Insumos** (carne por kg, pan por unidad, etc.). Después, en cada producto, elegí **Con receta** y agregá los insumos con su cantidad. Cuando actualices el precio de un insumo, todos los costos se recalculan solos.

---

## Paso 6 · Pedidos por link (WhatsApp)

1. **Ajustes** → **Pedidos por link (WhatsApp)**:
   - Escribí el **WhatsApp del local**, el **costo de envío** y los **datos para transferir** (alias o CBU) → **Guardar**.
2. Tocá **Compartir** para mandar el link, o **Copiar mensaje** para la respuesta automática.
3. En **WhatsApp Business** → **Herramientas para la empresa**:
   - **Mensaje de bienvenida**: pegá el mensaje. Así, cada cliente que te escribe recibe el link solo.
   - También podés ponerlo en **Mensaje de ausencia** y en la descripción del perfil.
4. Cuando entra un pedido por el link:
   - Suena en la caja y aparece arriba de todo en **Caja**.
   - Tocá **Aceptar** y elegí en cuántos minutos va a estar listo.
   - Tocá **Avisar por WhatsApp**: se abre WhatsApp con el mensaje ya escrito (número de pedido, total y alias). Solo tocás enviar.
5. Si cerrás o estás desbordado, apagá **"Recibir pedidos por link"**. El cliente ve un aviso para escribirte por WhatsApp.

**Si te escriben el pedido igual por WhatsApp:**
- Copiá el mensaje (mantenelo apretado → **Copiar**).
- En la caja tocá **Nuevo pedido** → **Pegar de WhatsApp**. La app reconoce los productos y arma el pedido; vos revisás y lo enviás.
- Tip: con la **pantalla dividida** de Android (botón de apps recientes → mantené apretado el ícono de WhatsApp → **Pantalla dividida**) ves WhatsApp y la app al mismo tiempo.

---

## Paso 7 · Impresora (cuando la compres)

Para la **Xprinter XP-58IIH** (Bluetooth, 58 mm):

1. Prendé la impresora y vinculala en la tablet: **Ajustes de Android → Bluetooth → Vincular nuevo dispositivo**. Si pide clave, suele ser **0000** o **1234**.
2. Instalá **RawBT** desde Google Play ("RawBT Impresora térmica").
3. Abrí RawBT → **Configuración** → elegí la conexión **Bluetooth** y tu impresora. En el ancho de papel poné **58 mm**. Hacé una prueba desde RawBT.
4. En la app: **Ajustes** → **Impresora de comandas** → activá **Imprimir comandas** → **Imprimir prueba**.
   - La primera vez, Android puede preguntarte con qué app abrir: elegí **RawBT** y **Siempre**.
   - Si las letras con acento salen raras, elegí **"Sin acentos"**.
5. Desde ahora, cada pedido que mandás imprime la comanda sola. Si alguna vez no sale:
   - Te aparece un aviso con **Reintentar**.
   - Desde el detalle del pedido podés **reimprimir**.
   - El pedido llega a la cocina igual, aunque no se imprima.

---

## Si algo no anda

| Problema | Qué hacer |
|---|---|
| "Email o contraseña incorrectos" | Revisá en Supabase → Authentication → Users que el usuario exista y esté confirmado. |
| "Tu usuario no tiene perfil" | Volvé a ejecutar el script `schema.sql` (no borra nada). |
| La cocina no recibe al instante | Igual se actualiza sola cada 10 segundos. Revisá la conexión a internet de los dos equipos. |
| No suena en la cocina | Tocá "Activar sonido", subí el volumen multimedia y sacá el modo silencio. |
| Se cortó internet | Seguí tomando pedidos: se guardan en la tablet y se mandan solos cuando vuelve la conexión (lo ves arriba en rojo/amarillo). No los cargues de nuevo. |
| Cambié el menú y no se ve en otro equipo | Se actualiza solo en segundos. Si no, cerrá y abrí la app. |
| El proyecto de Supabase "se pausó" | En el plan gratis, si no se usa durante una semana, Supabase lo pausa. Entrá a supabase.com y tocá **Restore project**. Con uso diario no pasa. |

**Copias de seguridad:**
- Exportá los reportes a Excel desde el **Panel** una vez por mes y guardalos en Google Drive.
- Si el bar crece, el plan pago de Supabase hace backups automáticos todos los días.
