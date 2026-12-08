import { EASE, themeVars, type Theme } from '@/lib/design/tokens'
import { IconX, Spark } from './icons'

// Дизайн-система M-Glass OS, вариант B+C «Стекло + Интеллект» (владелец 08.12.2026: «B и C смешай»).
// От B — стеклянные поверхности и плитки-фильтры как в «Напоминаниях»; от C — слой ИИ (градиент, Spark, панель).
// Цвета — только через --mg-* из lib/design/tokens.ts, поэтому светлая и тёмная тема бесплатно.
// Правило честности: всё, что ещё не подключено, получает метку <Proto/> и не нажимается.

export * from './icons'

export const AI_GRADIENT = 'linear-gradient(90deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3),var(--mg-ai4))'
export type Tone = 'red' | 'orange' | 'green' | 'blue' | 'plain' | 'ai'
const TONE: Record<Tone, string> = { red: 'var(--mg-red)', orange: 'var(--mg-orange)', green: 'var(--mg-green)', blue: 'var(--mg-blue)', plain: 'var(--mg-label2)', ai: 'var(--mg-ai1)' }
export const toneColor = (t: Tone) => TONE[t]
const tint = (c: string, p = 12) => `color-mix(in srgb, ${c} ${p}%, transparent)`

/** Корень темы: переменные, шрифт, анимации, полоса прокрутки. Всё внутри берёт цвета отсюда. */
export function MgRoot({ theme, className = '', children }: { theme: Theme; className?: string; children: React.ReactNode }) {
  return (
    <div style={themeVars(theme)} data-mg-theme={theme} className={`bg-[var(--mg-bg)] text-[13px] text-[var(--mg-label)] antialiased [&_button:not(:disabled)]:cursor-pointer ${className}`}>
      <style>{`.mg-scroll{scrollbar-width:thin}@keyframes mgSlide{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}@keyframes mgFade{from{opacity:0}to{opacity:1}}@keyframes mgUp{from{transform:translateY(12px);opacity:0}to{transform:none;opacity:1}}`}</style>
      {children}
    </div>
  )
}

/** Метка «прототип» у неподключённого. */
export const Proto = ({ children = 'прототип' }: { children?: React.ReactNode }) => <span className="rounded-full bg-[var(--mg-fill2)] px-2 py-px text-[10px] font-normal text-[var(--mg-label2)]">{children}</span>

type BtnKind = 'primary' | 'secondary' | 'ghost' | 'danger'
const BTN: Record<BtnKind, string> = {
  primary: 'bg-[var(--mg-tint)] text-[var(--mg-onTint)] hover:opacity-90',
  secondary: 'bg-[var(--mg-fill2)] text-[var(--mg-label)] hover:bg-[var(--mg-fill)]',
  ghost: 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]',
  danger: 'border border-[color-mix(in_srgb,var(--mg-red)_35%,transparent)] text-[var(--mg-red)] hover:bg-[var(--mg-redBg)]',
}
/** Кнопка: 32 px (m) или 28 px (s), радиус 8. Одна главная кнопка на экран — primary. */
export function Button({ kind = 'secondary', size = 'm', className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; size?: 's' | 'm' }) {
  return <button {...p} className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] font-medium transition-[background,opacity] disabled:cursor-default disabled:opacity-45 ${size === 's' ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[13px]'} ${BTN[kind]} ${className}`} />
}
export function IconButton({ label, className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button {...p} aria-label={label} title={label} className={`grid h-7 w-7 place-items-center rounded-[7px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)] disabled:opacity-45 ${className}`} />
}

/** Кнопка ИИ: градиентная рамка. Ведёт только к настоящему ИИ или к панели с меткой «прототип». */
export function AiButton({ children, note, className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { note?: string }) {
  return (
    <button {...p} className={`flex h-9 items-center rounded-[10px] p-px ${className}`} style={{ background: AI_GRADIENT }}>
      <span className="flex h-full w-full items-center gap-2 rounded-[9px] bg-[var(--mg-surface)] px-2.5 text-[13px] font-medium"><Spark s={14} />{children}{note && <span className="ml-auto text-[10px] font-normal text-[var(--mg-label3)]">{note}</span>}</span>
    </button>
  )
}
export function AiOrb({ s = 56 }: { s?: number }) {
  return <span className="grid place-items-center rounded-full" style={{ width: s, height: s, background: 'conic-gradient(from 0deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3),var(--mg-ai4),var(--mg-ai1))' }}><span className="grid place-items-center rounded-full bg-[var(--mg-surface)]" style={{ width: s - 4, height: s - 4 }}><Spark s={Math.round(s * 0.4)} /></span></span>
}

/** Бейдж состояния: точка + слово. Цвет никогда не единственный носитель смысла. */
export function Badge({ tone = 'plain', dot = true, children }: { tone?: Tone; dot?: boolean; children: React.ReactNode }) {
  const c = TONE[tone]
  return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ color: c, background: tint(c) }}>{dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />}{children}</span>
}
/** Чип: метка, тег, право («можно сам» — green, «только с вашего да» — red). */
export function Chip({ tone, children }: { tone?: Tone; children: React.ReactNode }) {
  const c = tone ? TONE[tone] : null
  return <span className="inline-flex rounded-[5px] px-1.5 py-px text-[11px]" style={{ background: c ? tint(c) : 'var(--mg-fill2)', color: c ?? 'var(--mg-label2)' }}>{children}</span>
}
export const Dot = ({ tone = 'plain' }: { tone?: Tone }) => <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[tone] }} />

