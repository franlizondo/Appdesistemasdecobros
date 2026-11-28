import { EscPos, LINE_WIDTH, toBase64, wrap } from './escpos'
import type { DeviceSettings } from './device'
import { dateTime, money } from './format'
import type { OrderType, PaymentMethod } from './types'
import { PAYMENT_LABELS } from './types'

export interface ComandaData {
  barName: string
  number: number
  seq: number
  type: OrderType
  tableNumber: number | null
  customerName: string | null
  createdAt: string | Date
  items: { name: string; quantity: number; notes: string | null; toKitchen: boolean }[]
  reprint?: boolean
  phone?: string | null
  address?: string | null
  paymentNote?: string | null
}

export function orderLabel(type: OrderType, table: number | null, customer: string | null): string {
  if (type === 'mesa') return `Mesa ${table ?? '?'}`
  if (type === 'llevar') return customer ? `Para llevar · ${customer}` : 'Para llevar'
  if (type === 'delivery') return customer ? `Delivery · ${customer}` : 'Delivery'
  return customer ? `Barra · ${customer}` : 'Barra'
}

export function buildComanda(d: ComandaData, device: DeviceSettings): Uint8Array {
  const p = new EscPos(device.printerCharset)
  p.align('center').bold(true).size(2, 2).wrapped(d.barName.toUpperCase())
  p.size(1, 1).bold(false).line(d.reprint ? 'COMANDA (REIMPRESION)' : 'COMANDA')
  p.rule('=')
  p.size(2, 2).bold(true).line(`PEDIDO #${d.number}`)
  if (d.seq > 1) p.size(1, 2).line(`*** AGREGADO ${d.seq - 1} ***`)
  const label =
    d.type === 'mesa' ? `MESA ${d.tableNumber ?? '?'}` : d.type === 'llevar' ? 'PARA LLEVAR' : d.type === 'delivery' ? 'DELIVERY' : 'BARRA'
  p.size(2, 2).line(label)
  if (d.customerName) p.size(1, 2).wrapped(d.customerName.toUpperCase())
  p.size(1, 1).bold(false).line(dateTime(d.createdAt))
  if (d.address || d.phone || d.paymentNote) {
    p.align('left').rule('-')
    if (d.address) p.bold(true).wrapped(`Dir: ${d.address}`, '     ').bold(false)
    if (d.phone) p.line(`Tel: ${d.phone}`)
    if (d.paymentNote) p.wrapped(d.paymentNote)
    p.align('center')
  }
  p.rule('=').align('left')

  const kitchen = d.items.filter((i) => i.toKitchen)
  const bar = d.items.filter((i) => !i.toKitchen)
  const printGroup = (title: string, items: ComandaData['items']) => {
    if (!items.length) return
    p.bold(true).size(1, 1).line(title).bold(false)
    for (const it of items) {
      p.size(1, 2).bold(true).wrapped(`${it.quantity} x ${it.name}`, '    ')
      if (it.notes) {
        const noteLines = wrap(it.notes, LINE_WIDTH - 7)
        p.size(1, 1).bold(true).invert(true).text(' NOTA ').invert(false).line(' ' + noteLines[0])
        for (const l of noteLines.slice(1)) p.line('       ' + l)
      }
      p.bold(false).size(1, 1)
    }
    p.rule('-')
  }
  if (kitchen.length && bar.length) {
    printGroup('COCINA', kitchen)
    printGroup('BARRA / BEBIDAS', bar)
  } else {
    printGroup('PRODUCTOS', d.items)
  }
  const units = d.items.reduce((s, i) => s + i.quantity, 0)
  p.align('center').line(`${units} producto${units === 1 ? '' : 's'}`)
  p.feed(4).cut()
  return p.build()
}

export function buildTestPage(barName: string, device: DeviceSettings): Uint8Array {
  const p = new EscPos(device.printerCharset)
  p.align('center').bold(true).size(2, 2).wrapped(barName.toUpperCase())
  p.size(1, 1).bold(false).line('Prueba de impresion').rule('=')
  p.align('left').line('Letra normal: 32 caracteres')
  p.line('12345678901234567890123456789012')
  p.size(1, 2).bold(true).line('Letra alta y negrita').size(1, 1).bold(false)
  p.size(2, 2).line('GRANDE').size(1, 1)
  p.rule('-')
  p.line('Acentos: áéíóú ñ Ñ ¿? ¡!')
  p.line('Si los acentos salen raros,')
  p.line('en Ajustes elegi "Sin acentos".')
  p.rule('-')
  p.align('center').line(dateTime(new Date()))
  p.feed(4).cut()
  return p.build()
}

export interface CierreData {
  barName: string
  dayLabel: string
  total: number
  orders: number
  byMethod: { method: PaymentMethod; total: number; count: number }[]
  top: { name: string; quantity: number }[]
  voids: number
}

export function buildCierre(d: CierreData, device: DeviceSettings): Uint8Array {
  const p = new EscPos(device.printerCharset)
  p.align('center').bold(true).size(2, 2).wrapped(d.barName.toUpperCase())
  p.size(1, 1).line('CIERRE DE CAJA').bold(false).line(d.dayLabel).rule('=').align('left')
  p.size(1, 2).bold(true).pair('TOTAL', money(d.total)).size(1, 1).bold(false)
  p.pair('Pedidos cobrados', String(d.orders))
  p.rule('-')
  for (const m of d.byMethod) p.pair(`${PAYMENT_LABELS[m.method]} (${m.count})`, money(m.total))
  p.rule('-').bold(true).line('Mas vendidos').bold(false)
  for (const t of d.top.slice(0, 10)) p.pair(t.name.slice(0, 24), `x${t.quantity}`)
  p.rule('-')
  p.pair('Anulaciones', String(d.voids))
  p.align('center').line(`Impreso ${dateTime(new Date())}`)
  p.feed(4).cut()
  return p.build()
}

export interface PrintResult {
  ok: boolean
  message?: string
}

/**
 * Envía los bytes a la app RawBT (Android) que los manda a la impresora Bluetooth.
 * El navegador no puede saber si el papel salió; lo que sí detecta es si RawBT se abrió.
 */
export function sendToRawBT(bytes: Uint8Array, device: DeviceSettings): Promise<PrintResult> {
  if (!/android/i.test(navigator.userAgent)) {
    return Promise.resolve({ ok: false, message: 'La impresión con RawBT funciona solo en Android.' })
  }
  const url = `intent:base64,${toBase64(bytes)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`
  return new Promise((resolve) => {
    let left = false
    const mark = () => {
      if (document.visibilityState === 'hidden' || !document.hasFocus()) left = true
    }
    document.addEventListener('visibilitychange', mark)
    window.addEventListener('blur', mark)
    const done = (r: PrintResult) => {
      document.removeEventListener('visibilitychange', mark)
      window.removeEventListener('blur', mark)
      resolve(r)
    }
    try {
      window.location.href = url
    } catch {
      done({ ok: false, message: 'No se pudo abrir RawBT.' })
      return
    }
    if (!device.printCheck) {
      setTimeout(() => done({ ok: true }), 300)
      return
    }
    setTimeout(() => {
      done(left ? { ok: true } : { ok: false, message: 'No se pudo confirmar que RawBT recibió la comanda.' })
    }, 2500)
  })
}
