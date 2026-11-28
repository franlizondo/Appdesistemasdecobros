import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { useRealtime } from '../hooks/useRealtime'
import { usePrinter } from '../hooks/usePrinter'
import { Badge, Button, Modal, ReasonDialog } from './ui'
import { supabase, errorMessage } from '../lib/supabase'
import { elapsed, money, time } from '../lib/format'
import { openWhatsApp } from '../lib/whatsapp'
import { playNewOrder } from '../lib/sound'
import type { WebOrder } from '../lib/types'

function normalize(w: WebOrder): WebOrder {
  return { ...w, total: Number(w.total), subtotal: Number(w.subtotal), delivery_fee: Number(w.delivery_fee) }
}

/** Mensajes listos para mandar al cliente por WhatsApp. */
export function acceptMessage(w: WebOrder, number: number, eta: number | null, barName: string, transferInfo: string) {
  const lines = [
    `¡Hola ${w.customer_name}! 👋 Recibimos tu pedido en ${barName}.`,
    `Pedido #${number} · Total ${money(w.total)}${w.delivery_fee ? ` (incluye envío ${money(w.delivery_fee)})` : ''}.`,
    eta ? (w.mode === 'delivery' ? `Te lo llevamos en unos ${eta} minutos.` : `Va a estar listo para retirar en unos ${eta} minutos.`) : '',
    w.payment === 'transferencia' && transferInfo ? `Para transferir: ${transferInfo}. Mandanos el comprobante por acá 🙏` : '',
    '¡Gracias!',
  ]
  return lines.filter(Boolean).join('\n')
}

export function readyMessage(name: string, number: number, delivery: boolean, barName: string) {
  return delivery
    ? `¡Hola ${name}! Tu pedido #${number} de ${barName} ya salió para tu casa 🛵`
    : `¡Hola ${name}! Tu pedido #${number} de ${barName} ya está listo para retirar 🙌`
}