export const initials = (n: string | null) => (n ?? '—').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '—'
export function Avatar({ name, size = 20, strong }: { name: string | null; size?: number; strong?: boolean }) {
  return <span className={`grid shrink-0 place-items-center rounded-full font-semibold ${strong ? 'bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'bg-[var(--mg-fill)] text-[var(--mg-label2)]'}`} style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)) }}>{initials(name)}</span>
}
export function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange?: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={disabled || !onChange} onClick={() => onChange?.(!on)} className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors disabled:opacity-60 ${on ? 'bg-[var(--mg-green)]' : 'bg-[var(--mg-fill)]'}`}>
      <span className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,.15)]" style={{ left: on ? 22 : 2, transition: `left .25s ${EASE}` }} />
    </button>
  )
}

/** Поверхность: карточка, панель, плитка. Радиус 16, тень вместо рамки (в тёмной — без тени). */
export const CARD = 'rounded-[16px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]'
/** Стекло (от B): полупрозрачная поверхность с размытием — для хрома, плиток и панелей поверх фона. */
export const GLASS = 'rounded-[16px] border border-[var(--mg-glassBorder)] backdrop-blur-2xl backdrop-saturate-150 [background:var(--mg-glass)] shadow-[var(--mg-glassShadow)]'
export function Card({ className = '', glass, children, as: Tag = 'div' }: { className?: string; glass?: boolean; children: React.ReactNode; as?: 'div' | 'section' | 'article' }) {
  return <Tag className={`${glass ? GLASS : CARD} ${className}`}>{children}</Tag>
}
export function Panel({ title, icon, count, right, glass, className = '', children }: { title: string; icon?: React.ReactNode; count?: number; right?: React.ReactNode; glass?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <section className={`${glass ? GLASS : CARD} flex flex-col overflow-hidden ${className}`}>
      <header className="flex items-center gap-2 border-b border-[var(--mg-separator)] px-4 py-3">{icon}<h2 className="text-[14px] font-semibold">{title}</h2>{count != null && <span className="rounded-full bg-[var(--mg-fill2)] px-1.5 text-[11px] tabular-nums text-[var(--mg-label2)]">{count}</span>}<div className="flex-1" />{right}</header>
      {children}
    </section>
  )
}
/** Плитка KPI: подпись, число, откуда оно. У числа без источника плитки не бывает. */
export function Kpi({ label, value, sub, tone, icon }: { label: string; value: React.ReactNode; sub: React.ReactNode; tone?: Tone; icon?: React.ReactNode }) {
  return <div className={`${CARD} px-4 py-3`}><div className="flex items-center gap-2 text-[11px] text-[var(--mg-label2)]">{icon && <span className="grid h-6 w-6 place-items-center rounded-full text-white" style={{ background: TONE[tone ?? 'plain'] }}>{icon}</span>}{label}</div><div className="mt-1 text-[22px] font-semibold tabular-nums tracking-[-.3px]" style={{ color: tone ? TONE[tone] : undefined }}>{value}</div><div className="text-[11px] text-[var(--mg-label3)]">{sub}</div></div>
}
/** Плитка-фильтр (от B, как в «Напоминаниях»): цветной круг со значком, число, подпись. Нажатая — залита цветом. */
export function Tile({ label, count, icon, tone = 'plain', active, onClick }: { label: string; count: React.ReactNode; icon: React.ReactNode; tone?: Tone; active?: boolean; onClick?: () => void }) {
  const c = TONE[tone]
  return (
    <button onClick={onClick} disabled={!onClick} aria-pressed={active}
      className={`flex min-h-[76px] flex-col justify-between rounded-[16px] p-3 text-left transition-[transform,background] active:scale-[.98] disabled:cursor-default ${active ? '' : 'bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]'}`}
      style={active ? { background: c } : undefined}>
      <span className="flex w-full items-start justify-between">
        <span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: active ? 'rgba(255,255,255,.25)' : c, color: '#fff' }}>{icon}</span>
        <span className={`text-[24px] font-bold leading-none tabular-nums ${active ? 'text-white' : ''}`}>{count}</span>
      </span>
      <span className={`text-[13px] font-semibold ${active ? 'text-white' : 'text-[var(--mg-label2)]'}`}>{label}</span>
    </button>
  )
}
export function PageHeader({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return <header className="flex items-start gap-3"><div className="min-w-0 flex-1"><h1 className="text-[24px] font-bold tracking-[-.4px]">{title}</h1>{sub && <p className="mt-0.5 text-[13px] text-[var(--mg-label2)]">{sub}</p>}</div>{right}</header>
}
export const SectionLabel = ({ children }: { children: React.ReactNode }) => <div className="mb-0.5 mt-4 px-2 text-[11px] font-medium text-[var(--mg-label3)]">{children}</div>

/** Пункт бокового меню. Без onClick и не активный — выключен с подсказкой. */
export function NavItem({ icon, dot, label, active, count, onClick, disabledHint = 'Ещё не открывается' }: { icon?: React.ReactNode; dot?: Tone; label: string; active?: boolean; count?: number; onClick?: () => void; disabledHint?: string }) {
  const off = !onClick && !active
  return (
    <button onClick={onClick} disabled={off} title={off ? disabledHint : undefined} aria-current={active ? 'page' : undefined}
      className={`mt-0.5 flex h-7 w-full items-center gap-2 rounded-[7px] px-2 text-left text-[13px] ${active ? 'bg-[var(--mg-fill2)] font-medium' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)] disabled:cursor-default disabled:hover:bg-transparent'}`}>
      <span className="grid w-4 place-items-center">{icon ?? <Dot tone={dot} />}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null && <span className="text-[11px] tabular-nums text-[var(--mg-label3)]">{count}</span>}
    </button>
  )
}
/** Боковая колонка: стекло поверх фона. */
export function Sidebar({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <aside className={`flex w-[232px] shrink-0 flex-col border-r border-[var(--mg-separator)] px-2.5 pb-3 pt-3 backdrop-blur-xl [background:var(--mg-glass)] ${className}`}>{children}</aside>
}

export function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: React.ReactNode; aria?: string }[] }) {
  return (
    <span className="inline-flex rounded-full border border-[var(--mg-glassBorder)] p-[2px] backdrop-blur-xl [background:var(--mg-glass)] shadow-[var(--mg-shadowCard)]">
      {items.map(x => <button key={x.id} onClick={() => onChange(x.id)} aria-pressed={value === x.id} aria-label={x.aria} className={`flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] ${value === x.id ? 'bg-[var(--mg-surface)] font-medium shadow-[0_1px_3px_rgba(0,0,0,.12)]' : 'text-[var(--mg-label2)]'}`}>{x.label}</button>)}
    </span>
  )
}

