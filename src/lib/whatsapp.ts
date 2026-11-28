/** Links de WhatsApp (abren la app con el mensaje ya escrito; no envían nada solos). */

/** Deja el número en formato internacional argentino: 54 9 + característica + número. */
export function normalizeArPhone(raw: string): string {
  let d = (raw ?? '').replace(/\D/g, '')
  if (!d) return ''
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('54')) {
    d = d.slice(2)
    if (d.startsWith('9')) d = d.slice(1)
  }
  if (d.startsWith('0')) d = d.slice(1)
  // "11 15 2233 4455" → saca el 15 después de la característica (2 a 4 dígitos)
  if (d.length === 12) {
    for (const len of [2, 3, 4]) {
      if (d.slice(len, len + 2) === '15') {
        d = d.slice(0, len) + d.slice(len + 2)
        break
      }
    }
  }
  return d.length === 10 ? `549${d}` : d
}

export function waLink(phone: string, text: string): string {
  const n = normalizeArPhone(phone)
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`
}

export function openWhatsApp(phone: string, text: string) {
  window.open(waLink(phone, text), '_blank', 'noopener')
}
