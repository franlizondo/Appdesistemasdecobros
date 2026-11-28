import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { Button, ConfirmDialog, Empty, Field, IconButton, Loading, Modal, PageHeader, Segmented } from '../components/ui'
import { supabase, errorMessage } from '../lib/supabase'
import { dateTime, money, parseAmount } from '../lib/format'
import { qtyLabel } from '../lib/costing'
import { UNIT_LABELS, type RecipeItem, type Supply, type SupplyUnit } from '../lib/types'

export default function SuppliesPage() {
  const { products } = useApp()
  const toast = useToast()
  const [supplies, setSupplies] = useState<Supply[]>([])
  const [recipes, setRecipes] = useState<RecipeItem[]>([])
  const [loading, setLoading] = useState(true)
  const [edit, setEdit] = useState<Supply | 'new' | null>(null)
  const [del, setDel] = useState<Supply | null>(null)
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    const [s, r] = await Promise.all([supabase.from('supplies').select('*').order('name'), supabase.from('recipe_items').select('*')])
    if (s.data) setSupplies((s.data as Supply[]).map((x) => ({ ...x, price: Number(x.price) })))
    if (r.data) setRecipes((r.data as RecipeItem[]).map((x) => ({ ...x, quantity: Number(x.quantity) })))
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const usage = useMemo(() => {
    const m = new Map<string, RecipeItem[]>()
    for (const r of recipes) m.set(r.supply_id, [...(m.get(r.supply_id) ?? []), r])
    return m
  }, [recipes])
  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? '—'
  const shown = supplies.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()))

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Insumos"
        subtitle="Lo que comprás para preparar los productos. Si actualizás un precio, se recalcula el costo de todo lo que lo usa."
        actions={<Button size="lg" icon="plus" onClick={() => setEdit('new')}>Nuevo insumo</Button>}
      />
      {loading ? <Loading /> : supplies.length === 0 ? (
        <Empty icon="insumos" title="Todavía no cargaste insumos">
          Por ejemplo: “Carne picada” por kg, “Pan de hamburguesa” por unidad, “Aceite” por litro. Después armás la receta de cada producto en el Menú.
        </Empty>
      ) : (
        <>
          <input className="input mb-4 h-12" placeholder="Buscar insumo" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="flex flex-col gap-2">
            {shown.map((s) => {
              const uses = usage.get(s.id) ?? []
              return (
                <li key={s.id} className="card flex flex-wrap items-center gap-3 p-4">
                  <button className="min-w-48 flex-1 text-left" onClick={() => setEdit(s)}>
                    <p className="text-lg font-semibold">{s.name}</p>
                    <p className="text-sm text-ink-2">
                      {uses.length ? `Se usa en: ${uses.map((u) => `${productName(u.product_id)} (${qtyLabel(u.quantity, s.unit)})`).join(', ')}` : 'No se usa en ninguna receta'}
                    </p>
                    <p className="text-xs text-ink-3">Actualizado {dateTime(s.updated_at)}</p>
                  </button>
                  <p className="text-xl font-bold">{money(s.price)} <span className="text-base font-normal text-ink-2">/ {UNIT_LABELS[s.unit]}</span></p>
                  <IconButton icon="edit" label="Editar" onClick={() => setEdit(s)} />
                  <IconButton icon="trash" label="Borrar" variant="ghost" onClick={() => setDel(s)} />
                </li>
              )
            })}
          </ul>
        </>
      )}
      <SupplyModal
        value={edit}
        usedIn={edit && edit !== 'new' ? (usage.get(edit.id) ?? []).length : 0}
        onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); void load() }}
      />
      <ConfirmDialog
        open={!!del}
        title={`Borrar “${del?.name}”`}
        danger
        confirmLabel="Borrar"
        onCancel={() => setDel(null)}
        onConfirm={async () => {
          const { error } = await supabase.from('supplies').delete().eq('id', del!.id)
          if (error) toast({ type: 'error', title: 'No se pudo borrar', message: error.code === '23503' ? 'Ese insumo se usa en alguna receta. Sacalo de las recetas primero.' : errorMessage(error) })
          else toast({ type: 'success', title: 'Insumo borrado' })
          setDel(null)
          void load()
        }}
      >
        Solo se puede borrar si no está en ninguna receta.
      </ConfirmDialog>
    </div>
  )
}

function SupplyModal({ value, usedIn, onClose, onSaved }: { value: Supply | 'new' | null; usedIn: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [unit, setUnit] = useState<SupplyUnit>('kg')
  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (value && value !== 'new') { setName(value.name); setUnit(value.unit); setPrice(String(value.price)) }
    else { setName(''); setUnit('kg'); setPrice('') }
  }, [value])

  const save = async () => {
    const p = parseAmount(price)
    if (!name.trim() || p == null || p < 0) return toast({ type: 'warning', title: 'Completá nombre y precio' })
    setBusy(true)
    const row = { name: name.trim(), unit, price: p }
    const { error } = value === 'new' ? await supabase.from('supplies').insert(row) : await supabase.from('supplies').update(row).eq('id', (value as Supply).id)
    setBusy(false)
    if (error) return toast({ type: 'error', title: 'No se pudo guardar', message: errorMessage(error) })
    const changed = value !== 'new' && value && value.price !== p && usedIn > 0
    toast({ type: 'success', title: 'Insumo guardado', message: changed ? `Se recalculó el costo de ${usedIn} producto${usedIn === 1 ? '' : 's'}.` : undefined })
    onSaved()
  }

  return (
    <Modal open={!!value} onClose={onClose} title={value === 'new' ? 'Nuevo insumo' : 'Editar insumo'} footer={<Button size="lg" loading={busy} onClick={save}>Guardar</Button>}>
      <div className="flex flex-col gap-4">
        <Field label="Nombre"><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Carne picada" /></Field>
        <div>
          <span className="label">Se compra por</span>
          <Segmented value={unit} onChange={setUnit} options={[{ value: 'kg', label: 'Kilo' }, { value: 'litro', label: 'Litro' }, { value: 'unidad', label: 'Unidad' }]} />
        </div>
        <Field label={`Precio de compra por ${UNIT_LABELS[unit]}`} hint={unit === 'unidad' ? 'Si comprás una caja de 12 a $ 6.000, la unidad cuesta $ 500.' : undefined}>
          <input className="input text-2xl font-bold" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$ 0" />
        </Field>
        {usedIn > 0 && <p className="text-sm text-info">Se usa en {usedIn} receta{usedIn === 1 ? '' : 's'}: al guardar, sus costos se recalculan solos.</p>}
      </div>
    </Modal>
  )
}
