import type { SupplyUnit } from './types'

export function marginOf(price: number, cost: number) {
  const amount = price - cost
  const pct = price > 0 ? (amount / price) * 100 : 0
  return { amount, pct }
}

/** Unidades en las que se puede escribir la cantidad de una receta. */
export const SUB_UNITS: Record<SupplyUnit, { value: string; label: string; factor: number }[]> = {
  kg: [
    { value: 'g', label: 'gramos', factor: 0.001 },
    { value: 'kg', label: 'kg', factor: 1 },
  ],
  litro: [
    { value: 'ml', label: 'ml', factor: 0.001 },
    { value: 'l', label: 'litros', factor: 1 },
  ],
  unidad: [{ value: 'u', label: 'unidades', factor: 1 }],
}

/** Cantidad guardada (en kg / litro / unidad) → cómo mostrarla. */
export function displayQty(quantity: number, unit: SupplyUnit): { value: number; sub: string } {
  if (unit === 'kg' && quantity < 1) return { value: +(quantity * 1000).toFixed(2), sub: 'g' }
  if (unit === 'litro' && quantity < 1) return { value: +(quantity * 1000).toFixed(2), sub: 'ml' }
  return { value: +quantity.toFixed(4), sub: unit === 'kg' ? 'kg' : unit === 'litro' ? 'l' : 'u' }
}

export function toBaseQty(value: number, sub: string, unit: SupplyUnit): number {
  const f = SUB_UNITS[unit].find((s) => s.value === sub)?.factor ?? 1
  return value * f
}

export function qtyLabel(quantity: number, unit: SupplyUnit): string {
  const d = displayQty(quantity, unit)
  const name = { g: 'g', kg: 'kg', ml: 'ml', l: 'l', u: d.value === 1 ? 'unidad' : 'unidades' }[d.sub] ?? d.sub
  return `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 }).format(d.value)} ${name}`
}

export const SAMPLE_MENU: { name: string; kind: 'comida' | 'bebida'; to_kitchen: boolean; products: [string, number][] }[] = [
  { name: 'Hamburguesas', kind: 'comida', to_kitchen: true, products: [['Hamburguesa clásica', 9500], ['Hamburguesa completa', 12500], ['Doble cheddar y bacon', 14800]] },
  { name: 'Pizzas', kind: 'comida', to_kitchen: true, products: [['Muzzarella', 11500], ['Napolitana', 13000], ['Fugazzeta', 12500]] },
  { name: 'Picadas', kind: 'comida', to_kitchen: true, products: [['Picada para 2', 18000], ['Papas fritas', 6500], ['Papas con cheddar', 8500]] },
  { name: 'Cervezas', kind: 'bebida', to_kitchen: false, products: [['Pinta rubia', 4200], ['Pinta IPA', 4500], ['Porrón', 5000]] },
  { name: 'Tragos', kind: 'bebida', to_kitchen: false, products: [['Fernet con coca', 6500], ['Gin tonic', 7500], ['Aperol spritz', 7800]] },
  { name: 'Gaseosas', kind: 'bebida', to_kitchen: false, products: [['Coca-Cola 500 ml', 2800], ['Agua sin gas', 2000], ['Agua con gas', 2000]] },
]