/** Шторка справа: запись, агент, ИИ. Закрывается фоном и крестиком; Escape — на стороне экрана. */
export function Drawer({ title, sub, lead, right, footer, width = 460, scrim = true, onClose, children }: { title: React.ReactNode; sub?: React.ReactNode; lead?: React.ReactNode; right?: React.ReactNode; footer?: React.ReactNode; width?: number; scrim?: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className={`absolute inset-0 z-30 ${scrim ? '' : 'pointer-events-none'}`}>
      {scrim && <div onClick={onClose} className="absolute inset-0 bg-[var(--mg-scrim)]" style={{ animation: 'mgFade .2s' }} />}
      <aside role="dialog" aria-label={typeof title === 'string' ? title : undefined} className="pointer-events-auto absolute bottom-3 right-3 top-3 flex max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[16px] border border-[var(--mg-glassBorder)] bg-[var(--mg-bg)] shadow-[var(--mg-shadowSheet)]" style={{ width, animation: `mgSlide .35s ${EASE}` }}>
        <header className="flex items-center gap-2.5 border-b border-[var(--mg-separator)] px-4 py-3">
          {lead}
          <div className="min-w-0"><div className="truncate text-[15px] font-semibold">{title}</div>{sub && <div className="truncate text-[12px] text-[var(--mg-label2)]">{sub}</div>}</div>
          <div className="flex-1" />{right}
          <IconButton label="Закрыть" onClick={onClose}><IconX /></IconButton>
        </header>
        <div className="mg-scroll flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer && <footer className="flex items-center gap-2 border-t border-[var(--mg-separator)] px-4 py-3">{footer}</footer>}
      </aside>
    </div>
  )
}

