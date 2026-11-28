// Verifica que la cocina reproduzca el aviso sonoro al llegar un pedido (solo desarrollo)
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright')
const BASE = process.env.BASE ?? 'http://localhost:5173'
const errors = []
const check = (c, m) => { if (!c) { errors.push(m); console.log('  ✗', m) } else console.log('  ✓', m) }
const browser = await chromium.launch()
async function login(ctx, email, pass) {
  const p = await ctx.newPage()
  await p.addInitScript(() => {
    window.__plays = 0
    const orig = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () { if (!this.muted) window.__plays++; return orig.call(this) }
  })
  await p.goto(`${BASE}/login`)
  await p.fill('input[type=email]', email)
  await p.fill('input[type=password]', pass)
  await p.click('button[type=submit]')
  await p.waitForURL((u) => !u.pathname.startsWith('/login'))
  return p
}
const k = await login(await browser.newContext({ ...devices['Pixel 7'] }), 'cocina@bar.test', 'cocina123')
await k.goto(`${BASE}/cocina`)
await k.getByText('Tocá acá para activar el aviso sonoro').click()
await k.waitForTimeout(1500)
check(await k.getByText('Tocá acá para activar el aviso sonoro').count() === 0, 'el sonido queda activado (desaparece el cartel)')
const before = await k.evaluate(() => window.__plays)
const c = await login(await browser.newContext({ viewport: { width: 1280, height: 800 } }), 'mozo@bar.test', 'mozo123')
await c.goto(`${BASE}/caja/nuevo`)
await c.getByRole('button', { name: 'Barra', exact: true }).click()
await c.getByRole('button', { name: /Rabas/ }).click()
await c.getByRole('button', { name: 'Enviar pedido' }).click()
await k.getByText('¡PEDIDO NUEVO!').waitFor({ timeout: 15000 })
check(true, 'la pantalla de cocina destella con "¡PEDIDO NUEVO!"')
await k.waitForTimeout(500)
const after = await k.evaluate(() => window.__plays)
check(after > before, `se reprodujo el sonido (${before} → ${after})`)
await k.screenshot({ path: new URL('./screens/cocina-alerta.png', import.meta.url).pathname })
await browser.close()
console.log(errors.length ? `\nFALLAS:\n- ${errors.join('\n- ')}` : '\nTODO OK')
process.exit(errors.length ? 1 : 0)
