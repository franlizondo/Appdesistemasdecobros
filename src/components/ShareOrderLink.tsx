import { useState } from 'react'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { Badge, Button, Field, Modal } from './ui'
import { Icon } from './Icon'
import { normalizeArPhone, openWhatsApp } from '../lib/whatsapp'

/** ¿La app está abierta desde una dirección de prueba de Vercel (las que piden cuenta de Vercel)? */
export function isPreviewHost(host = window.location.hostname): boolean {
  return host.endsWith('.vercel.app') && host.includes('-git-')
}

export function PreviewHostWarning() {
  if (!isPreviewHost()) return null
  return (
    <div className="mb-4 rounded-xl border border-danger/50 bg-danger-soft p-3 text-danger">
      <p className="font-bold">⚠️ Estás usando una dirección de prueba</p>
      <p className="mt-1 text-sm">
        Este link les pide a los clientes una cuenta de Vercel. Abrí la app desde la dirección corta (Vercel → tu proyecto → Overview → Domains),
        instalala de nuevo desde ahí, o desactivá la protección en Vercel → Settings → Deployment Protection.
      </p>
    </div>
  )
}

export function orderLink() {
  return `${window.location.origin}/pedir`
}

export function orderLinkMessage(barName: string) {
  return `¡Hola! 👋 Gracias por escribir a ${barName}. Hacé tu pedido acá y te confirmamos al toque: ${orderLink()}`
}

/** Ventana para mandarle el link de pedidos a un cliente por WhatsApp (lo usan dueño y empleados). */
export function ShareOrderLinkModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings } = useApp()
  const toast = useToast()
  const [phone, setPhone] = useState('')
  const link = orderLink()
  const message = orderLinkMessage(settings.bar_name)
  const validPhone = normalizeArPhone(phone).length >= 10

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast({ type: 'success', title: `${what} copiado`, message: 'Ahora pegalo en el chat de WhatsApp.' })
    } catch {
      toast({ type: 'warning', title: 'No se pudo copiar', message: 'Mantené apretado el texto y elegí Copiar.' })
    }
  }

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: settings.bar_name, text: message })
      else openWhatsApp('', message)
    } catch {
      /* el usuario canceló */
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Link de pedidos para clientes">
      <PreviewHostWarning />
      {!settings.online_orders_enabled && (
        <p className="mb-4 rounded-xl bg-warn-soft p-3 font-semibold text-warn">
          Ojo: los pedidos por link están pausados. El cliente va a ver un aviso para escribirte por WhatsApp. El dueño lo activa en Ajustes.
        </p>
      )}
      <p className="mb-2 text-ink-2">El cliente abre el link, elige del menú y el pedido te llega acá a la caja para confirmarlo.</p>
      <div className="mb-5 flex items-center gap-2 rounded-2xl bg-surface-2 p-3">
        <code className="min-w-0 flex-1 truncate text-lg font-semibold text-accent">{link}</code>
        <Button variant="secondary" onClick={() => copy(link, 'Link')}>Copiar</Button>
      </div>

      <section className="rounded-2xl border border-line p-4">
        <p className="mb-3 flex items-center gap-2 font-bold"><Icon name="note" className="h-5 w-5 text-accent" /> Mandárselo a un cliente</p>
        <Field label="Número de WhatsApp del cliente" hint="Con característica. Ej.: 11 2233-4455 o 351 555-1234">
          <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="11 2233-4455" />
        </Field>
        <Button
          size="xl"
          className="mt-3 w-full"
          icon="note"
          disabled={!validPhone}
          onClick={() => {
            openWhatsApp(phone, message)
            setPhone('')
          }}
        >
          Abrir WhatsApp con el mensaje
        </Button>
        <p className="mt-2 text-sm text-ink-3">Se abre el chat con el mensaje ya escrito: solo tocás enviar.</p>
      </section>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Button variant="secondary" size="lg" onClick={share}>Elegir contacto en WhatsApp</Button>
        <Button variant="secondary" size="lg" onClick={() => copy(message, 'Mensaje')}>Copiar mensaje</Button>
      </div>
      <p className="mt-4 text-sm text-ink-3">
        Mensaje que se manda: <Badge>vista previa</Badge>
      </p>
      <pre className="mt-1 whitespace-pre-wrap rounded-xl bg-surface-2 p-3 font-sans text-sm">{message}</pre>
    </Modal>
  )
}
