import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { Button, ConfirmDialog, Empty, Field, IconButton, Loading, Modal, PageHeader } from '../components/ui'
import { supabase, errorMessage, fetchAll } from '../lib/supabase'
import { dayLabel, money, parseAmount } from '../lib/format'
import { addDays, endOfMonth, monthName, startOfMonth } from '../lib/dates'
import { EXPENSE_LABELS, type Expense, type ExpenseCategory } from '../lib/types'

const CATS = Object.keys(EXPENSE_LABELS) as ExpenseCategory[]

export default function ExpensesPage() {
  const { today } = useApp()
  const toast = useToast()
  const [month, setMonth] = useState(startOfMonth(today()))
  const [list, setList] = useState<Expense[]>([])
  const [loading, setLoading] = useState(true)
  const [edit, setEdit] = useState<Expense | 'new' | null>(null)
  const [del, setDel] = useState<Expense | null>(null)

  const load = useCallback(async () => {
    try {
      const rows = await fetchAll<Expense>((f, t) =>
        supabase.from('expenses').select('*').gte('date', month).lte('date', endOfMonth(month)).order('date', { ascending: false }).order('created_at', { ascending: false }).range(f, t))
      setList(rows.map((e) => ({ ...e, amount: Number(e.amount) })))
    } catch (e) {
      toast({ type: 'error', title: 'No se pudieron cargar los gastos', message: errorMessage(e) })
    }
    setLoading(false)
  }, [month, toast])
  useEffect(() => { setLoading(true); void load() }, [load])

  const byCat = useMemo(() => CATS.map((c) => ({ c, total: list.filter((e) => e.category === c).reduce((s, e) => s + e.amount, 0) })), [list])
  const total = list.reduce((s, e) => s + e.amount, 0)
  const y = month.slice(0, 4)

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Gastos del local"
        subtitle="Se restan de la ganancia para calcular la ganancia neta."
        actions={<Button size="lg" icon="plus" onClick={() => setEdit('new')}>Cargar gasto</Button>}
      />
      <div className="mb-5 flex items-center justify-between gap-3">
        <IconButton icon="back" label="Mes anterior" onClick={() => setMonth(startOfMonth(addDays(month, -1)))} />
        <p className="text-xl font-bold capitalize">{monthName(month)} {y}</p>
        <IconButton icon="right" label="Mes siguiente" disabled={month >= startOfMonth(today())} onClick={() => setMonth(addDays(endOfMonth(month), 1))} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="card p-4 sm:col-span-3 lg:col-span-1">
          <p className="text-sm text-ink-2">Total del mes</p>
          <p className="text-2xl font-extrabold text-danger">{money(total)}</p>
        </div>
        {byCat.map(({ c, total: t }) => (
          <div key={c} className="card p-4">
            <p className="text-sm text-ink-2">{EXPENSE_LABELS[c]}</p>
            <p className="text-xl font-bold">{money(t)}</p>
          </div>
        ))}
      </div>

      <div className="mt-5">
        {loading ? <Loading /> : list.length === 0 ? (
          <Empty icon="gastos" title="Sin gastos cargados este mes">Cargá mercadería, alquiler, servicios, sueldos u otros.</Empty>
        ) : (
          <ul className="card divide-y divide-line">
            {list.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(e)}>
                  <p className="font-semibold">{e.description || EXPENSE_LABELS[e.category]}</p>
                  <p className="text-sm text-ink-2">{dayLabel(e.date)} · {EXPENSE_LABELS[e.category]}</p>
                </button>
                <p className="text-lg font-bold">{money(e.amount)}</p>
                <IconButton icon="trash" label="Borrar" variant="ghost" onClick={() => setDel(e)} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <ExpenseModal value={edit} defaultDate={today()} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load() }} />
      <ConfirmDialog
        open={!!del}
        title="Borrar gasto"
        danger
        confirmLabel="Borrar"
        onCancel={() => setDel(null)}
        onConfirm={async () => {
          const { error } = await supabase.from('expenses').delete().eq('id', del!.id)
          if (error) toast({ type: 'error', title: 'No se pudo borrar', message: errorMessage(error) })
          setDel(null)
          void load()
        }}
      >
        {del && `${del.description || EXPENSE_LABELS[del.category]} · ${money(del.amount)}`}
      </ConfirmDialog>
    </div>
  )
}

function ExpenseModal({ value, defaultDate, onClose, onSaved }: { value: Expense | 'new' | null; defaultDate: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [date, setDate] = useState(defaultDate)
  const [category, setCategory] = useState<ExpenseCategory>('mercaderia')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (value && value !== 'new') { setDate(value.date); setCategory(value.category); setDescription(value.description ?? ''); setAmount(String(value.amount)) }
    else { setDate(defaultDate); setCategory('mercaderia'); setDescription(''); setAmount('') }
  }, [value, defaultDate])

  const save = async () => {
    const a = parseAmount(amount)
    if (!a || a <= 0) return toast({ type: 'warning', title: 'Escribí el importe' })
    setBusy(true)
    const row = { date, category, description: description.trim() || null, amount: a }
    const { error } = value === 'new' ? await supabase.from('expenses').insert(row) : await supabase.from('expenses').update(row).eq('id', (value as Expense).id)
    setBusy(false)
    if (error) return toast({ type: 'error', title: 'No se pudo guardar', message: errorMessage(error) })
    toast({ type: 'success', title: 'Gasto guardado' })
    onSaved()
  }

  return (
    <Modal open={!!value} onClose={onClose} title={value === 'new' ? 'Cargar gasto' : 'Editar gasto'} footer={<Button size="lg" loading={busy} onClick={save}>Guardar</Button>}>
      <div className="flex flex-col gap-4">
        <div>
          <span className="label">Categoría</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CATS.map((c) => (
              <button key={c} type="button" onClick={() => setCategory(c)} className={`min-h-12 rounded-xl border px-3 font-semibold ${category === c ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface-2'}`}>
                {EXPENSE_LABELS[c]}
              </button>
            ))}
          </div>
        </div>
        <Field label="Importe"><input className="input text-2xl font-bold" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$ 0" /></Field>
        <Field label="Descripción (opcional)"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ej.: Verdulería, luz de octubre" /></Field>
        <Field label="Fecha"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
