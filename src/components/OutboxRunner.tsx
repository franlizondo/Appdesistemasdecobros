import { useEffect } from 'react'
import { flushOutbox, getOutbox, onOutboxSent } from '../lib/outbox'
import { useToast } from '../context/ToastContext'
import { usePrinter } from '../hooks/usePrinter'
import { useApp } from '../context/AppContext'

/** Reintenta en segundo plano los pedidos que quedaron sin enviar. */
export function OutboxRunner() {
  const toast = useToast()
  const { online } = useApp()
  const printer = usePrinter()

  useEffect(() => {
    return onOutboxSent((entry, result) => {
      toast({ type: 'success', title: `Pedido #${result.number} enviado`, message: `${entry.label}: llegó bien después del corte de internet.` })
      if (printer.enabled && printer.autoPrint && !result.duplicate) {
        void printer.printComanda({
          number: result.number, seq: result.seq, type: entry.payload.type,
          tableNumber: entry.payload.table_number ?? null, customerName: entry.payload.customer_name ?? null,
          phone: entry.payload.customer_phone, address: entry.payload.delivery_address,
          createdAt: new Date(), items: entry.payload.items.map((i) => ({ name: i.name, quantity: i.quantity, notes: i.notes ?? null, toKitchen: i.to_kitchen })),
        })
      }
    })
  }, [toast, printer])

  useEffect(() => {
    if (online) void flushOutbox()
    const t = setInterval(() => {
      if (getOutbox().some((e) => !e.failed)) void flushOutbox()
    }, 8000)
    const onOnline = () => void flushOutbox()
    window.addEventListener('online', onOnline)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', onOnline)
    }
  }, [online])

  return null
}
