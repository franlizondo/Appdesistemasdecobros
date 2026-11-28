import { useEffect, useMemo, useState } from 'react'
import { Button, Modal } from './ui'
import { money, parseAmount } from '../lib/format'
import { PAYMENT_LABELS, PAYMENT_METHODS, type Order, type PaymentMethod } from '../lib/types'
import { supabase, errorMessage } from '../lib/supabase'
import { labelOf } from '../lib/orders'

const METHOD_ICON: Record<PaymentMethod, string> = { efectivo: '💵', transferencia: '🏦', tarjeta: '💳', mercadopago: '📱' }

export function quickCashAmounts(total: number): number[] {
  const set = new Set<number>([total])
  for (const step of [1000, 2000, 5000, 10000, 20000]) set.add(Math.ceil(total / step) * step)
  return [...set].filter((v) => v >= total && v > 0).sort((a, b) => a - b).slice(0, 5)
}

export function CheckoutModal({ order, open, onClose, onDone }: { order: Order; open: boolean; onClose: () => void; onDone: (o: Order) => void }) {
  const [method, setMethod] = useState<PaymentMethod | null>(null)
  const [received, setReceived] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setMethod(order.payment_note?.startsWith('Paga por transferencia') ? 'transferencia' : null)
      setReceived('')
      setError(null)
    }
  }, [open])

  const receivedNum = parseAmount(received)
  const change = receivedNum != null ? receivedNum - order.total : null
  const quick = useMemo(() => quickCashAmounts(order.total), [order.total])
  const cashInvalid = method === 'efectivo' && receivedNum != null && receivedNum < order.total

  const confirm = async () => {
    if (!method) return
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('close_order', {
      p_order_id: order.id,
      p_method: method,
      p_cash_received: method === 'efectivo' ? (receivedNum ?? order.total) : null,
    })
    setBusy(false)
    if (error) {
      setError(errorMessage(error) + (/conexión/.test(errorMessage(error)) ? ' Esperá a que vuelva y cobrá de nuevo.' : ''))
      return
    }
    onDone(data as Order)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Cobrar · ${labelOf(order)}`}
      footer={
        <Button size="xl" className="w-full" icon="check" disabled={!method || cashInvalid} loading={busy} onClick={confirm}>
          {method ? `Cobrar ${money(order.total)} con ${PAYMENT_LABELS[method]}` : 'Elegí el medio de pago'}
        </Button>
      }
    >
      <div className="mb-5 rounded-2xl bg-surface-2 px-5 py-4 text-center">
        <p className="text-ink-2">Total a cobrar · Pedido #{order.number}</p>
        <p className="text-5xl font-extrabold tracking-tight">{money(order.total)}</p>
      </div>
      {order.payment_note && <p className="mb-3 rounded-xl bg-accent-soft px-4 py-2.5 font-semibold text-accent">{order.payment_note}</p>}
      <div className="grid grid-cols-2 gap-2.5">
        {PAYMENT_METHODS.map((m) => (
          <button
            key={m}
            onClick={() => setMethod(m)}
            className={`flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl border-2 text-lg font-bold transition active:scale-[0.98] ${
              method === m ? 'border-accent bg-accent text-accent-ink shadow-lg' : 'border-line bg-surface-2'
            }`}
          >
            <span className="text-2xl">{METHOD_ICON[m]}</span>
            {PAYMENT_LABELS[m]}
          </button>
        ))}
      </div>

      {method === 'efectivo' && (
        <div className="mt-5">
          <span className="label">¿Con cuánto paga?</span>
          <input className="input h-16 text-3xl font-bold" inputMode="decimal" autoFocus placeholder={money(order.total)} value={received} onChange={(e) => setReceived(e.target.value)} />
          <div className="mt-2.5 flex flex-wrap gap-2">
            {quick.map((v) => (
              <button key={v} className="chip min-h-12" onClick={() => setReceived(String(v))}>{v === order.total ? 'Justo' : money(v)}</button>
            ))}
          </div>
          <div className={`mt-4 rounded-2xl px-5 py-4 text-center ${cashInvalid ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
            {cashInvalid ? (
              <p className="text-lg font-bold">Faltan {money(order.total - (receivedNum ?? 0))}</p>
            ) : (
              <>
                <p className="font-medium">Vuelto</p>
                <p className="text-4xl font-extrabold">{money(change != null && change > 0 ? change : 0)}</p>
              </>
            )}
          </div>
        </div>
      )}
      {error && <p className="mt-4 rounded-xl bg-danger-soft px-4 py-3 font-semibold text-danger">{error}</p>}
    </Modal>
  )
}
