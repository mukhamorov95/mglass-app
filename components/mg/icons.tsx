// Значки M-Glass OS: линия 1.8, скругление, цвет — от текста (currentColor). Цвет ИИ — только у Spark.

export type IP = { s?: number }
export const I = ({ s = 16, children }: IP & { children: React.ReactNode }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>

export function IconList({ s }: IP) { return <I s={s}><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></I> }
export function IconBoard({ s }: IP) { return <I s={s}><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></I> }
export function IconFilter({ s }: IP) { return <I s={s}><path d="M4 6h16M7 12h10M10 18h4" /></I> }
export function IconSearch({ s }: IP) { return <I s={s}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></I> }
export function IconSun({ s = 22 }: IP) { return <I s={s}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></I> }
export function IconMoon({ s = 16 }: IP) { return <I s={s}><path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z" /></I> }
export function IconInbox({ s = 22 }: IP) { return <I s={s}><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5h13L22 12v6a2 2 0 01-2 2H4a2 2 0 01-2-2v-6z" /></I> }
export function IconAlert({ s = 14 }: IP) { return <I s={s}><path d="M12 8v5M12 16.5h.01" /><circle cx="12" cy="12" r="9" /></I> }
export function IconCal({ s = 14 }: IP) { return <I s={s}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></I> }
export function IconFlag({ s = 14 }: IP) { return <I s={s}><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></I> }
export function IconPause({ s = 14 }: IP) { return <I s={s}><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></I> }
export function IconPhone({ s = 20 }: IP) { return <I s={s}><path d="M5 3h3l2 5-2.5 1.5a11 11 0 006 6L15 13l5 2v3a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z" /></I> }
export function IconOpen({ s = 18 }: IP) { return <I s={s}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></I> }
export function IconCopy({ s = 18 }: IP) { return <I s={s}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></I> }
export function IconX({ s = 14 }: IP) { return <I s={s}><path d="M6 6l12 12M18 6L6 18" /></I> }
export function IconUser({ s }: IP) { return <I s={s}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></I> }
export function IconHome({ s }: IP) { return <I s={s}><path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6h-6v6H4a1 1 0 01-1-1z" /></I> }
export function IconRub({ s }: IP) { return <I s={s}><path d="M8 20V4h6a4 4 0 010 8H6M6 16h9" /></I> }
export function IconClock({ s }: IP) { return <I s={s}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></I> }
export function IconHash({ s }: IP) { return <I s={s}><path d="M5 9h15M4 15h15M10 3L8 21M16 3l-2 18" /></I> }
export function IconTag({ s }: IP) { return <I s={s}><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8" r="1.2" /></I> }
export function IconCheck({ s = 16 }: IP) { return <I s={s}><path d="M5 12.5l4.5 4.5L19 7.5" /></I> }
export function IconShield({ s = 16 }: IP) { return <I s={s}><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" /></I> }

// Знак ИИ: единственное место, где у значка свой цвет — градиент ai1→ai3.
export function Spark({ s = 15 }: IP) {
  return <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden><defs><linearGradient id="mgsp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--mg-ai1)" /><stop offset=".5" stopColor="var(--mg-ai2)" /><stop offset="1" stopColor="var(--mg-ai3)" /></linearGradient></defs><path fill="url(#mgsp)" d="M12 2l2.2 6.6L21 11l-6.8 2.3L12 20l-2.2-6.7L3 11l6.8-2.4z" /></svg>
}
