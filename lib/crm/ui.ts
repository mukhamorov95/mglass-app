// Классы CRM по утверждённому макету (артефакт «CRM розницы — макет для утверждения»).
// Один источник для кнопок, чипов и бейджей состояний — чтобы красный был одним красным.

export const BTN = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#e4e4e0] bg-white px-2.5 text-[13px] text-[#111110] hover:bg-[#fafaf8] disabled:opacity-40'
export const BTN_PRI = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#111110] bg-[#111110] px-2.5 text-[13px] text-white hover:bg-[#2b2b29] disabled:opacity-40'
export const BTN_GHOST = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] text-[#5f5f5a] hover:bg-[#f5f5f3] hover:text-[#111110] disabled:opacity-40'
export const BTN_SM = 'h-6 px-2 text-[12px]'

export const PANEL = 'rounded-lg border border-[#e4e4e0] bg-white'
export const SECT = 'text-[11px] font-semibold uppercase tracking-[.4px] text-[#9a9a95]'

export type Tone = 'red' | 'amber' | 'green' | 'neutral' | 'new'
export const TONE_BG: Record<Tone, string> = {
  red: 'bg-[#fdecea] text-[#b42318]',
  amber: 'bg-[#fdf3e1] text-[#a15c07]',
  green: 'bg-[#e8f4ec] text-[#1f7a3f]',
  neutral: 'bg-[#f5f5f3] text-[#5f5f5a]',
  new: 'bg-[#111110] text-white',
}
export const TAG = 'whitespace-nowrap rounded px-1.5 text-[11px] leading-[18px]'
