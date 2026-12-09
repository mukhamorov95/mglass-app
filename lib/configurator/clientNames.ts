import { ROLE_META, type RoleId, type KitChoices } from '@/lib/configurator/kit'

// Клиенту на сайте — понятные слова вместо названий поставщика: «Петля стекло–стекло 180°»
// вместо «Петля Европа FDP-115 …», а у премиальной линейки, где в названии один артикул
// («Dessau-135/CP»), — по роли и форме детали. Артикулы и отметку ходовых видит только менеджер.
const SHAPE_NAME: Record<string, string> = {
  'hinge-glass': 'Петля стекло–стекло',
  'hinge-wall': 'Петля стена–стекло',
  'handle-knob': 'Ручка-кноб',
  'handle-bar': 'Ручка-скоба',
  'handle-inset': 'Ручка врезная',
  'roller': 'Ролик',
}

export function clientItemName(role: RoleId, shape: string | undefined, raw: string): string {
  const t = raw.toLowerCase()
  const base = (shape && SHAPE_NAME[shape] && /^(hinge|handle|roller)/.test(role)) ? SHAPE_NAME[shape] : (ROLE_META[role]?.label ?? 'Деталь')
  const angle = role === 'hinge' ? raw.match(/(\d{2,3})\s*°/)?.[1] : undefined
  const color = /прозрач|crystal/.test(t) ? 'прозрачный' : /ч[её]рн|black/.test(t) ? 'чёрный' : /gold|золот/.test(t) ? 'золото' : null
  return [base + (angle ? ` ${angle}°` : ''), role.startsWith('seal') ? color : null].filter(Boolean).join(', ')
}

// Публичный ответ /api/configurator/options: имена — клиентские, одинаковые внутри роли
// различаются номером варианта, чтобы кнопки выбора не сливались.
export function toClientChoices(c: KitChoices): KitChoices {
  return {
    ...c,
    variants: c.variants.map(v => {
      const names = v.options.map(o => clientItemName(v.role, o.shape, o.name))
      const seen = new Map<string, number>()
      return {
        ...v,
        options: v.options.map((o, i) => {
          const dup = names.filter(n => n === names[i]).length > 1
          const k = (seen.get(names[i]) ?? 0) + 1
          seen.set(names[i], k)
          return { ...o, name: dup ? `${names[i]} · вариант ${k}` : names[i] }
        }),
      }
    }),
    forms: c.forms.map(f => ({ ...f, name: clientItemName(f.role, f.shape, f.name) })),
  }
}
