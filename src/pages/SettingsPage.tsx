import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { usePrinter } from '../hooks/usePrinter'
import { Badge, Button, Field, PageHeader, Segmented, Toggle } from '../components/ui'
import { Icon, type IconName } from '../components/Icon'
import { supabase, errorMessage } from '../lib/supabase'
import { playNewOrder, playReady, unlockAudio } from '../lib/sound'
import { orderLink, orderLinkMessage, PreviewHostWarning, ShareOrderLinkModal } from '../components/ShareOrderLink'
import type { Profile, Settings } from '../lib/types'

function Section({ title, icon, children, badge }: { title: string; icon: IconName; children: ReactNode; badge?: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2.5 text-xl font-bold">
        <Icon name={icon} className="h-6 w-6 text-accent" /> {title} {badge}
      </h2>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  )
}

export default function SettingsPage() {
  const { device, setDevice } = useApp()
  const { isOwner, profile, signOut } = useAuth()
  const printer = usePrinter()
  const navigate = useNavigate()

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <PageHeader title="Ajustes" />

      <Section title="Este dispositivo" icon="caja" badge={<Badge>Se guarda solo en este equipo</Badge>}>
        <span className="label">¿Para qué se usa este dispositivo?</span>
        <Segmented
          value={device.mode}
          onChange={(mode) => {
            setDevice({ mode })
            if (mode === 'cocina') navigate('/cocina')
          }}
          options={[
            { value: 'caja', label: <><Icon name="caja" className="h-5 w-5" /> Caja</> },
            { value: 'cocina', label: <><Icon name="cocina" className="h-5 w-5" /> Cocina</> },
          ]}
        />
        <p className="text-sm text-ink-3">
          En modo <b>Cocina</b> la app abre directo en la pantalla de pedidos, a pantalla completa. En modo <b>Caja</b> abre en la toma de pedidos y avisa cuando un pedido está listo.
        </p>
        <Toggle
          label="Sonidos"
          description={device.mode === 'cocina' ? 'Aviso cuando llega un pedido nuevo' : 'Aviso cuando la cocina termina un pedido'}
          checked={device.soundEnabled}
          onChange={(v) => setDevice({ soundEnabled: v })}
        />
        <Button variant="secondary" icon="volume" onClick={async () => { await unlockAudio(); if (device.mode === 'cocina') { await playNewOrder() } else { await playReady() } }}>
          Probar sonido
        </Button>
      </Section>

      {device.mode === 'caja' && (
        <Section title="Impresora de comandas" icon="printer" badge={<Badge tone={device.printingEnabled ? 'success' : 'neutral'}>{device.printingEnabled ? 'Activada' : 'Desactivada'}</Badge>}>
          <Toggle
            label="Imprimir comandas"
            description="Impresora térmica Bluetooth de 58 mm a través de la app RawBT (Android)."
            checked={device.printingEnabled}
            onChange={(v) => setDevice({ printingEnabled: v })}
          />
          {device.printingEnabled && (
            <>
              <Toggle label="Imprimir automáticamente al enviar un pedido" checked={device.autoPrint} onChange={(v) => setDevice({ autoPrint: v })} />
              <span className="label mt-2">Acentos y ñ</span>
              <Segmented
                value={device.printerCharset}
                onChange={(v) => setDevice({ printerCharset: v })}
                options={[{ value: 'cp850', label: 'Con acentos' }, { value: 'sin_acentos', label: 'Sin acentos' }]}
              />
              <Toggle
                label="Avisar si no se puede confirmar la impresión"
                description="Si RawBT no se abre, la app muestra un aviso con el botón Reintentar. Desactivalo si el aviso aparece aunque la comanda sí salga."
                checked={device.printCheck}
                onChange={(v) => setDevice({ printCheck: v })}
              />
              <Button size="lg" icon="printer" onClick={() => void printer.printTest()}>Imprimir prueba</Button>
            </>
          )}
          <p className="text-sm text-ink-3">
            Si la impresión falla, el pedido igual se guarda y llega a la cocina. Desde el detalle de cada pedido podés reimprimir la comanda.
          </p>
        </Section>
      )}

      {isOwner && <BarSettings />}
      {isOwner ? <OnlineOrdersSettings /> : <ShareLinkSection />}
      {isOwner && <UsersSection />}

      <Section title="Mi cuenta" icon="users">
        <p className="text-lg">
          {profile?.full_name} <span className="text-ink-3">· {profile?.email}</span>
        </p>
        <p>Rol: <Badge tone={isOwner ? 'accent' : 'neutral'}>{isOwner ? 'Dueño' : 'Empleado'}</Badge></p>
        <Button variant="secondary" icon="logout" onClick={() => void signOut()}>Cerrar sesión</Button>
      </Section>
      <p className="pb-4 text-center text-sm text-ink-3">Bar Gestión · versión 1.0</p>
    </div>
  )
}

