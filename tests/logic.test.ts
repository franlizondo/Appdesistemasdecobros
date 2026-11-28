import { describe, expect, it } from 'vitest'
import { money, parseAmount } from '../src/lib/format'
import { businessDay, makePeriod, previousPeriod } from '../src/lib/dates'
import { buildComanda } from '../src/lib/printer'
import { encodeText, wrap, LINE_WIDTH } from '../src/lib/escpos'
import { computeStats } from '../src/lib/stats'
import { quickCashAmounts } from '../src/components/CheckoutModal'
import { DEFAULT_DEVICE } from '../src/lib/device'
import type { SalesLine } from '../src/lib/types'

/** Convierte los bytes ESC/POS en el texto que sale en el papel (sin comandos). */
function paperText(bytes: Uint8Array): string[] {
  const out: number[] = []
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b === 0x1b) { const c = bytes[i + 1]; i += c === 0x40 ? 1 : 2; continue }
    if (b === 0x1d) { const c = bytes[i + 1]; i += c === 0x56 ? 3 : 2; continue }
    out.push(b)
  }
  const cp850: Record<number, string> = { 0xa0: 'á', 0x82: 'é', 0xa1: 'í', 0xa2: 'ó', 0xa3: 'ú', 0xa4: 'ñ', 0xa5: 'Ñ' }
  return out.map((b) => cp850[b] ?? String.fromCharCode(b)).join('').split('\n')
}

describe('formato de pesos', () => {
  it('muestra $ 12.500', () => {
    expect(money(12500)).toBe('$ 12.500')
    expect(money(1234567.5)).toBe('$ 1.234.567,5')
    expect(money(-300)).toBe('-$ 300')
  })
  it('entiende lo que escribe el usuario', () => {
    expect(parseAmount('12500')).toBe(12500)
    expect(parseAmount('12.500')).toBe(12500)
    expect(parseAmount('$ 12.500,50')).toBe(12500.5)
    expect(parseAmount('0,15')).toBe(0.15)
    expect(parseAmount('1.5')).toBe(1.5)
    expect(parseAmount('')).toBeNull()
  })
})

describe('día de trabajo', () => {
  it('lo vendido a la madrugada cuenta para el día anterior', () => {
    // 28/11 02:30 en Argentina = 05:30 UTC
    expect(businessDay(new Date('2026-11-28T05:30:00Z'), 6)).toBe('2026-11-27')
    // 28/11 07:00 en Argentina
    expect(businessDay(new Date('2026-11-28T10:00:00Z'), 6)).toBe('2026-11-28')
  })
  it('compara el mes con el mismo tramo del mes anterior', () => {
    const p = makePeriod('mes', '2026-11-10')
    expect(p).toMatchObject({ from: '2026-11-01', to: '2026-11-10' })
    expect(previousPeriod(p)).toMatchObject({ from: '2026-10-01', to: '2026-10-10' })
    const prevMonth = makePeriod('mes_anterior', '2026-03-05')
    expect(prevMonth).toMatchObject({ from: '2026-02-01', to: '2026-02-28' })
    expect(previousPeriod(prevMonth)).toMatchObject({ from: '2026-01-01', to: '2026-01-31' })
  })
})

describe('vuelto', () => {
  it('sugiere billetes redondos', () => {
    expect(quickCashAmounts(47500)).toEqual([47500, 48000, 50000, 60000])
  })
})

