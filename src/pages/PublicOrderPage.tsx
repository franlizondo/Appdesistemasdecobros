import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Button, Segmented, Spinner } from '../components/ui'
import { Icon } from '../components/Icon'
import { supabase, errorMessage } from '../lib/supabase'
import { money, time } from '../lib/format'
import { readJSON, writeJSON } from '../lib/storage'
import { waLink } from '../lib/whatsapp'

interface PublicProduct { id: string; name: string; price: number; in_stock: boolean }
interface PublicMenu {
  bar_name: string
  online_orders_enabled: boolean
  delivery_enabled: boolean
  delivery_fee: number
  whatsapp_number: string
  transfer_info: string
  categories: { id: string; name: string; products: PublicProduct[] }[]
}
type Cart = Record<string, { quantity: number; notes: string }>
interface Customer { name: string; phone: string; address: string }

const CART_KEY = 'bar.web.cart'
const CUSTOMER_KEY = 'bar.web.customer'
const MINE_KEY = 'bar.web.mine'

function Shell({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto min-h-dvh max-w-2xl px-4 pb-36 pt-5">
      {title && (
        <header className="mb-5 flex items-center gap-3">
          <img src="/icon.svg" alt="" className="h-12 w-12 rounded-2xl" />
          <div>
            <h1 className="text-2xl font-extrabold leading-tight">{title}</h1>
            <p className="text-ink-2">Pedido online</p>
          </div>
        </header>
      )}
      {children}
    </div>
  )
}

