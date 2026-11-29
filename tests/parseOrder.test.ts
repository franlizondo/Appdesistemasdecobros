import { describe, expect, it } from 'vitest'
import { parseOrderText } from '../src/lib/parseOrder'
import { normalizeArPhone, waLink } from '../src/lib/whatsapp'

const menu = [
  'Hamburguesa clásica', 'Hamburguesa completa', 'Doble cheddar y bacon', 'Muzzarella', 'Napolitana', 'Fugazzeta',
  'Picada para 2', 'Papas fritas', 'Papas con cheddar', 'Pinta IPA', 'Porrón Stella', 'Fernet con coca', 'Coca-Cola 500 ml',
  'Agua sin gas', 'Agua con gas',
].map((name, i) => ({ id: `p${i}`, name }))

const parse = (t: string) => parseOrderText(t, menu)
const simple = (t: string) => parse(t).lines.map((l) => `${l.quantity} ${l.name}${l.notes ? ` (${l.notes})` : ''}`)

describe('leer pedidos de WhatsApp', () => {
  it('mensaje típico', () => {
    expect(simple('Hola! quiero 2 hamburguesas completas sin cebolla y una coca')).toEqual([
      '2 Hamburguesa completa (Sin cebolla)',
      '1 Coca-Cola 500 ml',
    ])
  })
  it('lista con renglones', () => {
    const r = parse('1 muzzarella\n2 papas con cheddar\nx3 fernet')
    expect(r.lines.map((l) => [l.quantity, l.name])).toEqual([[1, 'Muzzarella'], [2, 'Papas con cheddar'], [3, 'Fernet con coca']])
  })
  it('no confunde "agua sin gas" con una nota', () => {
    expect(simple('dos aguas sin gas')).toEqual(['2 Agua sin gas'])
  })
  it('acumula repetidos y separa notas distintas', () => {
    expect(simple('1 napolitana, 1 napolitana, 1 napolitana bien cocida')).toEqual(['2 Napolitana', '1 Napolitana (Bien cocida)'])
  })
  it('lo que no reconoce queda aparte', () => {
    const r = parse('2 fugazzeta y un flan casero')
    expect(r.lines.map((l) => l.name)).toEqual(['Fugazzeta'])
    expect(r.unknown).toEqual(['un flan casero'])
  })
  it('ignora saludos', () => {
    expect(parse('Hola buenas noches!\n1 pinta ipa\nGracias').unknown).toEqual([])
  })
})

describe('números de WhatsApp', () => {
  it('formato argentino', () => {
    expect(normalizeArPhone('11 2233-4455')).toBe('5491122334455')
    expect(normalizeArPhone('011 15 2233 4455')).toBe('5491122334455')
    expect(normalizeArPhone('+54 9 351 555 1234')).toBe('5493515551234')
    expect(normalizeArPhone('0351 15 555-1234')).toBe('5493515551234')
    expect(waLink('1122334455', 'Hola!')).toBe('https://wa.me/5491122334455?text=Hola!')
  })
})

import { isPreviewHost } from '../src/components/ShareOrderLink'
describe('direcciones de Vercel', () => {
  it('detecta las direcciones de prueba', () => {
    expect(isPreviewHost('appdesistemasdecobros-qsjy-git-claude-bar-mana-972930-fran-c0eb.vercel.app')).toBe(true)
    expect(isPreviewHost('appdesistemasdecobros-qsjy.vercel.app')).toBe(false)
    expect(isPreviewHost('labarra.com.ar')).toBe(false)
  })
})