function BarSettings() {
  const { settings, reloadSettings } = useApp()
  const toast = useToast()
  const [form, setForm] = useState<Settings>(settings)
  const [busy, setBusy] = useState(false)
  useEffect(() => setForm(settings), [settings])
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => ({ ...f, [k]: v }))
  const changed = JSON.stringify(form) !== JSON.stringify(settings)

  const save = async (patch?: Partial<Settings>) => {
    const next = { ...form, ...patch }
    if (!next.bar_name.trim()) return toast({ type: 'warning', title: 'Poné el nombre del bar' })
    if (next.kitchen_late_min <= next.kitchen_warn_min) return toast({ type: 'warning', title: 'El tiempo de “demorado” tiene que ser mayor que el de “atención”' })
    setBusy(true)
    const { id: _id, ...rest } = next
    void _id
    const { error } = await supabase.from('settings').update({ ...rest, bar_name: next.bar_name.trim(), updated_at: new Date().toISOString() }).eq('id', 1)
    setBusy(false)
    if (error) return toast({ type: 'error', title: 'No se pudo guardar', message: errorMessage(error) })
    toast({ type: 'success', title: 'Ajustes guardados' })
    void reloadSettings()
  }

  const num = (v: string) => Math.max(0, Math.round(Number(v.replace(/\D/g, '')) || 0))

  return (
    <Section title="Datos del local" icon="ajustes" badge={<Badge tone="accent">Para todos los dispositivos</Badge>}>
      <Field label="Nombre del bar">
        <input className="input" value={form.bar_name} onChange={(e) => set('bar_name', e.target.value)} />
      </Field>
      <Toggle
        label="Enviar pedidos a la cocina"
        description="Si lo desactivás, los pedidos se guardan y cuentan en las ventas, pero no aparecen en la pantalla de cocina."
        checked={form.kitchen_enabled}
        onChange={(v) => { set('kitchen_enabled', v); void save({ kitchen_enabled: v }) }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cantidad de mesas">
          <input className="input" inputMode="numeric" value={form.table_count} onChange={(e) => set('table_count', Math.min(200, num(e.target.value)))} />
        </Field>
        <Field label="Hora de cierre del día" hint="Lo vendido antes de esta hora (de madrugada) cuenta para el día anterior.">
          <select className="input" value={form.day_cutoff_hour} onChange={(e) => set('day_cutoff_hour', Number(e.target.value))}>
            {Array.from({ length: 13 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00 h</option>)}
          </select>
        </Field>
        <Field label="Cocina: atención a los (minutos)" hint="La tarjeta se pone amarilla.">
          <input className="input" inputMode="numeric" value={form.kitchen_warn_min} onChange={(e) => set('kitchen_warn_min', num(e.target.value))} />
        </Field>
        <Field label="Cocina: demorado a los (minutos)" hint="La tarjeta se pone roja.">
          <input className="input" inputMode="numeric" value={form.kitchen_late_min} onChange={(e) => set('kitchen_late_min', num(e.target.value))} />
        </Field>
        <Field label="Margen bajo (%)" hint="Avisa en el menú si un producto deja menos que esto.">
          <input className="input" inputMode="numeric" value={form.low_margin_pct} onChange={(e) => set('low_margin_pct', Math.min(100, num(e.target.value)))} />
        </Field>
      </div>
      <Button size="lg" disabled={!changed} loading={busy} onClick={() => void save()}>Guardar cambios</Button>
    </Section>
  )
}

function UsersSection() {
  const { profile: me } = useAuth()
  const toast = useToast()
  const [users, setUsers] = useState<Profile[]>([])
  const load = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('*').order('created_at')
    if (data) setUsers(data as Profile[])
  }, [])
  useEffect(() => { void load() }, [load])

  const update = async (u: Profile, patch: Partial<Profile>) => {
    if (u.id === me?.id && (patch.role === 'empleado' || patch.active === false)) {
      return toast({ type: 'warning', title: 'No podés quitarte el rol de dueño a vos mismo' })
    }
    const { error } = await supabase.from('profiles').update(patch).eq('id', u.id)
    if (error) toast({ type: 'error', title: 'No se pudo guardar', message: errorMessage(error) })
    else void load()
  }

  return (
    <Section title="Usuarios" icon="users">
      <ul className="flex flex-col gap-2">
        {users.map((u) => (
          <li key={u.id} className="rounded-2xl bg-surface-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <input
                  className="w-full bg-transparent text-lg font-semibold focus:outline-none"
                  defaultValue={u.full_name ?? ''}
                  onBlur={(e) => e.target.value !== (u.full_name ?? '') && void update(u, { full_name: e.target.value })}
                  aria-label="Nombre"
                />
                <p className="truncate text-sm text-ink-3">{u.email}{u.id === me?.id ? ' · vos' : ''}</p>
              </div>
              <div className="flex gap-2">
                <Segmented
                  value={u.role}
                  onChange={(role) => void update(u, { role })}
                  options={[{ value: 'empleado', label: 'Empleado' }, { value: 'dueno', label: 'Dueño' }]}
                />
              </div>
            </div>
            <div className="mt-3">
              <Toggle label={u.active ? 'Activo' : 'Desactivado (no puede entrar)'} checked={u.active} onChange={(v) => void update(u, { active: v })} />
            </div>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl border border-line p-4 text-sm text-ink-2">
        <p className="font-semibold text-ink">¿Cómo agrego un empleado?</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Entrá a supabase.com → tu proyecto → <b>Authentication</b> → <b>Users</b>.</li>
          <li>Tocá <b>Add user</b> → <b>Create new user</b>, escribí su email y una contraseña, y dejá marcado <b>Auto Confirm User</b>.</li>
          <li>Volvé acá: el usuario aparece como <b>Empleado</b>. Si querés, cambiale el nombre.</li>
        </ol>
      </div>
    </Section>
  )
}

function OnlineOrdersSettings() {
  const { settings, reloadSettings } = useApp()
  const toast = useToast()
  const [form, setForm] = useState({
    online_orders_enabled: settings.online_orders_enabled,
    delivery_enabled: settings.delivery_enabled,
    delivery_fee: String(settings.delivery_fee || ''),
    whatsapp_number: settings.whatsapp_number,
    transfer_info: settings.transfer_info,
  })
  const [busy, setBusy] = useState(false)
  useEffect(() => setForm({
    online_orders_enabled: settings.online_orders_enabled, delivery_enabled: settings.delivery_enabled,
    delivery_fee: String(settings.delivery_fee || ''), whatsapp_number: settings.whatsapp_number, transfer_info: settings.transfer_info,
  }), [settings])
  const link = orderLink()
  const message = orderLinkMessage(settings.bar_name)

  const save = async (patch: Partial<typeof form> = {}) => {
    const next = { ...form, ...patch }
    setBusy(true)
    const { error } = await supabase.from('settings').update({
      online_orders_enabled: next.online_orders_enabled,
      delivery_enabled: next.delivery_enabled,
      delivery_fee: Math.max(0, Number(String(next.delivery_fee).replace(/\D/g, '')) || 0),
      whatsapp_number: next.whatsapp_number.trim(),
      transfer_info: next.transfer_info.trim(),
      updated_at: new Date().toISOString(),
    }).eq('id', 1)
    setBusy(false)
    if (error) return toast({ type: 'error', title: 'No se pudo guardar', message: errorMessage(error) })
    toast({ type: 'success', title: 'Guardado' })
    void reloadSettings()
  }

  const copy = async (text: string, what: string) => {
    try {
      if (navigator.share && what === 'link') await navigator.share({ title: settings.bar_name, text: message })
      else { await navigator.clipboard.writeText(text); toast({ type: 'success', title: `${what === 'link' ? 'Link' : 'Mensaje'} copiado` }) }
    } catch { /* el usuario canceló */ }
  }

  return (
    <Section title="Pedidos por link (WhatsApp)" icon="bag" badge={<Badge tone={form.online_orders_enabled ? 'success' : 'neutral'}>{form.online_orders_enabled ? 'Activado' : 'Pausado'}</Badge>}>
      <PreviewHostWarning />
      <p className="text-ink-2">Tus clientes abren este link, eligen del menú y el pedido te llega a la caja con sonido para que lo aceptes.</p>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface-2 p-3">
        <code className="min-w-0 flex-1 truncate text-lg font-semibold text-accent">{link}</code>
        <Button variant="secondary" onClick={() => copy(link, 'link')}>Compartir</Button>
        <a href="/pedir" target="_blank" rel="noreferrer"><Button variant="ghost">Ver</Button></a>
      </div>
      <Toggle
        label="Recibir pedidos por link"
        description="Pausalo cuando cerrás o si estás desbordado: el cliente ve un aviso para escribirte por WhatsApp."
        checked={form.online_orders_enabled}
        onChange={(v) => { setForm({ ...form, online_orders_enabled: v }); void save({ online_orders_enabled: v }) }}
      />
      <Toggle
        label="Hacer delivery"
        description="Si lo apagás, el cliente solo puede elegir retiro."
        checked={form.delivery_enabled}
        onChange={(v) => { setForm({ ...form, delivery_enabled: v }); void save({ delivery_enabled: v }) }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Costo de envío" hint="Se suma al total de los delivery. Dejalo en 0 si es gratis.">
          <input className="input" inputMode="numeric" value={form.delivery_fee} onChange={(e) => setForm({ ...form, delivery_fee: e.target.value })} placeholder="$ 0" />
        </Field>
        <Field label="WhatsApp del local" hint="Con característica. Ej.: 11 2233-4455">
          <input className="input" inputMode="tel" value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} />
        </Field>
      </div>
      <Field label="Datos para transferir" hint="Lo ve el cliente que elige pagar por transferencia.">
        <input className="input" value={form.transfer_info} onChange={(e) => setForm({ ...form, transfer_info: e.target.value })} placeholder="Ej.: Alias mi.bar.mp (a nombre de Juan Pérez)" />
      </Field>
      <Button size="lg" loading={busy} onClick={() => void save()}>Guardar</Button>
      <div className="rounded-2xl border border-line p-4">
        <p className="font-semibold">Respuesta automática para WhatsApp Business</p>
        <p className="mt-1 text-sm text-ink-2">En WhatsApp Business → Herramientas para la empresa → <b>Mensaje de bienvenida</b> (y también <b>Mensaje de ausencia</b>), pegá este texto:</p>
        <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-surface-2 p-3 font-sans text-sm">{message}</pre>
        <Button className="mt-2" variant="secondary" onClick={() => copy(message, 'mensaje')}>Copiar mensaje</Button>
      </div>
    </Section>
  )
}

function ShareLinkSection() {
  const [open, setOpen] = useState(false)
  return (
    <Section title="Link de pedidos para clientes" icon="bag">
      <p className="text-ink-2">Mandale a un cliente el link para que haga su pedido desde el celular.</p>
      <Button size="lg" icon="note" onClick={() => setOpen(true)}>Mandar link por WhatsApp</Button>
      <ShareOrderLinkModal open={open} onClose={() => setOpen(false)} />
    </Section>
  )
}
