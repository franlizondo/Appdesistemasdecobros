import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { Badge, Button, ConfirmDialog, Empty, Field, IconButton, Modal, PageHeader, Segmented, Toggle } from '../components/ui'
import { Icon } from '../components/Icon'
import { supabase, errorMessage } from '../lib/supabase'
import { money, parseAmount, pct } from '../lib/format'
import { displayQty, marginOf, qtyLabel, SAMPLE_MENU, SUB_UNITS, toBaseQty } from '../lib/costing'
import { KIND_LABELS, type Category, type CategoryKind, type Product, type ProductCost, type RecipeItem, type Supply } from '../lib/types'

export default function MenuPage() {
  const { categories, products, reloadMenu, settings } = useApp()
  const toast = useToast()
  const [selected, setSelected] = useState<string | null>(null)
  const [costs, setCosts] = useState<Map<string, ProductCost>>(new Map())
  const [supplies, setSupplies] = useState<Supply[]>([])
  const [recipes, setRecipes] = useState<RecipeItem[]>([])
  const [editCat, setEditCat] = useState<Category | 'new' | null>(null)
  const [editProd, setEditProd] = useState<Product | 'new' | null>(null)
  const [delCat, setDelCat] = useState<Category | null>(null)
  const [seeding, setSeeding] = useState(false)

  const sortedCats = useMemo(() => [...categories].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)), [categories])
  const current = sortedCats.find((c) => c.id === selected) ?? sortedCats[0]

  const loadCosts = useCallback(async () => {
    const [c, s, r] = await Promise.all([
      supabase.from('product_costs').select('*'),
      supabase.from('supplies').select('*').order('name'),
      supabase.from('recipe_items').select('*'),
    ])
    if (c.data) setCosts(new Map((c.data as ProductCost[]).map((x) => [x.product_id, { ...x, cost: Number(x.cost), manual_cost: Number(x.manual_cost) }])))
    if (s.data) setSupplies((s.data as Supply[]).map((x) => ({ ...x, price: Number(x.price) })))
    if (r.data) setRecipes((r.data as RecipeItem[]).map((x) => ({ ...x, quantity: Number(x.quantity) })))
  }, [])
  useEffect(() => { void loadCosts() }, [loadCosts])

  const list = products.filter((p) => p.category_id === current?.id).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))

  const move = async (cat: Category, dir: -1 | 1) => {
    const idx = sortedCats.findIndex((c) => c.id === cat.id)
    const other = sortedCats[idx + dir]
    if (!other) return
    const reordered = [...sortedCats]
    reordered[idx] = other
    reordered[idx + dir] = cat
    const results = await Promise.all(reordered.map((c, i) => (c.sort_order === i + 1 ? null : supabase.from('categories').update({ sort_order: i + 1 }).eq('id', c.id))))
    const err = results.find((r) => r?.error)?.error
    if (err) toast({ type: 'error', title: 'No se pudo reordenar', message: errorMessage(err) })
    void reloadMenu()
  }

  const toggleStock = async (p: Product, v: boolean) => {
    const { error } = await supabase.rpc('set_product_stock', { p_product_id: p.id, p_in_stock: v })
    if (error) toast({ type: 'error', title: 'No se pudo cambiar', message: errorMessage(error) })
    void reloadMenu()
  }

  const seed = async () => {
    setSeeding(true)
    try {
      for (const [i, c] of SAMPLE_MENU.entries()) {
        const { data, error } = await supabase.from('categories').insert({ name: c.name, kind: c.kind, to_kitchen: c.to_kitchen, sort_order: i + 1 }).select().single()
        if (error) throw error
        const { error: e2 } = await supabase.from('products').insert(c.products.map(([name, price], j) => ({ category_id: data.id, name, price, sort_order: j + 1 })))
        if (e2) throw e2
      }
      toast({ type: 'success', title: 'Menú de ejemplo cargado', message: 'Cambiá nombres y precios por los tuyos.' })
    } catch (e) {
      toast({ type: 'error', title: 'No se pudo cargar', message: errorMessage(e) })
    }
    setSeeding(false)
    void reloadMenu()
    void loadCosts()
  }

  if (!categories.length) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Menú" />
        <Empty icon="menu" title="Tu menú está vacío">
          <p>Empezá creando una categoría (por ejemplo “Hamburguesas”) y después sus productos.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Button size="lg" icon="plus" onClick={() => setEditCat('new')}>Crear categoría</Button>
            <Button size="lg" variant="secondary" loading={seeding} onClick={seed}>Cargar menú de ejemplo</Button>
          </div>
        </Empty>
        <CategoryModal value={editCat} count={0} onClose={() => setEditCat(null)} onSaved={() => { setEditCat(null); void reloadMenu() }} />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Menú"
        subtitle="Categorías, productos, precios, costos y margen de ganancia"
        actions={<Link to="/insumos"><Button variant="secondary" icon="insumos">Insumos y recetas</Button></Link>}
      />
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <section className="card h-fit p-3">
          <div className="mb-2 flex items-center justify-between px-2 pt-1">
            <h2 className="font-bold">Categorías</h2>
            <Button icon="plus" onClick={() => setEditCat('new')}>Nueva</Button>
          </div>
          <ul className="flex flex-col gap-1">
            {sortedCats.map((c, i) => (
              <li key={c.id} className={`flex items-center gap-1 rounded-xl ${current?.id === c.id ? 'bg-accent-soft ring-1 ring-accent' : ''}`}>
                <button className="min-w-0 flex-1 px-3 py-3 text-left" onClick={() => setSelected(c.id)}>
                  <p className="truncate font-semibold">{c.name}</p>
                  <p className="text-xs text-ink-3">
                    {KIND_LABELS[c.kind]} · {c.to_kitchen ? 'va a cocina' : 'no va a cocina'} · {products.filter((p) => p.category_id === c.id).length} prod.
                  </p>
                </button>
                <div className="flex flex-col">
                  <button aria-label="Subir" disabled={i === 0} className="px-2 py-1 text-ink-2 disabled:opacity-20" onClick={() => move(c, -1)}><Icon name="up" className="h-5 w-5" /></button>
                  <button aria-label="Bajar" disabled={i === sortedCats.length - 1} className="px-2 py-1 text-ink-2 disabled:opacity-20" onClick={() => move(c, 1)}><Icon name="down" className="h-5 w-5" /></button>
                </div>
                <IconButton icon="edit" label="Editar categoría" variant="ghost" onClick={() => setEditCat(c)} />
              </li>
            ))}
          </ul>
        </section>

        <section>
          {current && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold">{current.name}</h2>
                <p className="text-ink-2">{current.to_kitchen ? 'Estos productos aparecen en la pantalla de cocina.' : 'Estos productos NO aparecen en cocina (se sirven desde la barra).'}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" className="text-danger" icon="trash" onClick={() => setDelCat(current)}>Borrar categoría</Button>
                <Button size="lg" icon="plus" onClick={() => setEditProd('new')}>Nuevo producto</Button>
              </div>
            </div>
          )}
          {list.length === 0 ? (
            <Empty icon="menu" title="Sin productos en esta categoría" />
          ) : (
            <ul className="flex flex-col gap-2">
              {list.map((p) => {
                const c = costs.get(p.id)
                const cost = c?.cost ?? 0
                const m = marginOf(p.price, cost)
                const low = cost > 0 && m.pct < settings.low_margin_pct
                return (
                  <li key={p.id} className={`card flex flex-wrap items-center gap-3 p-4 ${!p.active ? 'opacity-60' : ''}`}>
                    <button className="min-w-48 flex-1 text-left" onClick={() => setEditProd(p)}>
                      <p className="text-lg font-semibold">
                        {p.name} {!p.active && <Badge>Oculto</Badge>} {!p.in_stock && <Badge tone="danger">Sin stock</Badge>}
                      </p>
                      <p className="text-sm text-ink-2">
                        Costo {money(cost)} {c?.cost_mode === 'receta' ? '(receta)' : cost === 0 ? '(sin cargar)' : ''}
                      </p>
                    </button>
                    <div className="text-right">
                      <p className="text-xl font-bold">{money(p.price)}</p>
                      {cost > 0 ? (
                        <p className={`text-sm font-semibold ${low ? 'text-danger' : 'text-success'}`}>
                          {low && '⚠ '}Ganancia {money(m.amount)} · {pct(m.pct, 0)}
                        </p>
                      ) : (
                        <p className="text-sm text-warn">Cargá el costo</p>
                      )}
                    </div>
                    <button
                      onClick={() => toggleStock(p, !p.in_stock)}
                      className={`min-h-12 rounded-xl px-3 text-sm font-semibold ${p.in_stock ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}
                    >
                      {p.in_stock ? 'Con stock' : 'Sin stock'}
                    </button>
                    <IconButton icon="edit" label="Editar" onClick={() => setEditProd(p)} />
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-4 text-sm text-ink-3">
            El margen se calcula sobre el precio de venta: (precio − costo) ÷ precio. Se marca en rojo si es menor al {settings.low_margin_pct} % (lo cambiás en Ajustes).
          </p>
        </section>
      </div>

      <CategoryModal value={editCat} count={sortedCats.length} onClose={() => setEditCat(null)} onSaved={(id) => { setEditCat(null); if (id) setSelected(id); void reloadMenu() }} />
      {editProd && (
        <ProductModal
          product={editProd === 'new' ? null : editProd}
          defaultCategory={current?.id ?? ''}
          categories={sortedCats}
          cost={editProd === 'new' ? undefined : costs.get(editProd.id)}
          recipe={editProd === 'new' ? [] : recipes.filter((r) => r.product_id === editProd.id)}
          supplies={supplies}
          lowMargin={settings.low_margin_pct}
          count={list.length}
          onClose={() => setEditProd(null)}
          onSaved={() => { setEditProd(null); void reloadMenu(); void loadCosts() }}
        />
      )}
      <ConfirmDialog
        open={!!delCat}
        title={`Borrar “${delCat?.name}”`}
        danger
        confirmLabel="Borrar"
        onCancel={() => setDelCat(null)}
        onConfirm={async () => {
          const { error } = await supabase.from('categories').delete().eq('id', delCat!.id)
          if (error) toast({ type: 'error', title: 'No se pudo borrar', message: errorMessage(error).includes('referenced') || error.code === '23503' ? 'La categoría todavía tiene productos. Movelos o borralos primero.' : errorMessage(error) })
          else toast({ type: 'success', title: 'Categoría borrada' })
          setDelCat(null)
          setSelected(null)
          void reloadMenu()
        }}
      >
        Solo se puede borrar si no tiene productos. Las ventas pasadas no se modifican.
      </ConfirmDialog>
    </div>
  )
}

function CategoryModal({ value, count, onClose, onSaved }: { value: Category | 'new' | null; count: number; onClose: () => void; onSaved: (id?: string) => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<CategoryKind>('comida')
  const [toKitchen, setToKitchen] = useState(true)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (value && value !== 'new') {
      setName(value.name); setKind(value.kind); setToKitchen(value.to_kitchen)
    } else {
      setName(''); setKind('comida'); setToKitchen(true)
    }
  }, [value])

  const save = async () => {
    if (!name.trim()) return
    setBusy(true)
    const row = { name: name.trim(), kind, to_kitchen: toKitchen }
    const { data, error } = value === 'new'
      ? await supabase.from('categories').insert({ ...row, sort_order: count + 1 }).select().single()
      : await supabase.from('categories').update(row).eq('id', (value as Category).id).select().single()
    setBusy(false)
    if (error) return toast({ type: 'error', title: 'No se pudo guardar', message: errorMessage(error) })
    onSaved(data?.id)
  }

  return (
    <Modal
      open={!!value}
      onClose={onClose}
      title={value === 'new' ? 'Nueva categoría' : 'Editar categoría'}
      footer={<Button size="lg" disabled={!name.trim()} loading={busy} onClick={save}>Guardar</Button>}
    >
      <div className="flex flex-col gap-4">
        <Field label="Nombre">
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Hamburguesas" />
        </Field>
        <div>
          <span className="label">Tipo (para separar las ventas de comida y bebida)</span>
          <Segmented
            value={kind}
            onChange={(k) => { setKind(k); setToKitchen(k === 'comida') }}
            options={[{ value: 'comida', label: 'Comida' }, { value: 'bebida', label: 'Bebida' }, { value: 'otro', label: 'Otro' }]}
          />
        </div>
        <Toggle
          label="Mostrar en la pantalla de cocina"
          description="Desactivalo para lo que servís vos desde la barra (bebidas). Igual cuenta en ventas y reportes."
          checked={toKitchen}
          onChange={setToKitchen}
        />
      </div>
    </Modal>
  )
}

interface RecipeRow { key: string; supply_id: string; value: string; sub: string }

function ProductModal({
  product, defaultCategory, categories, cost, recipe, supplies, lowMargin, count, onClose, onSaved,
}: {
  product: Product | null; defaultCategory: string; categories: Category[]; cost?: ProductCost; recipe: RecipeItem[]; supplies: Supply[]
  lowMargin: number; count: number; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const [name, setName] = useState(product?.name ?? '')
  const [categoryId, setCategoryId] = useState(product?.category_id ?? defaultCategory)
  const [price, setPrice] = useState(product ? String(product.price) : '')
  const [active, setActive] = useState(product?.active ?? true)
  const [inStock, setInStock] = useState(product?.in_stock ?? true)
  const [mode, setMode] = useState<'manual' | 'receta'>(cost?.cost_mode ?? 'manual')
  const [manual, setManual] = useState(cost ? String(cost.manual_cost || '') : '')
  const [rows, setRows] = useState<RecipeRow[]>(() =>
    recipe.map((r) => {
      const s = supplies.find((x) => x.id === r.supply_id)
      const d = displayQty(r.quantity, s?.unit ?? 'unidad')
      return { key: r.id, supply_id: r.supply_id, value: String(d.value).replace('.', ','), sub: d.sub }
    }),
  )
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const priceNum = parseAmount(price) ?? 0
  const recipeCost = rows.reduce((sum, r) => {
    const s = supplies.find((x) => x.id === r.supply_id)
    const v = parseAmount(r.value)
    return s && v ? sum + toBaseQty(v, r.sub, s.unit) * s.price : sum
  }, 0)
  const costNum = mode === 'manual' ? parseAmount(manual) ?? 0 : Math.round(recipeCost * 100) / 100
  const m = marginOf(priceNum, costNum)

  const save = async () => {
    if (!name.trim() || !categoryId) return toast({ type: 'warning', title: 'Completá nombre y categoría' })
    if (priceNum < 0) return
    setBusy(true)
    try {
      const row = { name: name.trim(), category_id: categoryId, price: priceNum, active, in_stock: inStock, updated_at: new Date().toISOString() }
      const res = product
        ? await supabase.from('products').update(row).eq('id', product.id).select().single()
        : await supabase.from('products').insert({ ...row, sort_order: count + 1 }).select().single()
      if (res.error) throw res.error
      const id = res.data.id as string
      // Receta: se reemplaza completa
      const del = await supabase.from('recipe_items').delete().eq('product_id', id)
      if (del.error) throw del.error
      if (mode === 'receta') {
        const items = rows
          .map((r) => {
            const s = supplies.find((x) => x.id === r.supply_id)
            const v = parseAmount(r.value)
            return s && v && v > 0 ? { product_id: id, supply_id: s.id, quantity: toBaseQty(v, r.sub, s.unit) } : null
          })
          .filter((x): x is { product_id: string; supply_id: string; quantity: number } => x !== null)
        if (items.length) {
          const ins = await supabase.from('recipe_items').insert(items)
          if (ins.error) throw ins.error
        }
      }
      const pc = await supabase.from('product_costs').update({ cost_mode: mode, manual_cost: mode === 'manual' ? costNum : (cost?.manual_cost ?? 0) }).eq('product_id', id)
      if (pc.error) throw pc.error
      toast({ type: 'success', title: product ? 'Producto actualizado' : 'Producto creado' })
      onSaved()
    } catch (e) {
      toast({ type: 'error', title: 'No se pudo guardar', message: errorMessage(e) })
    }
    setBusy(false)
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={product ? `Editar: ${product.name}` : 'Nuevo producto'}
      footer={
        <>
          {product && <Button variant="ghost" className="mr-auto text-danger" icon="trash" onClick={() => setConfirmDelete(true)}>Borrar</Button>}
          <Button variant="secondary" size="lg" onClick={onClose}>Cancelar</Button>
          <Button size="lg" loading={busy} onClick={save}>Guardar</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre">
          <input className="input" autoFocus={!product} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Hamburguesa completa" />
        </Field>
        <Field label="Categoría">
          <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Precio de venta">
          <input className="input text-2xl font-bold" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$ 0" />
        </Field>
        <div className="flex flex-col gap-2">
          <Toggle label="Hay stock" checked={inStock} onChange={setInStock} />
          <Toggle label="Visible en la caja" description="Ocultalo si ya no lo vendés." checked={active} onChange={setActive} />
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-line p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold">Costo</h3>
          <Segmented className="w-full sm:w-80" value={mode} onChange={setMode} options={[{ value: 'manual', label: 'A mano' }, { value: 'receta', label: 'Con receta' }]} />
        </div>
        {mode === 'manual' ? (
          <Field label="Costo del producto" hint="Lo que te cuesta hacerlo o comprarlo (por unidad vendida).">
            <input className="input" inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="$ 0" />
          </Field>
        ) : supplies.length === 0 ? (
          <p className="rounded-xl bg-warn-soft p-3 text-warn">
            Primero cargá tus insumos (pan, carne, queso…) en <Link to="/insumos" className="font-bold underline">Insumos</Link>.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((r, i) => {
              const s = supplies.find((x) => x.id === r.supply_id)
              const v = parseAmount(r.value)
              const sub = s ? (v ? toBaseQty(v, r.sub, s.unit) * s.price : 0) : 0
              return (
                <div key={r.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl bg-surface-2 p-2 sm:grid-cols-[1fr_110px_120px_100px_auto]">
                  <select className="input h-12 col-span-2 sm:col-span-1" value={r.supply_id} onChange={(e) => {
                    const ns = supplies.find((x) => x.id === e.target.value)
                    setRows(rows.map((x, j) => (j === i ? { ...x, supply_id: e.target.value, sub: SUB_UNITS[ns?.unit ?? 'unidad'][0].value } : x)))
                  }}>
                    {supplies.map((x) => <option key={x.id} value={x.id}>{x.name} ({money(x.price)}/{x.unit})</option>)}
                  </select>
                  <input className="input h-12" inputMode="decimal" placeholder="Cant." value={r.value} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                  <select className="input h-12" value={r.sub} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, sub: e.target.value } : x)))}>
                    {SUB_UNITS[s?.unit ?? 'unidad'].map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                  </select>
                  <span className="flex items-center justify-end font-semibold">{money(Math.round(sub))}</span>
                  <IconButton icon="trash" label="Quitar" variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))} />
                </div>
              )
            })}
            <Button variant="secondary" icon="plus" onClick={() => setRows([...rows, { key: crypto.randomUUID?.() ?? String(Math.random()), supply_id: supplies[0].id, value: '', sub: SUB_UNITS[supplies[0].unit][0].value }])}>
              Agregar insumo
            </Button>
            <p className="text-sm text-ink-3">Ej.: hamburguesa = 1 unidad de pan + 150 gramos de carne + 2 fetas de queso. Si cambia el precio de un insumo, el costo se actualiza solo.</p>
          </div>
        )}
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-surface-2 p-3"><p className="text-sm text-ink-2">Costo</p><p className="text-xl font-bold">{money(costNum)}</p></div>
          <div className="rounded-xl bg-surface-2 p-3"><p className="text-sm text-ink-2">Ganancia</p><p className={`text-xl font-bold ${m.amount < 0 ? 'text-danger' : ''}`}>{money(m.amount)}</p></div>
          <div className={`rounded-xl p-3 ${costNum > 0 && m.pct < lowMargin ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
            <p className="text-sm">Margen</p><p className="text-xl font-bold">{priceNum > 0 ? pct(m.pct, 0) : '—'}</p>
          </div>
        </div>
        {costNum > 0 && priceNum > 0 && m.pct < lowMargin && (
          <p className="mt-2 text-sm font-semibold text-danger">⚠ Margen bajo: menos del {lowMargin} %. Revisá el precio.</p>
        )}
        {mode === 'receta' && rows.length > 0 && (
          <p className="mt-2 text-sm text-ink-3">Receta: {rows.map((r) => { const s = supplies.find((x) => x.id === r.supply_id); const v = parseAmount(r.value); return s && v ? `${qtyLabel(toBaseQty(v, r.sub, s.unit), s.unit)} de ${s.name}` : null }).filter(Boolean).join(' + ')}</p>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={`Borrar “${product?.name}”`}
        danger
        confirmLabel="Borrar"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const { error } = await supabase.from('products').delete().eq('id', product!.id)
          if (error) toast({ type: 'error', title: 'No se pudo borrar', message: errorMessage(error) })
          else { toast({ type: 'success', title: 'Producto borrado' }); onSaved() }
          setConfirmDelete(false)
        }}
      >
        Las ventas que ya se hicieron quedan registradas con su precio. Si solo querés que no aparezca en la caja, mejor desactivá “Visible en la caja”.
      </ConfirmDialog>
    </Modal>
  )
}
