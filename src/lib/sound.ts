/**
 * Sonidos de aviso.
 * Usa dos caminos para que suene en la mayor cantidad de equipos:
 *  1. Un archivo de audio generado en el momento (suena aunque el iPhone/iPad esté en silencio).
 *  2. Web Audio, como respaldo.
 * Los navegadores exigen un toque del usuario antes de permitir sonidos: por eso
 * hay que tocar "Activar sonido" (o cualquier parte de la pantalla) una vez.
 */

let ctx: AudioContext | null = null
let elementsUnlocked = false
const elements: Record<'nuevo' | 'listo', HTMLAudioElement | null> = { nuevo: null, listo: null }

type Note = [freq: number, start: number, dur: number]
const NEW_ORDER: Note[] = [[988, 0, 0.35], [1319, 0.18, 0.5], [988, 0.75, 0.35], [1319, 0.93, 0.6]]
const READY: Note[] = [[784, 0, 0.25], [1047, 0.15, 0.45]]

/** Genera un WAV con las notas (sin archivos externos). */
function wavDataUri(notes: Note[], volume: number): string {
  const rate = 22050
  const total = Math.max(...notes.map(([, s, d]) => s + d)) + 0.1
  const n = Math.floor(total * rate)
  const samples = new Float32Array(n)
  for (const [freq, start, dur] of notes) {
    const s0 = Math.floor(start * rate)
    const len = Math.floor(dur * rate)
    for (let i = 0; i < len && s0 + i < n; i++) {
      const t = i / rate
      const env = Math.min(1, t / 0.02) * Math.exp((-3 * t) / dur)
      samples[s0 + i] += Math.sin(2 * Math.PI * freq * t) * env * volume
    }
  }
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  w(36, 'data'); v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true)
  const bytes = new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:audio/wav;base64,${btoa(bin)}`
}

function element(kind: 'nuevo' | 'listo'): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null
  if (!elements[kind]) {
    const a = new Audio(wavDataUri(kind === 'nuevo' ? NEW_ORDER : READY, kind === 'nuevo' ? 0.9 : 0.6))
    a.preload = 'auto'
    elements[kind] = a
  }
  return elements[kind]
}

export function audioUnlocked(): boolean {
  return elementsUnlocked || (!!ctx && ctx.state === 'running')
}

/** Debe llamarse desde un toque del usuario (los navegadores lo exigen). */
export async function unlockAudio(): Promise<boolean> {
  // 1. Elementos de audio: se reproducen en silencio una vez para quedar habilitados
  try {
    for (const kind of ['nuevo', 'listo'] as const) {
      const a = element(kind)
      if (!a) continue
      a.muted = true
      await a.play()
      a.pause()
      a.currentTime = 0
      a.muted = false
    }
    elementsUnlocked = true
  } catch {
    /* sigue con Web Audio */
  }
  // 2. Web Audio
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      ctx = new AC()
    }
    if (ctx.state !== 'running') await ctx.resume()
  } catch {
    /* nada */
  }
  return audioUnlocked()
}

function webAudioTones(notes: Note[], vol: number) {
  if (!ctx) return
  for (const [freq, start, dur] of notes) {
    const t0 = ctx.currentTime + start
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + dur + 0.05)
  }
}

async function play(kind: 'nuevo' | 'listo'): Promise<boolean> {
  const a = elementsUnlocked ? element(kind) : null
  if (a) {
    try {
      a.muted = false
      a.volume = 1
      a.currentTime = 0
      await a.play()
      return true
    } catch {
      /* probamos Web Audio */
    }
  }
  if (ctx) {
    try {
      if (ctx.state !== 'running') await ctx.resume()
      if (ctx.state === 'running') {
        webAudioTones(kind === 'nuevo' ? NEW_ORDER : READY, kind === 'nuevo' ? 0.6 : 0.4)
        return true
      }
    } catch {
      /* nada */
    }
  }
  return false
}

/** Pedido nuevo en cocina: campanadas + vibración. Devuelve si pudo sonar. */
export async function playNewOrder(): Promise<boolean> {
  try {
    navigator.vibrate?.([400, 150, 400, 150, 700])
  } catch {
    /* no todos los equipos vibran */
  }
  return play('nuevo')
}

/** Pedido listo (en la caja). */
export async function playReady(): Promise<boolean> {
  try {
    navigator.vibrate?.([200, 100, 200])
  } catch {
    /* nada */
  }
  return play('listo')
}
