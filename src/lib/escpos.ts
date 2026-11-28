/**
 * Generador de comandos ESC/POS para impresoras térmicas de 58 mm
 * (por ejemplo Xprinter XP-58IIH): 32 caracteres por línea con letra normal.
 */
import type { PrinterCharset } from './device'

export const LINE_WIDTH = 32

const ESC = 0x1b
const GS = 0x1d

// Tabla parcial CP850 (la que usan casi todas las impresoras térmicas chinas)
const CP850: Record<string, number> = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ü': 0x81, 'Ü': 0x9a,
  'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, '¿': 0xa8, '¡': 0xad, '°': 0xf8, 'º': 0xa7, 'ª': 0xa6,
}

export function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿¡]/g, '').replace(/[°º]/g, 'o').replace(/ª/g, 'a')
}

export function encodeText(text: string, charset: PrinterCharset): number[] {
  const out: number[] = []
  const src = charset === 'sin_acentos' ? stripAccents(text) : text
  for (const ch of src) {
    const code = ch.codePointAt(0) ?? 63
    if (code === 10) out.push(10)
    else if (code >= 32 && code < 127) out.push(code)
    else if (charset === 'cp850' && CP850[ch] !== undefined) out.push(CP850[ch])
    else {
      const plain = stripAccents(ch)
      const c = plain.codePointAt(0) ?? 63
      out.push(c >= 32 && c < 127 ? c : 63) // "?"
    }
  }
  return out
}

/** Corta un texto en líneas de un ancho máximo, respetando las palabras. */
export function wrap(text: string, width: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if (!w) continue
    if (w.length > width) {
      if (cur) { lines.push(cur); cur = '' }
      for (let i = 0; i < w.length; i += width) lines.push(w.slice(i, i + width))
      continue
    }
    if (!cur) cur = w
    else if (cur.length + 1 + w.length <= width) cur += ' ' + w
    else { lines.push(cur); cur = w }
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

export class EscPos {
  private bytes: number[] = []
  private charset: PrinterCharset
  private widthMul = 1

  constructor(charset: PrinterCharset) {
    this.charset = charset
    this.bytes.push(ESC, 0x40) // inicializar
    if (charset === 'cp850') this.bytes.push(ESC, 0x74, 2) // tabla de caracteres PC850
  }

  align(a: 'left' | 'center' | 'right') {
    this.bytes.push(ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2)
    return this
  }
  /** Tamaño de letra: 1 = normal, 2 = doble. */
  size(width: 1 | 2, height: 1 | 2) {
    this.widthMul = width
    this.bytes.push(GS, 0x21, ((width - 1) << 4) | (height - 1))
    return this
  }
  bold(on: boolean) {
    this.bytes.push(ESC, 0x45, on ? 1 : 0)
    return this
  }
  invert(on: boolean) {
    this.bytes.push(GS, 0x42, on ? 1 : 0)
    return this
  }
  text(t: string) {
    this.bytes.push(...encodeText(t, this.charset))
    return this
  }
  line(t = '') {
    return this.text(t).newline()
  }
  /** Texto largo cortado en varias líneas según el tamaño de letra actual. */
  wrapped(t: string, indent = '') {
    const width = Math.floor(LINE_WIDTH / this.widthMul)
    const lines = wrap(t, width - indent.length)
    lines.forEach((l, i) => this.line((i === 0 ? '' : indent) + l))
    return this
  }
  newline() {
    this.bytes.push(0x0a)
    return this
  }
  rule(ch = '-') {
    return this.line(ch.repeat(Math.floor(LINE_WIDTH / this.widthMul)))
  }
  /** Dos textos en la misma línea, uno a la izquierda y otro a la derecha. */
  pair(left: string, right: string) {
    const width = Math.floor(LINE_WIDTH / this.widthMul)
    const space = Math.max(1, width - left.length - right.length)
    if (left.length + right.length + 1 > width) return this.wrapped(left).line(right.padStart(width))
    return this.line(left + ' '.repeat(space) + right)
  }
  feed(n = 1) {
    this.bytes.push(ESC, 0x64, n)
    return this
  }
  cut() {
    this.bytes.push(GS, 0x56, 0x42, 0x00) // corte parcial (si la impresora no tiene cortador, lo ignora)
    return this
  }
  build(): Uint8Array {
    return new Uint8Array(this.bytes)
  }
}

export function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}
