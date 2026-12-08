// Классы CRM по утверждённому макету (артефакт «CRM розницы — макет для утверждения»).
// Один источник для кнопок, чипов и бейджей состояний — чтобы красный был одним красным.

export const BTN = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 text-[13px] text-[var(--mg-label)] hover:bg-[var(--mg-fill2)] disabled:opacity-40'
export const BTN_PRI = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--mg-tint)] bg-[var(--mg-tint)] px-2.5 text-[13px] text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40'
export const BTN_GHOST = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-[13px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)] hover:text-[var(--mg-label)] disabled:opacity-40'
export const BTN_SM = 'h-6 px-2 text-[12px]'

export const PANEL = 'rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]'
export const SECT = 'text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]'

export type Tone = 'red' | 'amber' | 'green' | 'neutral' | 'new'
export const TONE_BG: Record<Tone, string> = {
  red: 'bg-[var(--mg-redBg)] text-[var(--mg-red)]',
  amber: 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]',
  green: 'bg-[var(--mg-greenBg)] text-[var(--mg-green)]',
  neutral: 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]',
  new: 'bg-[var(--mg-tint)] text-[var(--mg-onTint)]',
}
export const TAG = 'whitespace-nowrap rounded px-1.5 text-[11px] leading-[18px]'
