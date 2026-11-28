import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { usePrinter } from '../hooks/usePrinter'
import { Badge, Button, Empty, IconButton, Modal, Segmented, Toggle } from '../components/ui'
import { Icon } from '../components/Icon'
import { cartTotal, cartUnits, clearDraft, loadDraft, saveDraft, type CartDraft, type CartLine } from '../lib/cart'
import { money } from '../lib/format'
import { sendEntry } from '../lib/outbox'
import { supabase, errorMessage, uuid } from '../lib/supabase'
import { readJSON, writeJSON } from '../lib/storage'
import { labelOf, normalizeOrder } from '../lib/orders'
import type { Order, OrderType, Product } from '../lib/types'

const NOTE_SUGGESTIONS = ['Sin cebolla', 'Sin sal', 'Bien cocida', 'Jugosa', 'A punto', 'Sin hielo', 'Sin tomate', 'Sin lechuga', 'Para compartir', 'Apurado']

type OpenLite = Pick<Order, 'id' | 'number' | 'type' | 'table_number' | 'customer_name' | 'status'>

export default function OrderEditorPage() {
  const { id: addToId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const printer = usePrinter()
  const { categories, products, settings, online } = useApp()
  const draftKey = addToId ? `add-${addToId}` : 'new'

  const [draft, setDraft] = useState<CartDraft>(() => loadDraft(draftKey))
  const [catId, setCatId] = useState<string | 'all'>('all')
  const [search, setSearch] = useState('')
  const [cartOpen, setCartOpen] = useState(false)
  const [tablePicker, setTablePicker] = useState(false)
  const [noteLine, setNoteLine] = useState<CartLine | null>(null)
  const [stockOpen, setStockOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [openOrders, setOpenOrders] = useState<OpenLite[]>(() => readJSON('bar.openOrders', []))
  const [target, setTarget] = useState<OpenLite | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => saveDraft(draftKey, draft), [draftKey, draft])

  // Pedidos abiertos (para saber qué mesas están ocupadas)
  useEffect(() => {
    let alive = true
    supabase
      .from('orders')
      .select('id,number,type,table_number,customer_name,status')
      .eq('status', 'abierto')
      .then(({ data }) => {
        if (alive && data) {
          setOpenOrders(data as OpenLite[])
          writeJSON('bar.openOrders', data)
        }
      })
    return () => { alive = false }
  }, [])

  // Si se agrega a un pedido existente, buscar sus datos
  useEffect(() => {
    if (!addToId) return
    const cached = openOrders.find((o) => o.id === addToId)
    if (cached) setTarget(cached)
    supabase.from('orders').select('*').eq('id', addToId).maybeSingle().then(({ data }) => {
      if (data) setTarget(normalizeOrder(data as Order))
    })
  }, [addToId]) // eslint-disable-line react-hooks/exhaustive-deps

  const sortedCats = useMemo(() => [...categories].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)), [categories])
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    const catOrder = new Map(sortedCats.map((c, i) => [c.id, i]))
    return products
      .filter((p) => p.active && catById.has(p.category_id))
      .filter((p) => (q ? p.name.toLowerCase().includes(q) : catId === 'all' || p.category_id === catId))
      .sort((a, b) => (catOrder.get(a.category_id)! - catOrder.get(b.category_id)!) || a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  }, [products, catId, search, sortedCats, catById])

  const qtyByProduct = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of draft.lines) m.set(l.product_id, (m.get(l.product_id) ?? 0) + l.quantity)
    return m
  }, [draft.lines])

  const occupied = useMemo(() => {
    const m = new Map<number, OpenLite>()
    for (const o of openOrders) if (o.type === 'mesa' && o.table_number) m.set(o.table_number, o)
    return m
  }, [openOrders])

  const existingForTable = !addToId && draft.type === 'mesa' && draft.table_number ? occupied.get(draft.table_number) : undefined

  const update = useCallback((fn: (d: CartDraft) => CartDraft) => setDraft((d) => fn(d)), [])

  const addProduct = (p: Product) => {
    if (!p.in_stock) return
    const cat = catById.get(p.category_id)
    update((d) => {
      const idx = d.lines.findIndex((l) => l.product_id === p.id && !l.notes)
      if (idx >= 0) {
        const lines = [...d.lines]
        lines[idx] = { ...lines[idx], quantity: lines[idx].quantity + 1 }
        return { ...d, lines }
      }
      return { ...d, lines: [...d.lines, { key: uuid(), product_id: p.id, name: p.name, price: p.price, to_kitchen: cat?.to_kitchen ?? true, quantity: 1, notes: '' }] }
    })
    setFlash(p.id)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 350)
  }

  const changeQty = (key: string, delta: number) =>
    update((d) => ({
      ...d,
      lines: d.lines.flatMap((l) => (l.key !== key ? [l] : l.quantity + delta <= 0 ? [] : [{ ...l, quantity: l.quantity + delta }])),
    }))

  const setNote = (key: string, notes: string) =>
    update((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, notes } : l)) }))

  /** Separa una unidad en su propia línea para ponerle una nota solo a ella. */
  const splitOne = (key: string) => {
    const i = draft.lines.findIndex((l) => l.key === key)
    if (i < 0 || draft.lines[i].quantity < 2) return
    const lines = [...draft.lines]
    lines[i] = { ...lines[i], quantity: lines[i].quantity - 1 }
    const copy = { ...lines[i], key: uuid(), quantity: 1, notes: '' }
    lines.splice(i + 1, 0, copy)
    setDraft({ ...draft, lines })
    setNoteLine(copy)
  }

  const total = cartTotal(draft.lines)
  const units = cartUnits(draft.lines)

  const validation = (): string | null => {
    if (!draft.lines.length) return 'Agregá al menos un producto.'
    if (addToId) return null
    if (draft.type === 'mesa' && !draft.table_number) return 'Elegí el número de mesa.'
    if (draft.type === 'llevar' && !draft.customer_name.trim()) return 'Escribí el nombre del cliente.'
    return null
  }

  const submit = async () => {
    const err = validation()
    if (err) {
      toast({ type: 'warning', title: err })
      if (err.includes('mesa')) setTablePicker(true)
      return
    }
    // Revisar stock con el menú actualizado
    const noStock = draft.lines.find((l) => products.find((p) => p.id === l.product_id)?.in_stock === false)
    if (noStock) {
      toast({ type: 'error', title: `Sin stock: ${noStock.name}`, message: 'Sacalo del pedido para poder enviarlo.' })
      return
    }
    setSending(true)
    const type: OrderType = addToId ? (target?.type ?? 'mesa') : draft.type
    const payload = {
      client_id: uuid(),
      order_id: addToId ?? null,
      order_client_id: addToId ? null : uuid(),
      type,
      table_number: addToId ? target?.table_number ?? null : draft.type === 'mesa' ? draft.table_number : null,
      customer_name: addToId ? target?.customer_name ?? null : draft.type === 'mesa' ? null : draft.customer_name.trim() || null,
      items: draft.lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity, notes: l.notes.trim() || undefined, name: l.name, price: l.price, to_kitchen: l.to_kitchen })),
    }
    const label = addToId && target ? labelOf(target) : labelOf({ type, table_number: payload.table_number, customer_name: payload.customer_name })
    const outcome = await sendEntry({ payload, label, createdAt: new Date().toISOString(), attempts: 0 })
    setSending(false)

    if (outcome.status === 'rejected') {
      toast({ type: 'error', title: 'No se pudo enviar el pedido', message: outcome.error })
      return
    }
    clearDraft(draftKey)
    setDraft(loadDraft(draftKey))
    if (outcome.status === 'queued') {
      toast({
        type: 'warning',
        title: 'Sin internet: pedido guardado',
        message: `${label}. Se va a enviar solo a cocina apenas vuelva la conexión. No lo cargues de nuevo.`,
        duration: 10000,
      })
      navigate('/caja')
      return
    }
    const r = outcome.result
    const goesToKitchen = settings.kitchen_enabled && draft.lines.some((l) => l.to_kitchen)
    toast({
      type: 'success',
      title: r.seq > 1 ? `Agregado al pedido #${r.number}` : `Pedido #${r.number} creado`,
      message: `${label}${goesToKitchen ? ' · enviado a cocina' : ''}`,
    })
    if (printer.enabled && printer.autoPrint) {
      void printer.printComanda({
        number: r.number, seq: r.seq, type, tableNumber: payload.table_number, customerName: payload.customer_name,
        createdAt: new Date(), items: payload.items.map((i) => ({ name: i.name, quantity: i.quantity, notes: i.notes ?? null, toKitchen: i.to_kitchen })),
      })
    }
    navigate(addToId ? `/caja/pedido/${addToId}` : '/caja')
  }

  const discard = () => {
    clearDraft(draftKey)
    setDraft(loadDraft(draftKey))
    setCartOpen(false)
  }

  // --------- Partes de la pantalla ---------
  const header = addToId ? (
    <div className="flex items-center gap-3">
      <IconButton icon="back" label="Volver" onClick={() => navigate(`/caja/pedido/${addToId}`)} />
      <div>
        <p className="text-sm text-ink-3">Agregar productos a</p>
        <p className="text-xl font-bold">{target ? `${labelOf(target)} · Pedido #${target.number}` : 'Pedido…'}</p>
      </div>
    </div>
  ) : (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <Segmented<OrderType>
        className="lg:w-[460px] lg:shrink-0"
        value={draft.type}
        onChange={(t) => update((d) => ({ ...d, type: t }))}
        options={[
          { value: 'mesa', label: <><Icon name="table" className="hidden h-5 w-5 sm:block" /> Mesa</> },
          { value: 'barra', label: <><Icon name="beer" className="hidden h-5 w-5 sm:block" /> Barra</> },
          { value: 'llevar', label: <><Icon name="bag" className="hidden h-5 w-5 sm:block" /> Para llevar</> },
        ]}
      />
      {draft.type === 'mesa' ? (
        <button
          onClick={() => setTablePicker(true)}
          className={`flex min-h-12 flex-1 items-center justify-between gap-3 rounded-2xl border px-4 text-lg font-bold ${draft.table_number ? 'border-accent bg-accent-soft text-accent' : 'border-dashed border-line text-ink-2'}`}
        >
          {draft.table_number ? `Mesa ${draft.table_number}` : 'Elegir mesa'}
          <Icon name="right" className="h-5 w-5" />
        </button>
      ) : (
        <input
          className="input h-12 flex-1"
          placeholder={draft.type === 'llevar' ? 'Nombre del cliente (obligatorio)' : 'Nombre o referencia (opcional)'}
          value={draft.customer_name}
          onChange={(e) => update((d) => ({ ...d, customer_name: e.target.value }))}
        />
      )}
    </div>
  )

  const cartPanel = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <p className="text-lg font-bold">Pedido {units > 0 && <span className="text-ink-3">· {units} u.</span>}</p>
        {draft.lines.length > 0 && (
          <button className="rounded-lg px-3 py-2 text-sm font-semibold text-danger active:bg-danger-soft" onClick={discard}>Vaciar</button>
        )}
      </div>
      {existingForTable && (
        <div className="m-3 rounded-xl bg-info-soft px-3 py-2.5 text-sm text-info">
          La mesa {draft.table_number} ya tiene el pedido #{existingForTable.number} abierto. Lo que cargues se suma a esa cuenta y va a cocina como un pedido aparte.
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-3 py-2">
        {draft.lines.length === 0 ? (
          <p className="px-2 py-10 text-center text-ink-3">Tocá los productos para agregarlos.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {draft.lines.map((l) => (
              <li key={l.key} className="rounded-2xl bg-surface-2 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold leading-snug">{l.name}</p>
                    <p className="text-sm text-ink-3">{money(l.price)} c/u</p>
                  </div>
                  <p className="shrink-0 font-bold">{money(l.price * l.quantity)}</p>
                </div>
                {l.notes && <p className="mt-2 rounded-lg bg-warn-soft px-2.5 py-1.5 text-sm font-semibold text-warn">📝 {l.notes}</p>}
                <div className="mt-2.5 flex items-center gap-2">
                  <IconButton icon="minus" label="Quitar uno" onClick={() => changeQty(l.key, -1)} />
                  <span className="w-10 text-center text-xl font-bold">{l.quantity}</span>
                  <IconButton icon="plus" label="Agregar uno" onClick={() => changeQty(l.key, 1)} />
                  <button onClick={() => setNoteLine(l)} className="ml-auto flex h-12 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-ink-2 active:bg-surface-3">
                    <Icon name="note" className="h-4 w-4" /> {l.notes ? 'Editar nota' : 'Nota'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="safe-bottom border-t border-line p-4">
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-lg text-ink-2">Total</span>
          <span className="text-3xl font-extrabold tracking-tight">{money(total)}</span>
        </div>
        <Button size="xl" className="w-full" icon={online ? 'check' : 'wifiOff'} loading={sending} disabled={!draft.lines.length} onClick={submit}>
          {addToId ? 'Agregar y enviar' : 'Enviar pedido'}
        </Button>
        {!online && <p className="mt-2 text-center text-sm text-warn">Sin internet: se guarda y se envía cuando vuelva.</p>}
      </div>
    </div>
  )

  return (
    <div className="-mx-4 -mt-4 md:-mx-6 md:-mt-6 lg:grid lg:h-[calc(100dvh-57px)] lg:grid-cols-[1fr_400px]">
      <section className="flex min-w-0 flex-col gap-3 [&>*]:shrink-0 px-4 pt-4 md:px-6 md:pt-6 lg:overflow-y-auto lg:pb-6">
        {header}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-3" />
            <input className="input h-12 pl-12" placeholder="Buscar producto" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button variant="secondary" icon="ban" onClick={() => setStockOpen(true)}>
            <span className="hidden sm:inline">Stock</span>
          </Button>
        </div>
        {!search && (
          <div className="scroll-x -mx-4 px-4 md:-mx-6 md:px-6">
            <button className={`chip ${catId === 'all' ? 'chip-on' : ''}`} onClick={() => setCatId('all')}>Todo</button>
            {sortedCats.map((c) => (
              <button key={c.id} className={`chip ${catId === c.id ? 'chip-on' : ''}`} onClick={() => setCatId(c.id)}>{c.name}</button>
            ))}
          </div>
        )}
        {products.length === 0 ? (
          <Empty icon="menu" title="Todavía no hay productos">El dueño tiene que cargar el menú en la sección Menú.</Empty>
        ) : visibleProducts.length === 0 ? (
          <Empty icon="search" title="No hay productos que coincidan" />
        ) : (
          <div className="grid grid-cols-2 gap-2.5 pb-32 sm:grid-cols-3 xl:grid-cols-4 lg:pb-0">
            {visibleProducts.map((p) => {
              const q = qtyByProduct.get(p.id)
              const cat = catById.get(p.category_id)
              return (
                <button
                  key={p.id}
                  disabled={!p.in_stock}
                  onClick={() => addProduct(p)}
                  className={`relative flex min-h-28 flex-col justify-between rounded-2xl border p-3.5 text-left transition active:scale-[0.97] ${
                    !p.in_stock ? 'border-line bg-surface opacity-45' : q ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2 active:bg-surface-3'
                  } ${flash === p.id ? 'ring-2 ring-accent' : ''}`}
                >
                  <span className="pr-8 text-base font-semibold leading-snug">{p.name}</span>
                  <span className="mt-2 flex items-end justify-between gap-2">
                    <span className="text-lg font-bold text-accent">{money(p.price)}</span>
                    {!p.in_stock ? <Badge tone="danger">Sin stock</Badge> : search && cat ? <span className="truncate text-xs text-ink-3">{cat.name}</span> : null}
                  </span>
                  {q ? (
                    <span className="absolute right-2.5 top-2.5 flex h-8 min-w-8 items-center justify-center rounded-full bg-accent px-2 text-base font-extrabold text-accent-ink">{q}</span>
                  ) : null}
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Carrito: columna fija en tablet horizontal */}
      <aside className="hidden border-l border-line bg-surface lg:block lg:h-full lg:overflow-hidden">{cartPanel}</aside>

      {/* Carrito: barra inferior en celular / tablet vertical */}
      <div className="fixed inset-x-0 bottom-[68px] z-30 px-3 md:bottom-4 md:left-24 lg:hidden">
        <button
          onClick={() => setCartOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl bg-accent px-5 py-4 text-accent-ink shadow-2xl shadow-black/50 active:brightness-110"
        >
          <span className="flex items-center gap-3 text-lg font-bold">
            <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-black/20 px-2">{units}</span>
            Ver pedido
          </span>
          <span className="text-2xl font-extrabold">{money(total)}</span>
        </button>
      </div>
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/65 lg:hidden" onClick={() => setCartOpen(false)}>
          <div className="flex h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-line bg-surface md:mx-auto md:max-w-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-line" />
            {cartPanel}
          </div>
        </div>
      )}

      <TablePicker
        open={tablePicker}
        count={settings.table_count}
        occupied={occupied}
        selected={draft.table_number}
        onClose={() => setTablePicker(false)}
        onPick={(n) => {
          update((d) => ({ ...d, table_number: n }))
          setTablePicker(false)
        }}
      />
      <NoteDialog
        line={noteLine}
        onClose={() => setNoteLine(null)}
        onSave={(notes) => {
          if (noteLine) setNote(noteLine.key, notes)
          setNoteLine(null)
        }}
        onSplit={noteLine && noteLine.quantity > 1 && !noteLine.notes ? () => splitOne(noteLine.key) : undefined}
      />
      <StockDialog open={stockOpen} onClose={() => setStockOpen(false)} />
    </div>
  )
}

function TablePicker({
  open, count, occupied, selected, onClose, onPick,
}: { open: boolean; count: number; occupied: Map<number, OpenLite>; selected: number | null; onClose: () => void; onPick: (n: number) => void }) {
  const [other, setOther] = useState('')
  return (
    <Modal open={open} onClose={onClose} title="Elegí la mesa" wide>
      <div className="mb-3 flex flex-wrap gap-4 text-sm text-ink-2">
        <span className="flex items-center gap-2"><span className="h-4 w-4 rounded bg-surface-3" /> Libre</span>
        <span className="flex items-center gap-2"><span className="h-4 w-4 rounded bg-info" /> Con pedido abierto (se agrega)</span>
      </div>
      <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6">
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => {
          const o = occupied.get(n)
          return (
            <button
              key={n}
              onClick={() => onPick(n)}
              className={`flex aspect-square flex-col items-center justify-center rounded-2xl text-2xl font-extrabold transition active:scale-95 ${
                selected === n ? 'bg-accent text-accent-ink' : o ? 'bg-info text-white' : 'bg-surface-3 text-ink'
              }`}
            >
              {n}
              {o && <span className="text-xs font-semibold opacity-90">#{o.number}</span>}
            </button>
          )
        })}
      </div>
      <div className="mt-5 flex gap-2">
        <input className="input h-12" inputMode="numeric" placeholder="Otro número" value={other} onChange={(e) => setOther(e.target.value.replace(/\D/g, ''))} />
        <Button disabled={!other || Number(other) <= 0} onClick={() => { onPick(Number(other)); setOther('') }}>Usar</Button>
      </div>
    </Modal>
  )
}

function NoteDialog({ line, onClose, onSave, onSplit }: { line: CartLine | null; onClose: () => void; onSave: (n: string) => void; onSplit?: () => void }) {
  const [text, setText] = useState('')
  useEffect(() => setText(line?.notes ?? ''), [line])
  return (
    <Modal
      open={!!line}
      onClose={onClose}
      title={line ? `Nota: ${line.name}` : ''}
      footer={
        <>
          {line?.notes && <Button variant="ghost" onClick={() => onSave('')}>Quitar nota</Button>}
          <Button size="lg" onClick={() => onSave(text.trim())}>Guardar nota</Button>
        </>
      }
    >
      {onSplit && (
        <div className="mb-4 rounded-xl bg-info-soft p-3 text-sm text-info">
          Hay {line!.quantity} unidades. La nota se aplica a todas.{' '}
          <button className="font-bold underline" onClick={onSplit}>Poner la nota solo a una</button>
        </div>
      )}
      <textarea autoFocus className="input h-28 py-3 text-xl" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ej.: sin cebolla, bien cocida" />
      <div className="mt-3 flex flex-wrap gap-2">
        {NOTE_SUGGESTIONS.map((s) => (
          <button key={s} className="chip min-h-11 px-4 text-sm" onClick={() => setText((t) => (t ? `${t}, ${s.toLowerCase()}` : s))}>{s}</button>
        ))}
      </div>
    </Modal>
  )
}

export function StockDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { products, categories, reloadMenu } = useApp()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const list = products
    .filter((p) => p.active && p.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(a.in_stock) - Number(b.in_stock) || a.name.localeCompare(b.name))
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? ''
  return (
    <Modal open={open} onClose={onClose} title="Disponibilidad de productos">
      <p className="mb-3 text-sm text-ink-2">Marcá lo que se terminó para que nadie lo pueda pedir. El cambio se ve al instante en todos los dispositivos.</p>
      <input className="input mb-3 h-12" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex flex-col gap-2">
        {list.map((p) => (
          <Toggle
            key={p.id}
            label={p.name}
            description={`${catName(p.category_id)} · ${p.in_stock ? 'Disponible' : 'SIN STOCK'}`}
            checked={p.in_stock}
            disabled={busy === p.id}
            onChange={async (v) => {
              setBusy(p.id)
              const { error } = await supabase.rpc('set_product_stock', { p_product_id: p.id, p_in_stock: v })
              setBusy(null)
              if (error) toast({ type: 'error', title: 'No se pudo cambiar', message: errorMessage(error) })
              else void reloadMenu()
            }}
          />
        ))}
      </div>
    </Modal>
  )
}
