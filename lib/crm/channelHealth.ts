// Сторож каналов во «Входящих»: живой канал, который замолчал, — почти всегда поломка
// приёма, а не отсутствие клиентов. 07.12 так нашлось, что чаты Авито M GLASS не приходят
// с 19.11: обычно ~15 обращений в день, затем ноль 18 дней — и никто не заметил.

import { workMinutesBetween, WORK_HOURS } from '@/lib/crm/responseTimer'

export type ChannelStat = { channel: string; last_in_at: string | null; in_30d: number; in_prev_30d: number }
export type SilentChannel = { channel: string; lastInAt: string | null; perDay: number; silentWorkDays: number }

/** Канал считается живым, если в среднем даёт хотя бы столько обращений в день. */
export const MIN_PER_DAY = 3

/** Живые каналы, молчащие дольше одного рабочего дня. Редкие каналы (формы сайта) не тревожат. */
export function silentChannels(stats: ChannelStat[], now: Date): SilentChannel[] {
  const workDay = (WORK_HOURS.end - WORK_HOURS.start) * 60
  return stats
    .map(s => {
      const perDay = (Number(s.in_30d) + Number(s.in_prev_30d)) / 60
      const silent = s.last_in_at ? workMinutesBetween(new Date(s.last_in_at), now) : Infinity
      return { channel: s.channel, lastInAt: s.last_in_at, perDay, silentWorkDays: silent / workDay }
    })
    .filter(s => s.perDay >= MIN_PER_DAY && s.silentWorkDays > 1)
    .map(s => ({ ...s, perDay: Math.round(s.perDay), silentWorkDays: Math.floor(s.silentWorkDays) }))
}