export default function PublicOrderPage() {
  const navigate = useNavigate()
  const [menu, setMenu] = useState<PublicMenu | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cart, setCart] = useState<Cart>(() => readJSON(CART_KEY, {}))
  const [step, setStep] = useState<'menu' | 'datos'>('menu')
  const [cat, setCat] = useState<string | null>(null)
  const [customer, setCustomer] = useState<Customer>(() => readJSON(CUSTOMER_KEY, { name: '', phone: '', address: '' }))
  const [mode, setMode] = useState<'retiro' | 'delivery'>('retiro')
  const [payment, setPayment] = useState<'transferencia' | 'al_retirar'>('al_retirar')
  const [notes, setNotes] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const mine = readJSON<{ id: string; at: string }[]>(MINE_KEY, [])

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('public_menu')
    if (error) setError(errorMessage(error))
    else if (data) {
      const m = data as PublicMenu
      m.delivery_fee = Number(m.delivery_fee)
      m.categories.forEach((c) => c.products.forEach((p) => (p.price = Number(p.price))))
      setMenu(m)
      document.title = `${m.bar_name} · Pedidos`
    }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => writeJSON(CART_KEY, cart), [cart])

  const products = useMemo(() => new Map((menu?.categories ?? []).flatMap((c) => c.products).map((p) => [p.id, p])), [menu])
  const lines = Object.entries(cart)
    .map(([id, v]) => ({ p: products.get(id), ...v }))
    .filter((l): l is { p: PublicProduct; quantity: number; notes: string } => !!l.p && l.quantity > 0)
  const subtotal = lines.reduce((s, l) => s + l.p.price * l.quantity, 0)
  const fee = mode === 'delivery' ? menu?.delivery_fee ?? 0 : 0
  const units = lines.reduce((s, l) => s + l.quantity, 0)

  const setQty = (id: string, delta: number) =>
    setCart((c) => {
      const cur = c[id] ?? { quantity: 0, notes: '' }
      const q = Math.max(0, Math.min(50, cur.quantity + delta))
      const next = { ...c }
      if (q === 0) delete next[id]
      else next[id] = { ...cur, quantity: q }
      return next
    })

  const send = async () => {
    setSendError(null)
    if (customer.name.trim().length < 2) return setSendError('Escribí tu nombre.')
    if (customer.phone.replace(/\D/g, '').length < 6) return setSendError('Escribí tu teléfono (con característica).')
    if (mode === 'delivery' && !customer.address.trim()) return setSendError('Escribí la dirección de entrega.')
    setSending(true)
    const { data, error } = await supabase.rpc('submit_web_order', {
      p: {
        customer_name: customer.name, customer_phone: customer.phone, mode, address: customer.address, notes, payment,
        items: lines.map((l) => ({ product_id: l.p.id, quantity: l.quantity, notes: l.notes })),
      },
    })
    setSending(false)
    if (error) {
      setSendError(errorMessage(error))
      void load()
      return
    }
    writeJSON(CUSTOMER_KEY, customer)
    const id = (data as { id: string }).id
    writeJSON(MINE_KEY, [{ id, at: new Date().toISOString() }, ...mine].slice(0, 10))
    setCart({})
    navigate(`/pedir/${id}`)
  }

  if (error) return <Shell title="Pedidos"><p className="rounded-2xl bg-danger-soft p-4 text-danger">No se pudo cargar el menú. Revisá tu conexión y volvé a intentar.</p></Shell>
  if (!menu) return <Shell><div className="flex justify-center py-24"><Spinner /></div></Shell>
  if (!menu.online_orders_enabled) {
    return (
      <Shell title={menu.bar_name}>
        <p className="card p-5 text-lg">En este momento no estamos tomando pedidos online.</p>
        {menu.whatsapp_number && <a className="mt-4 block" href={waLink(menu.whatsapp_number, 'Hola! Quería hacer un pedido')}><Button size="xl" className="w-full">Escribinos por WhatsApp</Button></a>}
      </Shell>
    )
  }

  if (step === 'datos') {
    return (
      <Shell title={menu.bar_name}>
        <button className="mb-4 flex items-center gap-2 font-semibold text-accent" onClick={() => setStep('menu')}><Icon name="back" className="h-5 w-5" /> Volver al menú</button>
        <section className="card p-4">
          <h2 className="mb-3 text-lg font-bold">Tu pedido</h2>
          <ul className="space-y-3">
            {lines.map((l) => (
              <li key={l.p.id}>
                <div className="flex justify-between gap-3"><span className="font-semibold">{l.quantity}× {l.p.name}</span><span>{money(l.p.price * l.quantity)}</span></div>
                <input className="input mt-1 h-11 text-base" placeholder="Aclaración (ej.: sin cebolla)" value={l.notes} maxLength={120}
                  onChange={(e) => setCart((c) => ({ ...c, [l.p.id]: { ...c[l.p.id], notes: e.target.value } }))} />
              </li>
            ))}
          </ul>
        </section>

        <section className="card mt-4 flex flex-col gap-3 p-4">
          <h2 className="text-lg font-bold">¿Cómo lo querés?</h2>
          {menu.delivery_enabled ? (
            <Segmented value={mode} onChange={setMode} options={[{ value: 'retiro', label: '🛍 Retiro' }, { value: 'delivery', label: '🛵 Delivery' }]} />
          ) : <p className="text-ink-2">Solo retiro en el local.</p>}
          <input className="input" placeholder="Tu nombre" autoComplete="name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
          <input className="input" placeholder="Tu teléfono (WhatsApp)" inputMode="tel" autoComplete="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
          {mode === 'delivery' && (
            <input className="input" placeholder="Dirección (calle, número, piso, barrio)" autoComplete="street-address" value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} />
          )}
          <textarea className="input h-20 py-3" placeholder="¿Algo más? (opcional)" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </section>

        <section className="card mt-4 flex flex-col gap-3 p-4">
          <h2 className="text-lg font-bold">¿Cómo pagás?</h2>
          <Segmented
            value={payment}
            onChange={setPayment}
            options={[{ value: 'transferencia', label: 'Transferencia' }, { value: 'al_retirar', label: mode === 'delivery' ? 'Al recibir' : 'Al retirar' }]}
          />
          {payment === 'transferencia' && (
            <p className="rounded-xl bg-accent-soft p-3 text-accent">
              {menu.transfer_info ? <>Transferí a <b>{menu.transfer_info}</b> cuando confirmemos tu pedido y mandanos el comprobante por WhatsApp.</> : 'Te pasamos los datos para transferir cuando confirmemos el pedido.'}
            </p>
          )}
        </section>

        <div className="fixed inset-x-0 bottom-0 border-t border-line bg-surface/95 p-4 backdrop-blur">
          <div className="mx-auto max-w-2xl">
            {fee > 0 && <div className="flex justify-between text-ink-2"><span>Envío</span><span>{money(fee)}</span></div>}
            <div className="mb-3 flex items-baseline justify-between"><span className="text-lg text-ink-2">Total</span><span className="text-3xl font-extrabold">{money(subtotal + fee)}</span></div>
            {sendError && <p className="mb-3 rounded-xl bg-danger-soft px-4 py-2.5 font-semibold text-danger">{sendError}</p>}
            <Button size="xl" className="w-full" loading={sending} disabled={!lines.length} onClick={send}>Enviar pedido</Button>
          </div>
        </div>
      </Shell>
    )
  }

  const shownCats = cat ? menu.categories.filter((c) => c.id === cat) : menu.categories
  return (
    <Shell title={menu.bar_name}>
      {mine.length > 0 && (
        <Link to={`/pedir/${mine[0].id}`} className="mb-4 flex items-center justify-between rounded-2xl bg-info-soft px-4 py-3 font-semibold text-info">
          Ver el estado de mi último pedido ({time(mine[0].at)}) <Icon name="right" className="h-5 w-5" />
        </Link>
      )}
      <div className="scroll-x sticky top-0 z-10 -mx-4 bg-bg/95 px-4 py-2 backdrop-blur">
        <button className={`chip ${!cat ? 'chip-on' : ''}`} onClick={() => setCat(null)}>Todo</button>
        {menu.categories.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'chip-on' : ''}`} onClick={() => setCat(c.id)}>{c.name}</button>)}
      </div>
      {shownCats.map((c) => (
        <section key={c.id} className="mt-5">
          <h2 className="mb-2 text-xl font-bold">{c.name}</h2>
          <ul className="flex flex-col gap-2">
            {c.products.map((p) => {
              const q = cart[p.id]?.quantity ?? 0
              return (
                <li key={p.id} className={`card flex items-center gap-3 p-3 pl-4 ${!p.in_stock ? 'opacity-50' : q ? 'border-accent' : ''}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug">{p.name}</p>
                    <p className="font-bold text-accent">{p.in_stock ? money(p.price) : 'Agotado'}</p>
                  </div>
                  {p.in_stock && (q ? (
                    <div className="flex items-center gap-1">
                      <button aria-label="Quitar uno" className="flex h-11 w-11 items-center justify-center rounded-xl bg-surface-3" onClick={() => setQty(p.id, -1)}><Icon name="minus" className="h-5 w-5" /></button>
                      <span className="w-8 text-center text-lg font-bold">{q}</span>
                      <button aria-label="Agregar uno" className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-ink" onClick={() => setQty(p.id, 1)}><Icon name="plus" className="h-5 w-5" /></button>
                    </div>
                  ) : (
                    <button className="h-11 rounded-xl bg-accent px-4 font-bold text-accent-ink" onClick={() => setQty(p.id, 1)}>Agregar</button>
                  ))}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {units > 0 && (
        <div className="fixed inset-x-0 bottom-0 p-4">
          <button onClick={() => setStep('datos')} className="mx-auto flex w-full max-w-2xl items-center justify-between rounded-2xl bg-accent px-5 py-4 text-accent-ink shadow-2xl shadow-black/60">
            <span className="flex items-center gap-3 text-lg font-bold"><span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-black/20 px-2">{units}</span> Continuar</span>
            <span className="text-2xl font-extrabold">{money(subtotal)}</span>
          </button>
        </div>
      )}
    </Shell>
  )
}

