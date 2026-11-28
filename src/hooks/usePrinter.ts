import { useCallback } from 'react'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { buildCierre, buildComanda, buildTestPage, sendToRawBT, type CierreData, type ComandaData } from '../lib/printer'
import { supabase, errorMessage } from '../lib/supabase'
import type { Order, OrderItem, Ticket } from '../lib/types'

export function usePrinter() {
  const { settings, device } = useApp()
  const toast = useToast()

  const send = useCallback(
    async (bytes: Uint8Array, what: string, retry?: () => void) => {
      const r = await sendToRawBT(bytes, device)
      if (!r.ok) {
        toast({
          type: 'warning',
          title: `No se imprimió ${what}`,
          message: `${r.message ?? ''} Revisá que la impresora esté prendida y que RawBT esté instalada.`,
          action: retry ? { label: 'Reintentar', onClick: retry } : undefined,
          duration: 12000,
        })
      }
      return r.ok
    },
    [device, toast],
  )

  const printComanda = useCallback(
    async (data: Omit<ComandaData, 'barName'>): Promise<boolean> => {
      const full = { ...data, barName: settings.bar_name }
      const retry = () => void send(buildComanda({ ...full, reprint: true }, device), `la comanda #${data.number}`)
      return send(buildComanda(full, device), `la comanda #${data.number}`, retry)
    },
    [settings.bar_name, device, send],
  )

  const reprintTicket = useCallback(
    async (ticketId: string) => {
      const t = await supabase.from('kitchen_tickets').select('*').eq('id', ticketId).single()
      if (t.error) return toast({ type: 'error', title: 'No se pudo reimprimir', message: errorMessage(t.error) })
      const ticket = t.data as Ticket
      const [o, i] = await Promise.all([
        supabase.from('orders').select('*').eq('id', ticket.order_id).single(),
        supabase.from('order_items').select('*').eq('ticket_id', ticketId).eq('status', 'activo').order('created_at'),
      ])
      if (o.error || i.error) return toast({ type: 'error', title: 'No se pudo reimprimir', message: errorMessage(o.error || i.error) })
      const order = o.data as Order
      const items = (i.data as OrderItem[]).map((x) => ({ name: x.product_name, quantity: x.quantity, notes: x.notes, toKitchen: x.to_kitchen }))
      if (!items.length) return toast({ type: 'info', title: 'Esa comanda no tiene productos activos' })
      await send(
        buildComanda(
          {
            barName: settings.bar_name, number: order.number, seq: ticket.seq, type: order.type,
            tableNumber: order.table_number, customerName: order.customer_name, createdAt: ticket.created_at, items, reprint: true,
            phone: order.customer_phone, address: order.delivery_address, paymentNote: order.payment_note,
          },
          device,
        ),
        `la comanda #${order.number}`,
      )
    },
    [settings.bar_name, device, send, toast],
  )

  const printTest = useCallback(async () => {
    const ok = await send(buildTestPage(settings.bar_name, device), 'la prueba')
    if (ok) toast({ type: 'success', title: 'Prueba enviada a RawBT', message: 'Si no salió el papel, revisá la impresora en RawBT.' })
  }, [settings.bar_name, device, send, toast])

  const printCierre = useCallback(
    (d: Omit<CierreData, 'barName'>) => send(buildCierre({ ...d, barName: settings.bar_name }, device), 'el cierre'),
    [settings.bar_name, device, send],
  )

  return { enabled: device.printingEnabled, autoPrint: device.autoPrint, printComanda, reprintTicket, printTest, printCierre }
}
