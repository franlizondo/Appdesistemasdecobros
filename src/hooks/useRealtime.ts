import { useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

/**
 * Llama a `onChange` cuando cambia alguna de las tablas (Supabase Realtime).
 * Además vuelve a cargar al reconectar, al volver a la pantalla y cada `pollMs`
 * como respaldo, para no perder nunca un pedido.
 */
export function useRealtime(tables: string[], onChange: () => void, pollMs = 20000, enabled = true) {
  const cb = useRef(onChange)
  cb.current = onChange
  const key = tables.join(',')

  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const fire = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => cb.current(), 150)
    }
    const channel = supabase.channel(`rt-${key}-${Math.random().toString(36).slice(2)}`)
    for (const table of key.split(',')) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, fire)
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') fire()
    })
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') cb.current()
    }, pollMs)
    const onVisible = () => {
      if (document.visibilityState === 'visible') fire()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', fire)
    window.addEventListener('bar:refresh', fire)
    return () => {
      if (timer) clearTimeout(timer)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', fire)
      window.removeEventListener('bar:refresh', fire)
      void supabase.removeChannel(channel)
    }
  }, [key, pollMs, enabled])
}