interface Status {
  status: 'nuevo' | 'aceptado' | 'rechazado'
  reject_reason: string | null
  eta_minutes: number | null
  handled_at: string | null
  created_at: string
  total: number
  mode: 'retiro' | 'delivery'
  number: number | null
  order_status: 'abierto' | 'cerrado' | 'anulado' | null
  kitchen: 'pendiente' | 'preparando' | 'listo' | null
  bar_name: string
  whatsapp_number: string
  transfer_info: string
}

export function PublicOrderStatusPage() {
  const { id = '' } = useParams()
  const [s, setS] = useState<Status | null | undefined>(undefined)
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('web_order_status', { p_id: id })
    if (!error) setS((data as Status) ?? null)
  }, [id])
  useEffect(() => {
    void load()
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 8000)
    return () => clearInterval(t)
  }, [load])

  if (s === undefined) return <Shell><div className="flex justify-center py-24"><Spinner /></div></Shell>
  if (s === null) return <Shell title="Pedido"><p className="card p-5">No encontramos ese pedido.</p><Link to="/pedir" className="mt-4 block"><Button size="lg" className="w-full">Hacer un pedido</Button></Link></Shell>

  const done = s.order_status === 'cerrado' || s.kitchen === 'listo'
  const steps = [
    { label: 'Recibido', on: true },
    { label: 'Confirmado', on: s.status === 'aceptado' },
    { label: 'En preparación', on: s.kitchen === 'preparando' || done },
    { label: s.mode === 'delivery' ? 'En camino' : 'Listo para retirar', on: done },
  ]
  const headline =
    s.status === 'rechazado' ? 'No pudimos tomar tu pedido'
      : s.status === 'nuevo' ? 'Esperando que el local lo confirme…'
      : s.order_status === 'anulado' ? 'Tu pedido fue cancelado'
      : done ? (s.mode === 'delivery' ? '¡Tu pedido está en camino! 🛵' : '¡Tu pedido está listo! Podés pasar a retirarlo 🙌')
      : s.kitchen === 'preparando' ? 'Estamos preparando tu pedido 👨‍🍳'
      : '¡Pedido confirmado!'

  return (
    <Shell title={s.bar_name}>
      <section className="card p-5">
        {s.number && <p className="text-ink-2">Pedido #{s.number}</p>}
        <h2 className="text-2xl font-extrabold">{headline}</h2>
        {s.status === 'rechazado' && s.reject_reason && <p className="mt-2 text-danger">Motivo: {s.reject_reason}</p>}
        {s.status === 'aceptado' && s.eta_minutes && !done && s.handled_at && (
          <p className="mt-2 text-lg">Tiempo estimado: <b>{s.eta_minutes} min</b> (aprox. {time(new Date(new Date(s.handled_at).getTime() + s.eta_minutes * 60000))})</p>
        )}
        <p className="mt-2 text-ink-2">Total: <b className="text-ink">{money(Number(s.total))}</b></p>
        {s.status !== 'rechazado' && s.order_status !== 'anulado' && (
          <ol className="mt-5 flex flex-col gap-3">
            {steps.map((st, i) => (
              <li key={st.label} className={`flex items-center gap-3 ${st.on ? '' : 'opacity-40'}`}>
                <span className={`flex h-8 w-8 items-center justify-center rounded-full font-bold ${st.on ? 'bg-success text-[#03210f]' : 'bg-surface-3'}`}>{st.on ? '✓' : i + 1}</span>
                <span className="text-lg font-semibold">{st.label}</span>
              </li>
            ))}
          </ol>
        )}
        {s.status === 'nuevo' && <p className="mt-4 flex items-center gap-2 text-sm text-ink-3"><Spinner className="h-4 w-4" /> Esta pantalla se actualiza sola.</p>}
      </section>
      {s.transfer_info && s.status === 'aceptado' && (
        <p className="mt-4 rounded-2xl bg-accent-soft p-4 text-accent">Si pagás por transferencia: <b>{s.transfer_info}</b></p>
      )}
      {s.whatsapp_number && (
        <a className="mt-4 block" href={waLink(s.whatsapp_number, `Hola! Les escribo por mi pedido${s.number ? ` #${s.number}` : ''}.`)}>
          <Button size="lg" variant="secondary" className="w-full" icon="note">Escribir al local por WhatsApp</Button>
        </a>
      )}
      <Link to="/pedir" className="mt-3 block"><Button size="lg" variant="ghost" className="w-full">Hacer otro pedido</Button></Link>
    </Shell>
  )
}
