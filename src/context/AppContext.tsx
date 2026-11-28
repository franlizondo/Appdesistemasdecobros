import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase, supabaseKey, supabaseUrl } from '../lib/supabase'
import type { Category, Product, Settings } from '../lib/types'
import { loadDevice, saveDevice, type DeviceSettings } from '../lib/device'
import { readJSON, writeJSON } from '../lib/storage'
import { useRealtime } from '../hooks/useRealtime'
import { useAuth } from './AuthContext'
import { businessDay } from '../lib/dates'
import { getOutbox, onOutboxChange } from '../lib/outbox'

const DEFAULT_SETTINGS: Settings = {
  id: 1,
  bar_name: 'Mi Bar',
  kitchen_enabled: true,
  table_count: 20,
  day_cutoff_hour: 6,
  low_margin_pct: 30,
  kitchen_warn_min: 10,
  kitchen_late_min: 20,
  online_orders_enabled: true,
  delivery_enabled: true,
  delivery_fee: 0,
  whatsapp_number: '',
  transfer_info: '',
}

interface AppState {
  settings: Settings
  reloadSettings: () => Promise<void>
  device: DeviceSettings
  setDevice: (patch: Partial<DeviceSettings>) => void
  categories: Category[]
  products: Product[]
  menuLoaded: boolean
  reloadMenu: () => Promise<void>
  online: boolean
  pendingCount: number
  today: () => string
}

const Ctx = createContext<AppState | null>(null)

function useConnection() {
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine)
  const [serverOk, setServerOk] = useState(true)

  useEffect(() => {
    const up = () => setBrowserOnline(true)
    const down = () => setBrowserOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])

  useEffect(() => {
    if (!supabaseUrl) return
    let alive = true
    const ping = async () => {
      if (!navigator.onLine || document.visibilityState !== 'visible') return
      try {
        const r = await fetch(`${supabaseUrl}/auth/v1/health`, {
          headers: { apikey: supabaseKey },
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        })
        if (alive) setServerOk(r.status < 500)
      } catch {
        if (alive) setServerOk(false)
      }
    }
    void ping()
    const t = setInterval(ping, 15000)
    window.addEventListener('online', ping)
    return () => {
      alive = false
      clearInterval(t)
      window.removeEventListener('online', ping)
    }
  }, [])

  return browserOnline && serverOk
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth()
  const ready = Boolean(session && profile)
  const [settings, setSettings] = useState<Settings>(() => readJSON('bar.settings', DEFAULT_SETTINGS))
  const [device, setDeviceState] = useState<DeviceSettings>(loadDevice)
  const [categories, setCategories] = useState<Category[]>(() => readJSON('bar.menu.categories', []))
  const [products, setProducts] = useState<Product[]>(() => readJSON('bar.menu.products', []))
  const [menuLoaded, setMenuLoaded] = useState(false)
  const [pendingCount, setPendingCount] = useState(() => getOutbox().length)
  const online = useConnection()

  useEffect(() => onOutboxChange(() => setPendingCount(getOutbox().length)), [])

  const reloadSettings = useCallback(async () => {
    const { data } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle()
    if (data) {
      const s = { ...DEFAULT_SETTINGS, ...(data as Settings), low_margin_pct: Number(data.low_margin_pct), delivery_fee: Number(data.delivery_fee ?? 0) }
      setSettings(s)
      writeJSON('bar.settings', s)
    }
  }, [])

  const reloadMenu = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from('categories').select('*').order('sort_order').order('name'),
      supabase.from('products').select('*').order('sort_order').order('name'),
    ])
    if (!c.error && c.data) {
      setCategories(c.data as Category[])
      writeJSON('bar.menu.categories', c.data)
    }
    if (!p.error && p.data) {
      const list = (p.data as Product[]).map((x) => ({ ...x, price: Number(x.price) }))
      setProducts(list)
      writeJSON('bar.menu.products', list)
    }
    if (!c.error && !p.error) setMenuLoaded(true)
  }, [])

  useEffect(() => {
    if (ready) {
      void reloadSettings()
      void reloadMenu()
    }
  }, [ready, reloadSettings, reloadMenu])

  useRealtime(['settings'], reloadSettings, 60000, ready)
  useRealtime(['products', 'categories'], reloadMenu, 60000, ready)

  const setDevice = useCallback((patch: Partial<DeviceSettings>) => {
    setDeviceState((d) => {
      const next = { ...d, ...patch }
      saveDevice(next)
      return next
    })
  }, [])

  const today = useCallback(() => businessDay(new Date(), settings.day_cutoff_hour), [settings.day_cutoff_hour])

  const value = useMemo<AppState>(
    () => ({
      settings, reloadSettings, device, setDevice, categories, products, menuLoaded, reloadMenu, online, pendingCount, today,
    }),
    [settings, reloadSettings, device, setDevice, categories, products, menuLoaded, reloadMenu, online, pendingCount, today],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp fuera de AppProvider')
  return v
}
