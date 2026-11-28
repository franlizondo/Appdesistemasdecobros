let ctx: AudioContext | null = null

export function audioUnlocked(): boolean {
  return !!ctx && ctx.state === 'running'
}

/** Debe llamarse desde un toque del usuario (los navegadores lo exigen). */
export async function unlockAudio(): Promise<boolean> {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      ctx = new AC()
    }
    if (ctx.state !== 'running') await ctx.resume()
    tone(880, 0, 0.08, 0.05)
    return ctx.state === 'running'
  } catch {
    return false
  }
}

function tone(freq: number, start: number, dur: number, vol = 0.35) {
  if (!ctx) return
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

/** Pedido nuevo en cocina: tres campanadas fuertes. */
export function playNewOrder() {
  if (!audioUnlocked()) return
  tone(988, 0, 0.35, 0.6)
  tone(1319, 0.18, 0.5, 0.6)
  tone(988, 0.75, 0.35, 0.6)
  tone(1319, 0.93, 0.6, 0.6)
}

/** Pedido listo (en la caja): dos notas suaves. */
export function playReady() {
  if (!audioUnlocked()) return
  tone(784, 0, 0.25, 0.4)
  tone(1047, 0.15, 0.45, 0.4)
}
