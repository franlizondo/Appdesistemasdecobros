// Prueba del dueño (solo desarrollo): insumos, recetas, gastos, panel e historial.
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright')
const BASE = process.env.BASE ?? 'http://localhost:5173'
const OUT = new URL('./screens/', import.meta.url).pathname
fs.mkdirSync(OUT, { recursive: true })
const only = process.env.STAGE
const errors = []
const check = (c, m) => { if (!c) { errors.push(m); console.log('  ✗', m) } else console.log('  ✓', m) }
const shot = (p, n) => p.screenshot({ path: `${OUT}owner-${n}.png` })

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const p = await ctx.newPage()
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
await p.goto(`${BASE}/login`)
await p.fill('input[type=email]', 'dueno@bar.test')
await p.fill('input[type=password]', 'dueno123')
await p.click('button[type=submit]')
await p.waitForURL('**/panel')
check(true, 'dueño entra al panel')

if (!only || only === '4') {
  console.log('Etapa 4: insumos, recetas y gastos')
  await p.goto(`${BASE}/insumos`)
  for (const [name, unit, price] of [['Carne picada', 'Kilo', '9000'], ['Pan de hamburguesa', 'Unidad', '400'], ['Queso cheddar', 'Kilo', '12000']]) {
    await p.getByRole('button', { name: 'Nuevo insumo' }).click()
    const d = p.getByRole('dialog')
    await d.locator('input').first().fill(name)
    await d.getByRole('button', { name: unit }).click()
    await d.locator('input').nth(1).fill(price)
    await d.getByRole('button', { name: 'Guardar' }).click()
    await p.getByText(name).first().waitFor()
  }
  await p.goto(`${BASE}/menu`)
  await p.getByRole('button', { name: /Hamburguesa completa/ }).first().click()
  const d = p.getByRole('dialog')
  await d.getByRole('button', { name: 'Con receta' }).click()
  const addRow = async (supply, qty, unitLabel) => {
    await d.getByRole('button', { name: 'Agregar insumo' }).click()
    const row = d.locator('select').filter({ hasText: 'Carne picada' }).last().locator('..')
    await row.locator('select').first().selectOption({ label: new RegExp(supply).source ? undefined : supply }).catch(() => {})
    const sel = row.locator('select').first()
    const opts = await sel.locator('option').allTextContents()
    await sel.selectOption({ index: opts.findIndex((o) => o.startsWith(supply)) })
    await row.locator('input').fill(qty)
    if (unitLabel) await row.locator('select').nth(1).selectOption({ label: unitLabel })
  }
  await addRow('Pan de hamburguesa', '1')
  await addRow('Carne picada', '150', 'gramos')
  await addRow('Queso cheddar', '40', 'gramos')
  const costBox = await d.getByText('Costo', { exact: true }).last().locator('..').innerText()
  check(costBox.includes('2.230'), `costo por receta 400 + 1350 + 480 = 2.230 (vio ${costBox.replace(/\n/g, ' ')})`)
  await shot(p, 'receta')
  await d.getByRole('button', { name: 'Guardar' }).click()
  await p.getByText('Producto actualizado').waitFor()
  await p.getByText(/Costo \$ 2\.230 \(receta\)/).waitFor()
  await shot(p, 'menu')
  // Subir el precio de la carne
  await p.goto(`${BASE}/insumos`)
  await p.getByRole('button', { name: /Carne picada/ }).first().click()
  await p.getByRole('dialog').locator('input').nth(1).fill('10000')
  await p.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click()
  await p.getByText(/Se recalculó el costo de 1 producto/).waitFor()
  check(true, 'aviso de recálculo')
  await shot(p, 'insumos')
  await p.goto(`${BASE}/menu`)
  await p.getByText(/Costo \$ 2\.380 \(receta\)/).waitFor()
  check(true, 'costo recalculado a 2.380 al subir la carne')
  // Gastos
  await p.goto(`${BASE}/gastos`)
  await p.getByText('Total del mes').waitFor()
  await p.waitForTimeout(800)
  const parseTotal = async () => Number((await p.getByText('Total del mes').locator('..').innerText()).replace(/[^\d]/g, ''))
  const before = await parseTotal()
  for (const [cat, amount, desc] of [['Alquiler', '350000', 'Alquiler del local'], ['Mercadería', '82.500', 'Carnicería']]) {
    await p.getByRole('button', { name: 'Cargar gasto' }).click()
    const g = p.getByRole('dialog')
    await g.getByRole('button', { name: cat, exact: true }).click()
    await g.locator('input').nth(0).fill(amount)
    await g.locator('input').nth(1).fill(desc)
    await g.getByRole('button', { name: 'Guardar' }).click()
    await p.getByText(desc).waitFor()
  }
  await p.waitForTimeout(500)
  const after = await parseTotal()
  check(after - before === 432500, `los gastos suman 432.500 (antes ${before}, después ${after})`)
  await shot(p, 'gastos')
}

if (!only || only === '5') {
  console.log('Etapa 5: panel e historial')
  await p.goto(`${BASE}/panel`)
  await p.getByText('Ventas', { exact: true }).first().waitFor()
  await p.waitForTimeout(1500)
  await shot(p, 'panel')
  await p.screenshot({ path: `${OUT}owner-panel-full.png`, fullPage: true })
  const txt = await p.locator('main').innerText()
  check(/Ganancia neta/.test(txt) && /Ticket promedio/.test(txt), 'panel muestra ganancia neta y ticket promedio')
  for (const k of ['Esta semana', 'Este mes', 'Mes anterior']) {
    await p.getByRole('button', { name: k }).click()
    await p.waitForTimeout(500)
  }
  await p.getByRole('button', { name: 'Este mes' }).click()
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Excel' }).click()])
  check((await dl.suggestedFilename()).endsWith('.xlsx'), 'exporta Excel ' + (await dl.suggestedFilename()))
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'CSV' }).click()])
  const csvPath = await dl2.path()
  const csv = fs.readFileSync(csvPath, 'utf8')
  check(csv.split('\n').length > 2, `exporta CSV (${csv.split('\n').length} líneas)`)
  await p.goto(`${BASE}/historial`)
  await p.getByText(/^#\d+$/).first().waitFor()
  await shot(p, 'historial')
  const phone = await browser.newContext({ ...devices['Pixel 7'] })
  const pp = await phone.newPage()
  await pp.goto(`${BASE}/login`)
  await pp.fill('input[type=email]', 'dueno@bar.test')
  await pp.fill('input[type=password]', 'dueno123')
  await pp.click('button[type=submit]')
  await pp.waitForURL('**/panel')
  await pp.waitForTimeout(1500)
  await pp.screenshot({ path: `${OUT}owner-panel-celular.png` })
}
await browser.close()
console.log(errors.length ? `\nFALLAS (${errors.length}):\n- ${errors.join('\n- ')}` : '\nTODO OK')
process.exit(errors.length ? 1 : 0)
