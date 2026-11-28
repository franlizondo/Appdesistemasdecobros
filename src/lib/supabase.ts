import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabaseConfigured = Boolean(url && key)
export const supabaseUrl = url ?? ''
export const supabaseKey = key ?? ''

export const supabase = createClient(url || 'http://localhost:54321', key || 'sin-configurar', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'bar.auth' },
  realtime: { params: { eventsPerSecond: 20 } },
})

/** ¿El error es por falta de conexión (y conviene reintentar)? */
export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const e = err as { message?: string; code?: string; status?: number; name?: string } | null
  if (!e) return false
  const msg = `${e.name ?? ''} ${e.message ?? ''}`
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|aborted|err_internet|econn/i.test(msg)) return true
  if (typeof e.status === 'number' && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504)) return true
  return false
}

/** Mensaje claro para mostrar al usuario. */
export function errorMessage(err: unknown): string {
  if (isNetworkError(err)) return 'No hay conexión a internet.'
  const e = err as { message?: string; code?: string } | null
  const m = e?.message ?? String(err)
  if (/row-level security|permission denied|42501/i.test(m) || e?.code === '42501') return 'No tenés permiso para hacer esto.'
  if (/violates foreign key.*products_category/i.test(m) || /categories.*still referenced|products_category_id_fkey/i.test(m))
    return 'La categoría todavía tiene productos. Movelos o borralos primero.'
  if (/recipe_items_supply_id_fkey/i.test(m)) return 'Ese insumo se usa en alguna receta. Sacalo de las recetas primero.'
  if (/invalid login credentials/i.test(m)) return 'Email o contraseña incorrectos.'
  return m
}

/** Trae todas las filas (Supabase devuelve como máximo 1000 por consulta). */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build(from, from + pageSize - 1)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < pageSize) break
  }
  return out
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}