/** Pedidos que hicieron los clientes desde el link, esperando que la caja los acepte. */
export function WebOrdersPanel() {
  const { settings } = useApp()
  const toast = useToast()
  const navigate = useNavigate()
  const printer = usePrinter()
  const [list, setList] = useState<WebOrder[]>([])
  const [accepting, setAccepting] = useState<WebOrder | null>(null)
  const [rejecting, setRejecting] = useState<WebOrder | null>(null)
  const [accepted, setAccepted] = useState<{ w: WebOrder; number: number; orderId: string; eta: number | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [, tick] = useState(0)

  const load = useCallback(async () => {
    const { data } = await supabase.from('web_orders').select('*').eq('status', 'nuevo').order('created_at')
    if (data) setList((data as WebOrder[]).map(normalize))
  }, [])
  useEffect(() => { void load() }, [load])
  useRealtime(['web_orders'], load, 15000)
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30000)
    return () => clearInterval(t)
  }, [])

  const accept = async (w: WebOrder, eta: number | null) => {
    setBusy(true)
    const { data, error } = await supabase.rpc('accept_web_order', { p_id: w.id, p_eta: eta })
    setBusy(false)
    setAccepting(null)
    if (error) return toast({ type: 'error', title: 'No se pudo aceptar', message: errorMessage(error) })
    const r = data as { order_id: string; number: number; seq: number }
    setAccepted({ w, number: r.number, orderId: r.order_id, eta })
    void load()
    if (printer.enabled && printer.autoPrint) {
      void printer.printComanda({
        number: r.number, seq: r.seq, type: w.mode === 'delivery' ? 'delivery' : 'llevar', tableNumber: null, customerName: w.customer_name,
        createdAt: new Date(), phone: w.customer_phone, address: w.address,
        paymentNote: w.payment === 'transferencia' ? 'Paga por transferencia' : 'Paga al retirar / recibir',
        items: w.items.map((i) => ({ name: i.name, quantity: i.quantity, notes: i.notes, toKitchen: true })),
      })
    }
  }

  if (!list.length && !accepted) return null

  return (
    <section className="mb-5">
      {list.length > 0 && (
        <>
          <h2 className="mb-3 flex items-center gap-2 text-xl font-bold">
            <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" /><span className="relative inline-flex h-3 w-3 rounded-full bg-accent" /></span>
            Pedidos por link para confirmar ({list.length})
          </h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {list.map((w) => (
              <article key={w.id} className="card border-accent p-4 ring-1 ring-accent/40">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xl font-extrabold">{w.customer_name}</p>
                    <p className="text-sm text-ink-2">{w.customer_phone} · hace {elapsed(w.created_at).replace(/:\d\d$/, ' min')} ({time(w.created_at)})</p>
                  </div>
                  <p className="text-2xl font-extrabold">{money(w.total)}</p>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge tone={w.mode === 'delivery' ? 'info' : 'neutral'}>{w.mode === 'delivery' ? '🛵 Delivery' : '🛍 Retira'}</Badge>
                  <Badge tone={w.payment === 'transferencia' ? 'accent' : 'neutral'}>{w.payment === 'transferencia' ? 'Paga por transferencia' : 'Paga al retirar'}</Badge>
                </div>
                {w.address && <p className="mt-2 font-semibold">📍 {w.address}</p>}
                <ul className="mt-3 space-y-1">
                  {w.items.map((i, k) => (
                    <li key={k}>
                      <span className="font-semibold">{i.quantity}× {i.name}</span> <span className="text-ink-3">{money(i.unit_price * i.quantity)}</span>
                      {i.notes && <span className="block text-sm text-warn">📝 {i.notes}</span>}
                    </li>
                  ))}
                  {w.delivery_fee > 0 && <li className="text-ink-2">Envío {money(w.delivery_fee)}</li>}
                </ul>
                {w.notes && <p className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">Aclaración: {w.notes}</p>}
                <div className="mt-4 grid grid-cols-[auto_auto_1fr] gap-2">
                  <Button variant="ghost" className="text-danger" onClick={() => setRejecting(w)}>Rechazar</Button>
                  <Button variant="secondary" icon="note" onClick={() => openWhatsApp(w.customer_phone, `Hola ${w.customer_name}! Te escribimos de ${settings.bar_name} por tu pedido.`)}>WhatsApp</Button>
                  <Button size="lg" icon="check" onClick={() => setAccepting(w)}>Aceptar</Button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      <Modal open={!!accepting} onClose={() => setAccepting(null)} title={`Aceptar pedido de ${accepting?.customer_name ?? ''}`}>
        <p className="mb-3 text-ink-2">¿En cuánto tiempo {accepting?.mode === 'delivery' ? 'lo entregan' : 'está listo'}? Va a cocina al aceptar.</p>
        <div className="grid grid-cols-3 gap-2">
          {[15, 20, 30, 40, 50, 60].map((m) => (
            <Button key={m} size="lg" variant="secondary" disabled={busy} onClick={() => accepting && accept(accepting, m)}>{m} min</Button>
          ))}
        </div>
        <Button className="mt-3 w-full" variant="ghost" disabled={busy} onClick={() => accepting && accept(accepting, null)}>Aceptar sin decir tiempo</Button>
      </Modal>

      <Modal
        open={!!accepted}
        onClose={() => setAccepted(null)}
        title={`Pedido #${accepted?.number ?? ''} aceptado ✅`}
        footer={<Button variant="secondary" size="lg" onClick={() => { const id = accepted?.orderId; setAccepted(null); if (id) navigate(`/caja/pedido/${id}`) }}>Ver pedido</Button>}
      >
        <p className="mb-4 text-ink-2">Ya está en cocina. Avisale al cliente con un toque (se abre WhatsApp con el mensaje escrito; solo tenés que tocar enviar).</p>
        {accepted && (
          <>
            <pre className="mb-4 whitespace-pre-wrap rounded-xl bg-surface-2 p-3 font-sans text-sm">{acceptMessage(accepted.w, accepted.number, accepted.eta, settings.bar_name, settings.transfer_info)}</pre>
            <Button size="xl" className="w-full" icon="note" onClick={() => { openWhatsApp(accepted.w.customer_phone, acceptMessage(accepted.w, accepted.number, accepted.eta, settings.bar_name, settings.transfer_info)); setAccepted(null) }}>
              Avisar por WhatsApp
            </Button>
          </>
        )}
      </Modal>

      <ReasonDialog
        open={!!rejecting}
        title={`Rechazar pedido de ${rejecting?.customer_name ?? ''}`}
        description="El cliente lo va a ver en su pantalla. Después podés avisarle por WhatsApp."
        confirmLabel="Rechazar"
        suggestions={['Estamos cerrados', 'No hacemos envíos a esa zona', 'Nos quedamos sin stock', 'Estamos con mucha demora']}
        onCancel={() => setRejecting(null)}
        onConfirm={async (reason) => {
          const w = rejecting!
          const { error } = await supabase.rpc('reject_web_order', { p_id: w.id, p_reason: reason })
          if (error) return toast({ type: 'error', title: 'No se pudo rechazar', message: errorMessage(error) })
          setRejecting(null)
          void load()
          toast({ type: 'info', title: 'Pedido rechazado', action: { label: 'Avisar por WhatsApp', onClick: () => openWhatsApp(w.customer_phone, `Hola ${w.customer_name}, perdón: no podemos tomar tu pedido en ${settings.bar_name}. Motivo: ${reason}.`) } })
        }}
      />
    </section>
  )
}

/** Avisa con sonido en la caja cuando entra un pedido por link (en cualquier pantalla). */
export function WebOrdersNotifier() {
  const { device } = useApp()
  const toast = useToast()
  const navigate = useNavigate()
  const known = useRef<Set<string> | null>(null)
  const check = useCallback(async () => {
    const { data } = await supabase.from('web_orders').select('id,customer_name,total,mode').eq('status', 'nuevo')
    if (!data) return
    const ids = data.map((d) => d.id as string)
    if (known.current === null) { known.current = new Set(ids); return }
    const fresh = data.filter((d) => !known.current!.has(d.id))
    known.current = new Set(ids)
    if (!fresh.length) return
    if (device.soundEnabled) void playNewOrder()
    window.dispatchEvent(new Event('bar:refresh'))
    for (const f of fresh) {
      toast({
        type: 'ready',
        title: `Nuevo pedido por link: ${f.customer_name}`,
        message: `${f.mode === 'delivery' ? 'Delivery' : 'Retira'} · ${money(Number(f.total))} · falta confirmarlo`,
        action: { label: 'Ver', onClick: () => navigate('/caja') },
        duration: 20000,
      })
    }
  }, [device.soundEnabled, toast, navigate])
  const isCaja = device.mode === 'caja'
  useEffect(() => { if (isCaja) void check() }, [isCaja]) // eslint-disable-line react-hooks/exhaustive-deps
  useRealtime(['web_orders'], check, 12000, isCaja)
  return null
}