describe('comanda 58 mm', () => {
  const bytes = buildComanda(
    {
      barName: 'La Esquina', number: 12, seq: 2, type: 'mesa', tableNumber: 4, customerName: null,
      createdAt: '2026-11-28T00:35:00Z',
      items: [
        { name: 'Hamburguesa completa con papas rústicas', quantity: 2, notes: 'Sin cebolla, bien cocida', toKitchen: true },
        { name: 'Pinta IPA', quantity: 3, notes: null, toKitchen: false },
        { name: 'Papas', quantity: 1, notes: 'abcdefghij abcdefghij abcde y una nota bastante larga', toKitchen: true },
      ],
    },
    DEFAULT_DEVICE,
  )
  const lines = paperText(bytes)
  it('empieza inicializando la impresora y elige la tabla de acentos', () => {
    expect([...bytes.slice(0, 5)]).toEqual([0x1b, 0x40, 0x1b, 0x74, 2])
  })
  it('tiene número, mesa, agregado, productos y notas', () => {
    const t = lines.join('\n')
    expect(t).toContain('LA ESQUINA')
    expect(t).toContain('PEDIDO #12')
    expect(t).toContain('AGREGADO 1')
    expect(t).toContain('MESA 4')
    expect(t).toContain('2 x Hamburguesa completa')
    expect(t).toContain('Sin cebolla, bien cocida')
    expect(t).toContain('3 x Pinta IPA')
    expect(t).toContain('1 x Papas')
    expect(t).toContain('BARRA / BEBIDAS')
    expect(t).toContain('27/11/2026 21:35')
  })
  it('ninguna línea supera los 32 caracteres', () => {
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(LINE_WIDTH)
  })
  it('acentos en CP850 o sin acentos', () => {
    expect(encodeText('ñá', 'cp850')).toEqual([0xa4, 0xa0])
    expect(encodeText('Ñandú', 'sin_acentos')).toEqual([...'Nandu'].map((c) => c.charCodeAt(0)))
  })
  it('corta palabras largas', () => {
    expect(wrap('uno dos tres cuatro', 8)).toEqual(['uno dos', 'tres', 'cuatro'])
  })
  it('vista previa', () => console.log('\n' + lines.map((l) => `|${l.padEnd(32)}|`).join('\n')))
})

describe('estadísticas', () => {
  const line = (p: Partial<SalesLine>): SalesLine => ({
    item_id: Math.random().toString(), order_id: 'o1', number: 1, business_day: '2026-11-27', opened_at: '2026-11-28T00:00:00Z',
    closed_at: '2026-11-28T01:00:00Z', type: 'mesa', table_number: 1, customer_name: null, payment_method: 'efectivo',
    product_id: 'p1', product_name: 'Hamburguesa', category_id: 'c1', category_name: 'Hamburguesas', kind: 'comida',
    quantity: 2, unit_price: 10000, unit_cost: 3000, subtotal: 20000, cost_total: 6000, ...p,
  })
  const s = computeStats({
    from: '2026-11-26', to: '2026-11-27',
    orders: [
      { id: 'o1', business_day: '2026-11-27', total: 25000, payment_method: 'efectivo', opened_at: '2026-11-28T00:00:00Z' },
      { id: 'o2', business_day: '2026-11-27', total: 5000, payment_method: 'tarjeta', opened_at: '2026-11-28T01:00:00Z' },
    ],
    lines: [
      line({}),
      line({ product_id: 'p2', product_name: 'Pinta', category_name: 'Cervezas', kind: 'bebida', quantity: 1, unit_price: 5000, unit_cost: 1500, subtotal: 5000, cost_total: 1500 }),
      line({ order_id: 'o2', product_id: 'p2', product_name: 'Pinta', category_name: 'Cervezas', kind: 'bebida', quantity: 1, unit_price: 5000, unit_cost: 1500, subtotal: 5000, cost_total: 1500 }),
    ],
    expenses: [{ id: 'e', date: '2026-11-26', category: 'alquiler', description: null, amount: 10000, created_at: '' }],
  })
  it('calcula ventas, ganancias y promedios', () => {
    expect(s.sales).toBe(30000)
    expect(s.cost).toBe(9000)
    expect(s.gross).toBe(21000)
    expect(s.grossPct).toBeCloseTo(70)
    expect(s.net).toBe(11000)
    expect(s.avgTicket).toBe(15000)
    expect(s.daysWithSales).toBe(1)
    expect(s.avgPerDay).toBe(30000)
    expect(s.byDay).toHaveLength(2)
    expect(s.byMethod.find((m) => m.method === 'tarjeta')?.total).toBe(5000)
    expect(s.byKind.find((k) => k.kind === 'bebida')?.sales).toBe(10000)
    expect(s.products[0].name).toBe('Hamburguesa')
    expect(s.byHour.map((h) => h.hour)).toEqual([21, 22])
  })
})
