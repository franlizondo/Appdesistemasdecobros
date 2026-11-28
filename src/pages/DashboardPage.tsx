import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { Button, Empty, Loading, PageHeader } from '../components/ui'
import { Icon } from '../components/Icon'
import { supabase, errorMessage, fetchAll } from '../lib/supabase'
import { dayLabel, money, num, pct, WEEKDAYS_SHORT } from '../lib/format'
import { makePeriod, previousPeriod, type PeriodKey } from '../lib/dates'
import { computeStats, delta, type ClosedOrder, type Stats } from '../lib/stats'
import { downloadCSV, downloadExcel, salesDetailRows } from '../lib/export'
import { EXPENSE_LABELS, KIND_LABELS, PAYMENT_LABELS, type Expense, type ExpenseCategory, type SalesLine } from '../lib/types'

// Colores de gráficos (paleta validada para fondo oscuro)
const C = { bar: '#f5a524', comida: '#338ced', bebida: '#e76624', otro: '#00a888', grid: '#222c41', tick: '#a7b2c7' }

interface PeriodData { orders: ClosedOrder[]; lines: SalesLine[]; expenses: Expense[] }

async function fetchPeriod(from: string, to: string): Promise<PeriodData> {
  const [orders, lines, expenses] = await Promise.all([
    fetchAll<ClosedOrder>((f, t) =>
      supabase.from('orders').select('id,business_day,total,payment_method,opened_at,delivery_fee,source').eq('status', 'cerrado').gte('business_day', from).lte('business_day', to).order('id').range(f, t)),
    fetchAll<SalesLine>((f, t) => supabase.from('sales_lines').select('*').gte('business_day', from).lte('business_day', to).order('item_id').range(f, t)),
    fetchAll<Expense>((f, t) => supabase.from('expenses').select('*').gte('date', from).lte('date', to).order('date').range(f, t)),
  ])
  return { orders, lines, expenses }
}

const compact = (v: number) => (Math.abs(v) >= 1_000_000 ? `$${num(v / 1_000_000, 1)} M` : Math.abs(v) >= 1000 ? `$${num(v / 1000)} mil` : `$${num(v)}`)

