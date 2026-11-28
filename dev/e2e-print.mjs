// Etapa 6 (solo desarrollo): impresión activada sin impresora → el pedido igual se guarda.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const BASE = process.env.BASE ?? 'http://localhost:5173'
const OUT = new URL('./screens/', import.meta.url).pathname
const errors = []
const check = (c, m) => { if (!c) { errors.push(m); console.log('  ✗', m) } else console.log('  ✓', m) }
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' })
const p = await ctx.newPage()
const intents = []
await p.addInitScript(() => {
  // Registrar a dónde intenta ir la app (en el navegador de prueba no existe RawBT)
  window.__intents = []
})
p.on('request', (r) => { if (r.url().startsWith('intent:')) intents.push(r.url()) })
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
await p.goto(`${BASE}/login`)
await p.fill('input[type=email]', 'mozo@bar.test')
await p.fill('input[type=password]', 'mozo123')
await p.click('button[type=submit]')
await p.waitForURL('**/caja')
console.log('Ajustes: activar impresión')
await p.goto(`${BASE}/ajustes`)
check(await p.getByText('Desactivada').waitFor({ timeout: 5000 }).then(() => true, () => false), 'impresión desactivada por defecto')
await p.getByRole('switch', { name: /Imprimir comandas/ }).click()
await p.getByRole('button', { name: 'Imprimir prueba' }).waitFor()
await p.screenshot({ path: `${OUT}print-ajustes.png` })
console.log('Pedido con impresión activada')
await p.goto(`${BASE}/caja/nuevo`)
await p.getByRole('button', { name: 'Llevar', exact: true }).click()
await p.getByPlaceholder(/Nombre del cliente/).fill('Juan')
await p.getByRole('button', { name: /Fugazzeta/ }).click()
await p.getByRole('button', { name: 'Enviar pedido' }).click()
await p.waitForURL('**/caja')
await p.getByText(/No se imprimió la comanda/).waitFor({ timeout: 8000 })
check(true, 'aviso de que no se imprimió')
check(await p.getByRole('button', { name: 'Reintentar' }).count() > 0, 'botón Reintentar en el aviso')
check(await p.getByText('Para llevar · Juan').count() > 0, 'el pedido igual quedó guardado')
await p.screenshot({ path: `${OUT}print-fallo.png` })
await p.getByText('Para llevar · Juan').first().click()
check(await p.getByRole('button', { name: 'Reimprimir comanda' }).first().waitFor({ timeout: 5000 }).then(() => true, () => false), 'botón de reimprimir en el detalle')
await browser.close()
console.log(errors.length ? `\nFALLAS:\n- ${errors.join('\n- ')}` : '\nTODO OK')
process.exit(errors.length ? 1 : 0)
