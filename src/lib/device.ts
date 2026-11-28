import { readJSON, writeJSON } from './storage'

export type DeviceMode = 'caja' | 'cocina'
export type PrinterCharset = 'cp850' | 'sin_acentos'

export interface DeviceSettings {
  mode: DeviceMode
  printingEnabled: boolean
  autoPrint: boolean
  printerCharset: PrinterCharset
  printCheck: boolean
  soundEnabled: boolean
}

export const DEFAULT_DEVICE: DeviceSettings = {
  mode: 'caja',
  printingEnabled: false,
  autoPrint: true,
  printerCharset: 'cp850',
  printCheck: true,
  soundEnabled: true,
}

const KEY = 'bar.device'

export function loadDevice(): DeviceSettings {
  return { ...DEFAULT_DEVICE, ...readJSON<Partial<DeviceSettings>>(KEY, {}) }
}
export function saveDevice(s: DeviceSettings) {
  writeJSON(KEY, s)
}