export default function DashboardPage() {
  const { today, products, categories } = useApp()
  const toast = useToast()
  const [key, setKey] = useState<PeriodKey>('hoy')
  const [custom, setCustom] = useState({ from: today(), to: today() })
  const period = useMemo(() => makePeriod(key, today(), custom), [key, custom, today])
  const prev = useMemo(() => previousPeriod(period), [period])
  const [data, setData] = useState<PeriodData | null>(null)
  const [prevData, setPrevData] = useState<PeriodData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([fetchPeriod(period.from, period.to), fetchPeriod(prev.from, prev.to)])
      .then(([a, b]) => {
        if (!alive) return
        setData(a)
        setPrevData(b)
        setError(null)
      })
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [period.from, period.to, prev.from, prev.to])

  const s = useMemo(() => (data ? computeStats({ ...period, ...data, products, categories }) : null), [data, period, products, categories])
  const p = useMemo(() => (prevData ? computeStats({ from: prev.from, to: prev.to, ...prevData }) : null), [prevData, prev])

  const singleDay = period.from === period.to
  const fileBase = `ventas_${period.from}_a_${period.to}`
  const exportExcel = async () => {
    if (!s || !data) return
    setExporting(true)
    try {
      await downloadExcel({ s, from: period.from, to: period.to, lines: data.lines, expenses: data.expenses, filename: `${fileBase}.xlsx` })
    } catch (e) {
      toast({ type: 'error', title: 'No se pudo exportar', message: errorMessage(e) })
    }
    setExporting(false)
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Panel"
        subtitle={period.from === period.to ? dayLabel(period.from) : `Del ${dayLabel(period.from)} al ${dayLabel(period.to)}`}
        actions={
          <>
            <Button variant="secondary" icon="download" loading={exporting} disabled={!s} onClick={exportExcel}>Excel</Button>
            <Button variant="secondary" icon="download" disabled={!data} onClick={() => data && downloadCSV(salesDetailRows(data.lines), `${fileBase}.csv`)}>CSV</Button>
          </>
        }
      />

      <div className="scroll-x mb-2">
        {([['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['mes_anterior', 'Mes anterior'], ['rango', 'Elegir fechas']] as [PeriodKey, string][]).map(([k, l]) => (
          <button key={k} className={`chip ${key === k ? 'chip-on' : ''}`} onClick={() => setKey(k)}>{l}</button>
        ))}
      </div>
      {key === 'rango' && (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label><span className="label">Desde</span><input type="date" className="input h-12" value={custom.from} max={today()} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></label>
          <label><span className="label">Hasta</span><input type="date" className="input h-12" value={custom.to} max={today()} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></label>
        </div>
      )}
      <p className="mb-5 text-sm text-ink-3">Comparado con {prev.label} ({dayLabel(prev.from)}{prev.from !== prev.to ? ` al ${dayLabel(prev.to)}` : ''}).</p>

      {loading && !s ? <Loading /> : error ? (
        <Empty icon="wifiOff" title="No se pudieron cargar los datos">{error}</Empty>
      ) : s && p ? (
        <div className={`flex flex-col gap-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Ventas" value={money(s.sales)} d={delta(s.sales, p.sales)} prev={money(p.sales)} sub={s.deliveryFees ? `Incluye envíos ${money(s.deliveryFees)}` : undefined} hero />
            <Kpi label="Ganancia bruta" value={money(s.gross)} d={delta(s.gross, p.gross)} prev={money(p.gross)} sub={`Margen ${pct(s.grossPct, 0)}`} hero />
            <Kpi label="Ganancia neta" value={money(s.net)} d={delta(s.net, p.net)} prev={money(p.net)} sub={`Gastos ${money(s.expenses)}`} hero tone={s.net < 0 ? 'danger' : undefined} />
            <Kpi label="Pedidos cobrados" value={num(s.orders)} d={delta(s.orders, p.orders)} prev={num(p.orders)} sub={`${num(s.units)} productos${s.webOrders ? ` · ${s.webOrders} por link` : ''}`} hero />
            <Kpi label="Ticket promedio" value={money(Math.round(s.avgTicket))} d={delta(s.avgTicket, p.avgTicket)} prev={money(Math.round(p.avgTicket))} />
            <Kpi label="Promedio por día" value={money(Math.round(s.avgPerDay))} d={delta(s.avgPerDay, p.avgPerDay)} prev={money(Math.round(p.avgPerDay))} sub={`${s.daysWithSales} día${s.daysWithSales === 1 ? '' : 's'} con ventas`} />
            <Kpi label="Costo de lo vendido" value={money(s.cost)} sub={s.sales ? `${pct((s.cost / s.sales) * 100, 0)} de las ventas` : undefined} />
            <Kpi label="Margen promedio" value={pct(s.grossPct, 1)} sub={`Antes: ${pct(p.grossPct, 1)}`} />
          </div>

          {s.orders === 0 ? (
            <Empty icon="panel" title="No hay ventas cobradas en este período">Elegí otro período arriba.</Empty>
          ) : (
            <>
              <div className="grid gap-5 lg:grid-cols-3">
                {singleDay ? (
                  <ChartCard title="Horarios" subtitle="Ventas según la hora en que se abrió el pedido" className="lg:col-span-2">
                    <HourChart s={s} />
                  </ChartCard>
                ) : (
                <ChartCard title="Ventas por día" className="lg:col-span-2">
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={s.byDay.map((d) => ({ ...d, label: d.day.slice(8) + '/' + d.day.slice(5, 7) }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={C.grid} />
                      <XAxis dataKey="label" tick={{ fill: C.tick, fontSize: 12 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
                      <YAxis tickFormatter={compact} tick={{ fill: C.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
                      <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} content={<Tip render={(d) => [`${dayLabel(d.day)}`, `Ventas: ${money(d.sales)}`, `Pedidos: ${d.orders}`]} />} />
                      <Bar dataKey="sales" fill={C.bar} radius={[4, 4, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
                )}
                <ChartCard title="Por medio de pago">
                  <HBars rows={s.byMethod.map((m) => ({ label: PAYMENT_LABELS[m.method], value: m.total, note: `${m.count} pedido${m.count === 1 ? '' : 's'}` }))} total={s.sales} />
                </ChartCard>
              </div>

              <div className="grid gap-5 lg:grid-cols-3">
                <ChartCard title="Comida y bebida">
                  <KindSplit s={s} />
                </ChartCard>
                <ChartCard title="Ventas por categoría" className="lg:col-span-2">
                  <HBars rows={s.byCategory.map((c) => ({ label: c.name, value: c.sales, note: `${num(c.quantity)} u. · ganancia ${money(c.profit)}` }))} total={s.sales} />
                </ChartCard>
              </div>

              {!singleDay && <div className="grid gap-5 lg:grid-cols-2">
                <ChartCard title="Días de la semana" subtitle="Venta promedio por día trabajado">
                  <ResponsiveContainer width="100%" height={230}>
                    <BarChart data={s.byWeekday.map((w) => ({ ...w, avg: w.days ? w.sales / w.days : 0, label: WEEKDAYS_SHORT[w.weekday] }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={C.grid} />
                      <XAxis dataKey="label" tick={{ fill: C.tick, fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={compact} tick={{ fill: C.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
                      <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} content={<Tip render={(d) => [d.label, `Promedio: ${money(Math.round(d.avg))}`, `Total: ${money(d.sales)} en ${d.days} día${d.days === 1 ? '' : 's'}`]} />} />
                      <Bar dataKey="avg" fill={C.bar} radius={[4, 4, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
                <ChartCard title="Horarios" subtitle="Ventas según la hora en que se abrió el pedido">
                  <HourChart s={s} />
                </ChartCard>
              </div>}

              <div className="grid gap-5 xl:grid-cols-3">
                <RankCard title="Más vendidos" icon="panel" rows={s.products.filter((x) => x.quantity > 0).slice(0, 10)} main={(x) => `${num(x.quantity)} u.`} side={(x) => money(x.sales)} />
                <RankCard
                  title="Los que más ganancia dejan"
                  icon="gastos"
                  rows={[...s.products].filter((x) => x.quantity > 0).sort((a, b) => b.profit - a.profit).slice(0, 10)}
                  main={(x) => money(x.profit)}
                  side={(x) => `${num(x.quantity)} u. · ${pct(x.sales ? (x.profit / x.sales) * 100 : 0, 0)}`}
                />
                <RankCard title="Casi no se venden" icon="alert" rows={s.leastSold} main={(x) => (x.quantity ? `${num(x.quantity)} u.` : 'Ninguna')} side={(x) => x.category} muted />
              </div>

              {s.expenses > 0 && (
                <ChartCard title="Gastos del período">
                  <HBars rows={s.expensesByCategory.map((e) => ({ label: EXPENSE_LABELS[e.category as ExpenseCategory] ?? e.category, value: e.total }))} total={s.expenses} />
                </ChartCard>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

function Kpi({ label, value, d, prev, sub, hero, tone }: { label: string; value: string; d?: number | null; prev?: string; sub?: string; hero?: boolean; tone?: 'danger' }) {
  return (
    <div className="card flex flex-col p-4 sm:p-5">
      <p className="text-sm font-medium text-ink-2">{label}</p>
      <p className={`mt-1 font-extrabold tracking-tight ${hero ? 'text-2xl sm:text-3xl' : 'text-xl sm:text-2xl'} ${tone === 'danger' ? 'text-danger' : ''}`}>{value}</p>
      {sub && <p className="mt-0.5 text-sm text-ink-3">{sub}</p>}
      {d !== undefined && (
        <p className="mt-auto pt-2 text-sm">
          {d === null ? (
            <span className="text-ink-3">Antes: {prev}</span>
          ) : (
            <span className={`inline-flex items-center gap-1 font-semibold ${d >= 0 ? 'text-success' : 'text-danger'}`}>
              <Icon name={d >= 0 ? 'up' : 'down'} className="h-4 w-4" strokeWidth={3} />
              {d >= 0 ? '+' : ''}{pct(d, 0)} <span className="font-normal text-ink-3">vs {prev}</span>
            </span>
          )}
        </p>
      )}
    </div>
  )
}

function ChartCard({ title, subtitle, children, className = '' }: { title: string; subtitle?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 sm:p-5 ${className}`}>
      <h2 className="text-lg font-bold">{title}</h2>
      {subtitle && <p className="text-sm text-ink-3">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Tip({ active, payload, render }: { active?: boolean; payload?: { payload: any }[]; render: (d: any) => string[] }) {
  if (!active || !payload?.length) return null
  const [title, ...rest] = render(payload[0].payload)
  return (
    <div className="rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm shadow-xl">
      <p className="font-semibold">{title}</p>
      {rest.map((r) => <p key={r} className="text-ink-2">{r}</p>)}
    </div>
  )
}

/** Barras horizontales simples con el valor escrito al lado. */
function HBars({ rows, total }: { rows: { label: string; value: number; note?: string }[]; total: number }) {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${money(r.value)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-semibold">{r.label}</span>
            <span className="shrink-0 font-bold">{money(r.value)} <span className="font-normal text-ink-3">{total ? pct((r.value / total) * 100, 0) : ''}</span></span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full" style={{ width: `${Math.max(r.value > 0 ? 1.5 : 0, (r.value / max) * 100)}%`, background: C.bar }} />
          </div>
          {r.note && <p className="mt-0.5 text-xs text-ink-3">{r.note}</p>}
        </li>
      ))}
    </ul>
  )
}

function KindSplit({ s }: { s: Stats }) {
  const total = s.byKind.reduce((a, k) => a + k.sales, 0)
  const parts = s.byKind.filter((k) => k.sales > 0)
  return (
    <div>
      <div className="flex h-10 gap-0.5 overflow-hidden rounded-lg">
        {parts.map((k) => (
          <div key={k.kind} title={`${KIND_LABELS[k.kind]}: ${money(k.sales)}`} style={{ width: `${(k.sales / (total || 1)) * 100}%`, background: C[k.kind] }} />
        ))}
      </div>
      <ul className="mt-4 flex flex-col gap-3">
        {s.byKind.map((k) => (
          <li key={k.kind} className="flex items-center gap-3">
            <span className="h-4 w-4 shrink-0 rounded" style={{ background: C[k.kind] }} />
            <span className="flex-1">
              <span className="font-semibold">{KIND_LABELS[k.kind]}</span>
              <span className="block text-sm text-ink-3">Ganancia {money(k.profit)}</span>
            </span>
            <span className="text-right">
              <span className="block text-lg font-bold">{money(k.sales)}</span>
              <span className="text-sm text-ink-3">{total ? pct((k.sales / total) * 100, 0) : '—'}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function RankCard<T extends { key: string; name: string }>({ title, icon, rows, main, side, muted }: { title: string; icon: 'panel' | 'gastos' | 'alert'; rows: T[]; main: (r: T) => string; side: (r: T) => string; muted?: boolean }) {
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold"><Icon name={icon} className="h-5 w-5 text-accent" /> {title}</h2>
      {rows.length === 0 ? <p className="text-ink-3">Sin datos.</p> : (
        <ol className="divide-y divide-line">
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-center gap-3 py-2.5">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${i < 3 && !muted ? 'bg-accent text-accent-ink' : 'bg-surface-3 text-ink-2'}`}>{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{r.name}</span>
                <span className="block truncate text-sm text-ink-3">{side(r)}</span>
              </span>
              <span className="shrink-0 font-bold">{main(r)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function HourChart({ s }: { s: Stats }) {
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={s.byHour.map((h) => ({ ...h, label: `${h.hour}h` }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="label" tick={{ fill: C.tick, fontSize: 12 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis tickFormatter={compact} tick={{ fill: C.tick, fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
        <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} content={<Tip render={(d) => [`De ${d.hour}:00 a ${d.hour}:59`, `Ventas: ${money(d.sales)}`, `Pedidos: ${d.orders}`]} />} />
        <Bar dataKey="sales" fill={C.bar} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  )
}