/** Лента событий: точка по уровню, текст, когда. */
export function Timeline({ items }: { items: { id: string | number; tone?: Tone; text: React.ReactNode; when: React.ReactNode }[] }) {
  return (
    <ol className="relative ml-1.5 border-l border-[var(--mg-separator)]">
      {items.map(x => (
        <li key={x.id} className="relative pb-2.5 pl-3.5">
          <span className="absolute -left-[4px] top-1.5 h-[7px] w-[7px] rounded-full" style={{ background: TONE[x.tone ?? 'plain'] }} />
          <div className="line-clamp-3">{x.text}</div>
          <div className="text-[11px] text-[var(--mg-label3)]">{x.when}</div>
        </li>
      ))}
    </ol>
  )
}

/** Загрузка той же формы, что данные: экран не прыгает. */
export function Skeleton({ w = '100%', h = 12, r = 6 }: { w?: number | string; h?: number; r?: number }) {
  return <span aria-hidden className="block animate-pulse bg-[var(--mg-fill2)]" style={{ width: w, height: h, borderRadius: r }} />
}
/** Ошибка одной строкой и «Повторить» без перезагрузки. */
export function LoadFail({ reason, onRetry }: { reason: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[10px] bg-[var(--mg-redBg)] px-3 py-2 text-[13px] text-[var(--mg-red)]">
      <span className="min-w-0 flex-1">Не загрузилось: {reason}</span>
      {onRetry && <Button size="s" kind="danger" onClick={onRetry}>Повторить</Button>}
    </div>
  )
}
export function Empty({ title, sub }: { title: string; sub?: string }) {
  return <div className="rounded-[12px] border border-dashed border-[var(--mg-separator)] px-4 py-6 text-center"><div className="text-[13px] font-medium text-[var(--mg-label2)]">{title}</div>{sub && <div className="mt-0.5 text-[12px] text-[var(--mg-label3)]">{sub}</div>}</div>
}
