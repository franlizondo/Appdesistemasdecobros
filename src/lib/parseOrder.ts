/**
 * Lee un mensaje de WhatsApp ("hola! 2 hamburguesas completas sin cebolla y una coca")
 * y lo convierte en productos del menú. No es magia: lo que no reconoce lo muestra
 * aparte para que lo agregues a mano.
 */
export interface ParsedLine {
  product_id: string
  name: string
  quantity: number
  notes: string
  source: string
}
export interface ParseResult {
  lines: ParsedLine[]
  unknown: string[]
}

const NUMBERS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, docena: 12, media: 0.5,
}
const STOP = new Set([
  'hola', 'buenas', 'buenos', 'noches', 'tardes', 'dias', 'quiero', 'queria', 'quisiera', 'pedir', 'pido', 'me', 'manda', 'mandas',
  'mandame', 'traeme', 'das', 'dame', 'porfa', 'por', 'favor', 'gracias', 'de', 'del', 'la', 'el', 'los', 'las', 'para', 'a', 'al',
  'que', 'sea', 'tambien', 'mas', 'otra', 'otro', 'cada', 'unas', 'unos', 'x', 'u', 'pedido', 'retirar', 'retiro', 'llevar', 'envio',
  'q', 'xfa', 'pf', 'bueno', 'ok', 'dale', 'si', 'no', 'es', 'en', 'mi', 'nombre', 'soy',
])
const UNITS = new Set(['ml', 'cc', 'lt', 'l', 'kg', 'g', 'gr', 'cm'])
// Palabras que suelen empezar una aclaración para la cocina
const NOTE_START = new Set(['sin', 'bien', 'poco', 'poca', 'mucho', 'mucha', 'extra', 'aparte', 'jugosa', 'jugoso', 'cocida', 'cocido', 'punto', 'doble'])

export function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Singular aproximado: hamburguesas → hamburguesa, papas → papa, porrones → porron. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith('nes')) return w.slice(0, -2)
  if (w.length > 4 && w.endsWith('es') && !/[aeiou]es$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1)
  return w
}

interface Prod { id: string; name: string; tokens: string[] }

function tokens(s: string): string[] {
  return norm(s).split(' ').filter(Boolean)
}

function splitSegments(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n|,|;|\+|•|(?:\s+y\s+)|(?:\s+mas\s+)|(?:\s+más\s+)/i)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function parseOrderText(text: string, products: { id: string; name: string }[]): ParseResult {
  const prods: Prod[] = products.map((p) => ({ id: p.id, name: p.name, tokens: tokens(p.name).map(stem) }))
  const lines: ParsedLine[] = []
  const unknown: string[] = []

  for (const seg of splitSegments(text)) {
    let words = tokens(seg)
    if (!words.length) continue
    // Cantidad: "2", "2x", "x2", "dos"
    let qty = 1
    const qIdx = words.findIndex((w) => /^\d{1,2}x?$/.test(w) || /^x\d{1,2}$/.test(w) || NUMBERS[w] !== undefined)
    if (qIdx >= 0 && qIdx <= 2) {
      const w = words[qIdx]
      const n = NUMBERS[w] ?? Number(w.replace(/x/g, ''))
      if (n >= 1 && n <= 99) {
        qty = n
        words = words.filter((_, i) => i !== qIdx)
      }
    }
    const content = words.filter((w) => !STOP.has(w))
    if (!content.length) continue
    const stems = content.map(stem)

    // Producto con más palabras en común
    let best: { p: Prod; score: number; matched: number } | null = null
    for (const p of prods) {
      const significant = p.tokens.filter((t) => !STOP.has(t) && !/^\d+$/.test(t) && !UNITS.has(t))
      if (!significant.length) continue
      const hit = (t: string) => stems.includes(t) || stems.some((s) => s.length >= 4 && (t.startsWith(s) || s.startsWith(t)))
      const matched = significant.filter(hit).length
      if (!matched) continue
      // La primera palabra del nombre pesa más ("coca" → Coca-Cola, "fernet" → Fernet con coca)
      const score = matched / significant.length + (hit(significant[0]) ? 0.5 : 0) + matched * 0.01
      if (!best || score > best.score) best = { p, score, matched }
    }
    if (!best || best.score < 0.5) {
      if (content.length <= 8) unknown.push(seg)
      continue
    }
    // Aclaración: desde la primera palabra tipo "sin", "bien"... que no sea parte del nombre
    const nameTokens = new Set(best.p.tokens)
    const origWords = tokens(seg)
    const noteStart = origWords.findIndex((w) => NOTE_START.has(w) && !nameTokens.has(stem(w)))
    const rawNotes = noteStart >= 0 ? origWords.slice(noteStart).join(' ') : ''
    const notes = rawNotes ? rawNotes[0].toUpperCase() + rawNotes.slice(1) : ''
    const existing = lines.find((l) => l.product_id === best!.p.id && l.notes === notes)
    if (existing) existing.quantity += qty
    else lines.push({ product_id: best.p.id, name: best.p.name, quantity: Math.max(1, Math.round(qty)), notes, source: seg })
  }
  return { lines, unknown }
}
