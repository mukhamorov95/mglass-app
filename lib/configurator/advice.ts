import { doorKg } from '@/lib/configurator/hinges'

// Подсказки клиенту в конфигураторе: что конструкции нужно при выбранных размерах и почему.
// Задача (владелец 08.12.2026): клиент сам видит, зачем доплата, а не менеджер навязывает
// «третью петлю». Модуль чистый — без базы и без цен; цену опции подставляет вызывающий
// как разницу двух смет.

export type AdviceInput = {
  doors: { w: number; h: number }[]  // двери на петлях, мм (стекло)
  thickness: number                  // мм
  kgPer2: number | null              // паспорт выбранной петли: кг на две петли; null — паспорта нет
  hingesPerDoor: number              // сколько петель стоит сейчас на двери
  height: number                     // высота изделия, мм
  fixedWidths?: number[]             // ширины неподвижных стёкол, мм
  swingDoorWidths?: number[]         // ширины распашных дверей, мм (проход)
}

export type AdviceKind = 'hinge-required' | 'hinge-advised' | 'hinge-extra' | 'hinge-ok'
  | 'door-wide' | 'door-narrow' | 'fixed-narrow' | 'long-seal' | 'low-height'

export type Advice = {
  kind: AdviceKind
  level: 'warn' | 'ok'
  title: string
  text: string
  action?: { hingesPerDoor: number; label: string }   // что включить кнопкой; цену даёт вызывающий
}

export const HINGE_ADVISE_SHARE = 0.85   // с 85% паспорта пары советуем третью петлю
export const HANDLE_KG = 0.5
export const SEAL_SHORT_MM = 2200        // уплотнители 2,2 м; выше — 2,5 м
export const DOOR_WIDE_MM = 850
export const DOOR_NARROW_MM = 600
export const FIXED_NARROW_MM = 200
export const LOW_HEIGHT_MM = 2000

const kgText = (kg: number) => kg.toFixed(1).replace('.', ',')

export function heaviestDoorKg(doors: AdviceInput['doors'], thickness: number): number {
  return doors.reduce((m, d) => Math.max(m, doorKg(d.w / 1000, d.h / 1000, thickness) + HANDLE_KG), 0)
}

export function showerAdvice(a: AdviceInput): Advice[] {
  const out: Advice[] = []
  if (a.doors.length && a.kgPer2 && a.kgPer2 > 0) {
    const kg = heaviestDoorKg(a.doors, a.thickness)
    const share = kg / a.kgPer2
    if (share > 1) {
      out.push({ kind: 'hinge-required', level: 'warn', title: 'Нужна третья петля',
        text: `Дверь весит около ${kgText(kg)} кг, а пара петель держит до ${a.kgPer2} кг по паспорту производителя. С двумя петлями дверь начнёт провисать и перестанет нормально закрываться, поэтому третья петля уже в цене.` })
    } else if (share > HINGE_ADVISE_SHARE && a.hingesPerDoor < 3) {
      out.push({ kind: 'hinge-advised', level: 'warn', title: 'Рекомендуем третью петлю',
        text: `Дверь весит около ${kgText(kg)} кг, это ${Math.round(share * 100)}% от того, что держит пара петель. Работать будет, но со временем дверь может просесть. Третья петля снимает нагрузку.`,
        action: { hingesPerDoor: 3, label: 'Добавить третью петлю' } })
    } else if (share <= HINGE_ADVISE_SHARE && a.hingesPerDoor >= 3) {
      out.push({ kind: 'hinge-extra', level: 'ok', title: 'Третья петля здесь не обязательна',
        text: `Дверь лёгкая, около ${kgText(kg)} кг, двух петель хватает с запасом.`,
        action: { hingesPerDoor: 2, label: 'Оставить две петли' } })
    } else {
      out.push({ kind: 'hinge-ok', level: 'ok', title: 'Петель хватает',
        text: `Дверь весит около ${kgText(kg)} кг, ${a.hingesPerDoor >= 3 ? 'три петли' : 'две петли'} держат её с запасом.` })
    }
  }
  const swing = a.swingDoorWidths ?? []
  if (swing.some(w => w > DOOR_WIDE_MM)) out.push({ kind: 'door-wide', level: 'warn', title: 'Широкая дверь',
    text: `Дверь шире ${DOOR_WIDE_MM} мм тяжелее и открывается на большую часть ванной. Удобная ширина 600–800 мм.` })
  if (swing.some(w => w < DOOR_NARROW_MM)) out.push({ kind: 'door-narrow', level: 'warn', title: 'Узкий проход',
    text: `В проход уже ${DOOR_NARROW_MM} мм придётся заходить боком. Рекомендуем дверь от ${DOOR_NARROW_MM} мм.` })
  const narrow = (a.fixedWidths ?? []).filter(w => w > 0 && w < FIXED_NARROW_MM)
  if (narrow.length) out.push({ kind: 'fixed-narrow', level: 'warn', title: 'Узкие неподвижные стёкла',
    text: `Неподвижное стекло получается ${Math.round(Math.min(...narrow))} мм. Уже ${FIXED_NARROW_MM} мм его сложно надёжно закрепить, лучше уменьшить дверь.` })
  if (a.doors.some(d => d.h > SEAL_SHORT_MM)) out.push({ kind: 'long-seal', level: 'ok', title: 'Высокая дверь: длинные уплотнители',
    text: 'Дверь выше 2 200 мм, ей нужны уплотнители длиной 2,5 м вместо 2,2 м.' })
  if (a.height > 0 && a.height < LOW_HEIGHT_MM) out.push({ kind: 'low-height', level: 'warn', title: 'Низкие стёкла',
    text: `При высоте ниже ${LOW_HEIGHT_MM} мм брызги от тропического душа могут перелетать через верх. Обычно делают 2 000–2 200 мм.` })
  return out
}
