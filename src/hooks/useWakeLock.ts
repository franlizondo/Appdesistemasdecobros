import { useEffect, useState } from 'react'

/** Mantiene la pantalla encendida mientras la página está abierta (si el navegador lo permite). */
export function useWakeLock(enabled = true) {
  const [active, setActive] = useState(false)
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator

  useEffect(() => {
    if (!enabled || !supported) return
    let lock: WakeLockSentinel | null = null
    let cancelled = false
    const request = async () => {
      try {
        if (document.visibilityState !== 'visible') return
        lock = await navigator.wakeLock.request('screen')
        if (cancelled) { void lock.release(); return }
        setActive(true)
        lock.addEventListener('release', () => setActive(false))
      } catch {
        setActive(false)
      }
    }
    void request()
    const onVis = () => { if (document.visibilityState === 'visible') void request() }
    document.addEventListener('visibilitychange', onVis)
    // Algunos navegadores exigen un toque antes de permitirlo
    const onTouch = () => { if (!lock || lock.released) void request() }
    window.addEventListener('pointerdown', onTouch)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pointerdown', onTouch)
      void lock?.release().catch(() => {})
    }
  }, [enabled, supported])

  return { supported, active }
}
