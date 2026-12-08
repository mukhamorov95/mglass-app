// M-Glass OS — дизайн-токены, вариант B+C «Стекло + Интеллект» (владелец 08.12.2026). Направление — Apple HIG:
// графитовый текст, нейтральные поверхности, цвет только у состояний. Пока токены живут
// в components/mg; раскатка на живые экраны — по маршруту docs/design/OS_DESIGN_ROUTE.md.

export type Theme = 'light' | 'dark'

type Tokens = Record<string, string>

const light: Tokens = {
  bg: '#f2f2f7', surface: '#ffffff', surface2: '#f7f7f9', elevated: '#ffffff',
  label: '#1c1c1e', label2: '#3c3c43b3', label3: '#3c3c4366', separator: '#3c3c431f', fill: '#7878801f', fill2: '#78788014',
  tint: '#1c1c1e', onTint: '#ffffff',
  red: '#d70015', redBg: '#ff3b3014', orange: '#c93400', orangeBg: '#ff950017', green: '#248a3d', greenBg: '#34c75914', blue: '#0040dd', blueBg: '#007aff12',
  glass: 'rgba(255,255,255,0.72)', glassBorder: 'rgba(255,255,255,0.6)', glassShadow: '0 8px 32px rgba(0,0,0,0.10), 0 1px 0 rgba(255,255,255,0.8) inset',
  shadowCard: '0 1px 2px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.04)', shadowSheet: '0 -8px 40px rgba(0,0,0,0.18)',
  scrim: 'rgba(0,0,0,0.28)',
  ai1: '#5e5ce6', ai2: '#bf5af2', ai3: '#ff9f0a', ai4: '#32ade6',
}

const dark: Tokens = {
  bg: '#000000', surface: '#1c1c1e', surface2: '#2c2c2e', elevated: '#2c2c2e',
  label: '#f2f2f7', label2: '#ebebf5b3', label3: '#ebebf566', separator: '#54545899', fill: '#7878805c', fill2: '#7878803d',
  tint: '#f2f2f7', onTint: '#000000',
  red: '#ff6961', redBg: '#ff453a24', orange: '#ffb340', orangeBg: '#ff9f0a24', green: '#30d158', greenBg: '#30d1581f', blue: '#409cff', blueBg: '#0a84ff24',
  glass: 'rgba(30,30,32,0.72)', glassBorder: 'rgba(255,255,255,0.10)', glassShadow: '0 8px 32px rgba(0,0,0,0.5), 0 1px 0 rgba(255,255,255,0.06) inset',
  shadowCard: 'none', shadowSheet: '0 -8px 40px rgba(0,0,0,0.6)',
  scrim: 'rgba(0,0,0,0.55)',
  ai1: '#7d7aff', ai2: '#da8fff', ai3: '#ffb340', ai4: '#70d7ff',
}

export const TOKENS: Record<Theme, Tokens> = { light, dark }

// Типографика (SF Pro на Apple-устройствах, иначе системный шрифт), отступы 4-pt, радиусы, движение.
export const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, "Segoe UI", Roboto, sans-serif'
export const TYPE = {
  largeTitle: 'text-[34px] leading-[41px] font-bold tracking-[0.37px]',
  title2: 'text-[22px] leading-[28px] font-bold tracking-[0.35px]',
  title3: 'text-[20px] leading-[25px] font-semibold tracking-[0.38px]',
  headline: 'text-[17px] leading-[22px] font-semibold tracking-[-0.41px]',
  body: 'text-[17px] leading-[22px] tracking-[-0.41px]',
  callout: 'text-[16px] leading-[21px] tracking-[-0.32px]',
  subhead: 'text-[15px] leading-[20px] tracking-[-0.24px]',
  footnote: 'text-[13px] leading-[18px] tracking-[-0.08px]',
  caption: 'text-[12px] leading-[16px]',
  caption2: 'text-[11px] leading-[13px] tracking-[0.07px]',
} as const
export const RADIUS = { s: 8, m: 12, l: 16, xl: 22, sheet: 28 } as const
export const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'

/** CSS-переменные --mg-* для корня темы. */
export function themeVars(t: Theme): React.CSSProperties {
  const o: Record<string, string> = { fontFamily: FONT }
  for (const [k, v] of Object.entries(TOKENS[t])) o[`--mg-${k}`] = v
  return o as React.CSSProperties
}
