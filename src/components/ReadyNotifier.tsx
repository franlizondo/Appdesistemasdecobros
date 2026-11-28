import { useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { useRealtime } from '../hooks/useRealtime'
import { supabase } from '../lib/supabase'
import { useToast } from '../context/ToastContext'
import { useApp } from '../context/AppContext'
import { playReady } from '../lib/sound'
import { labelOf } from '../lib/orders'
import { openWhatsApp } from '../lib/whatsapp'
import { readyMessage } from './WebOrders'
import type { Order, Ticket } from '../lib/types'

/** En la caja: avisa (con sonido) cuando la cocina marca un pedido como listo. */
export function ReadyNotifier() {
  const toast = useToast()
  const navigate = useNavigate()
  const { device, settings } = useApp()
  const known = useRef<Set<string> | null>(null)

  const check = useCallback(async () => {
    const since = new Date(Date.now() - 6 * 3600_000).toISOString()
    const { data } = await supabase.from('kitchen_tickets').select('id,order_id,seq,status,ready_at').eq('status', 'listo').gte('ready_at', since)
    if (!data) return
    const tickets = data as Pick<Ticket, 'id' | 'order_id' | 'seq' | 'status' | 'ready_at'>[]
    if (known.current === null) {
      known.current = new Set(tickets.map((t) => t.id))
      return
    }
    const fresh = tickets.filter((t) => !known.current!.has(t.id))
    known.current = new Set(tickets.map((t) => t.id))
    if (!fresh.length) return
    window.dispatchEvent(new Event('bar:refresh'))
    const { data: orders } = await supabase.from('orders').select('id,number,type,table_number,customer_name,customer_phone').in('id', fresh.map((t) => t.order_id))
    for (const t of fresh) {
      const o = (orders as Order[] | null)?.find((x) => x.id === t.order_id)
      if (!o) continue
      toast({
        type: 'ready',
        title: `¡Listo! Pedido #${o.number}${t.seq > 1 ? ` (agregado ${t.seq - 1})` : ''}`,
        message: `${labelOf(o)} · pasá a buscarlo por la cocina`,
        action: o.customer_phone && (o.type === 'llevar' || o.type === 'delivery')
          ? { label: 'Avisar al cliente por WhatsApp', onClick: () => openWhatsApp(o.customer_phone!, readyMessage(o.customer_name ?? '', o.number, o.type === 'delivery', settings.bar_name)) }
          : { label: 'Ver pedido', onClick: () => navigate(`/caja/pedido/${o.id}`) },
        duration: 15000,
      })
    }
    if (device.soundEnabled) void playReady()
  }, [toast, navigate, device.soundEnabled, settings.bar_name])

  const isCaja = device.mode === 'caja'
  useEffect(() => {
    if (isCaja) void check()
  }, [isCaja]) // eslint-disable-line react-hooks/exhaustive-deps
  useRealtime(['kitchen_tickets'], check, 10000, isCaja)
  return null
}
