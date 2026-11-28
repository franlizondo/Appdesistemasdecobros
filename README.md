# Bar Gestión

App web instalable (PWA) para gestionar un bar: toma de pedidos, pantalla de cocina en tiempo real, cobro y caja, pedidos por link para WhatsApp con delivery, costos con recetas, gastos y estadísticas. Interfaz en español de Argentina.

- **Guía de instalación (paso a paso, desde la tablet):** [docs/GUIA-INSTALACION.md](docs/GUIA-INSTALACION.md)
- **Guía para empleados:** [docs/GUIA-EMPLEADOS.md](docs/GUIA-EMPLEADOS.md)
- **Script de base de datos:** [supabase/schema.sql](supabase/schema.sql)

## Tecnología
React + TypeScript + Vite + Tailwind CSS · Supabase (Postgres, Auth, Realtime, Row Level Security) · Vercel.

## Pantallas
| Ruta | Para | Qué hace |
|---|---|---|
| `/caja` | Todos | Pedidos abiertos, pedidos por link para confirmar, avisos de "listo" |
| `/caja/nuevo` | Todos | Toma de pedidos (mesa, barra, llevar, delivery), notas, pegar mensaje de WhatsApp |
| `/caja/pedido/:id` | Todos | Detalle, agregar productos, cobrar con vuelto, anular, reimprimir |
| `/cocina` | Todos | Tarjetas en tiempo real, sonido, Wake Lock, colores por demora |
| `/cierre` | Todos | Cierre de caja del día |
| `/panel` | Dueño | Estadísticas con comparación y exportación Excel/CSV |
| `/menu`, `/insumos`, `/gastos`, `/historial` | Dueño | Menú y márgenes, recetas, gastos, historial |
| `/ajustes` | Todos (parte solo dueño) | Modo del dispositivo, impresora, datos del local, pedidos por link, usuarios |
| `/pedir` | Clientes (sin login) | Menú público para pedir; `/pedir/:id` muestra el estado |

## Desarrollo
```bash
cp .env.example .env    # completar con los datos de Supabase
npm install
npm run dev
npm test                # pruebas de lógica (formato, comanda ESC/POS, estadísticas, lector de WhatsApp)
```

La carpeta `dev/` tiene un entorno de pruebas local que imita a Supabase sobre un Postgres local (mismas políticas RLS) y pruebas de punta a punta con Playwright. No se usa en producción.
