import Link from "next/link";
import { KIND_LINKS, TOPIC_LINKS } from "@/content/landings";
import { SITE } from "@/lib/site";
import { MenuCloser } from "./MenuCloser";
import { MESSENGERS, MessengerGlyph, MessengerLinks, PhoneGlyph } from "./Messengers";
import { Container } from "./ui";

// Тот же каркас, что у сайта зеркал (sites/zerkala/components/layout.tsx): полоса с телефоном
// и мессенджерами в липкой шапке, меню на <details> без JS, нижняя панель на телефоне.

// Виды душевых — выпадающим списком: каждый вид — своя страница (STRUCTURE_PRO_PEREGORODKI.md, §2, «Меню»).
const NAV = [
  { href: "/ceny", label: "Цены" },
  { href: "/3d-proekt", label: "3D-проект" },
  { href: "/montazh", label: "Монтаж" },
  { href: "/raboty", label: "Работы" },
  { href: "/otzyvy", label: "Отзывы" },
  { href: "/vopros", label: "Вопросы" },
  { href: "/kontakty", label: "Контакты" },
];

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label={`${SITE.brand} — душевые перегородки на заказ, на главную`}>
      <span aria-hidden="true" className="relative block h-8 w-7 rounded-md border-2 border-ink">
        <span className="absolute inset-y-1 left-1 right-2.5 rounded-sm bg-gradient-to-br from-white via-brass-soft to-brass/40" />
        <span className="absolute inset-y-1 right-1 w-1 rounded-sm bg-brass/50" />
      </span>
      <span className="leading-tight">
        <span className="block text-base font-bold tracking-tight">{SITE.brand}</span>
        <span className="block text-[11px] text-muted">душевые перегородки</span>
      </span>
    </Link>
  );
}

function ContactStrip() {
  return (
    <div className="bg-ink text-white">
      <Container className="flex h-11 items-center justify-between gap-4 md:h-10">
        <span className="hidden truncate text-[13px] text-white/60 md:block">
          Изготавливаем и устанавливаем душевые перегородки в Москве и МО с {SITE.foundedYear} г.
        </span>
        <div className="flex w-full items-center justify-between gap-2 md:w-auto md:justify-end">
          <a
            href={SITE.phone.href}
            data-place="strip"
            className="-ml-3 inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition hover:bg-white/10 active:bg-white/15 md:ml-0 md:min-h-8"
          >
            <PhoneGlyph className="h-3.5 w-3.5" />
            {SITE.phone.display}
          </a>
          {MESSENGERS.length > 0 && (
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="mx-1 hidden h-4 w-px bg-white/20 md:block" />
              <span className="hidden text-[13px] text-white/60 lg:inline">Написать:</span>
              <MessengerLinks place="strip" tone="dark" size="strip" />
            </div>
          )}
        </div>
      </Container>
    </div>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
      <MenuCloser />
      <ContactStrip />
      <Container className="flex h-16 items-center justify-between gap-4">
        <Logo />
        <nav aria-label="Основное меню" className="hidden items-center text-sm font-medium lg:flex lg:gap-5 lg:whitespace-nowrap xl:gap-6">
          <details className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-brass">
              Виды душевых
              <span aria-hidden="true" className="text-xs transition-transform group-open:rotate-180">▾</span>
            </summary>
            <div className="absolute left-0 top-full mt-3 w-72 rounded-2xl border border-line bg-paper p-2 shadow-lg">
              {KIND_LINKS.map((k) => (
                <Link key={k.href} href={k.href} className="block rounded-xl px-3 py-2 hover:bg-card">
                  <span className="block font-semibold">{k.label}</span>
                  <span className="block whitespace-normal text-xs font-normal text-muted">{k.text}</span>
                </Link>
              ))}
            </div>
          </details>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="hover:text-brass">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <a href="#zayavka" className="hidden min-h-10 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-black sm:inline-flex">
            Рассчитать стоимость
          </a>
          <details className="group lg:hidden">
            <summary aria-label="Открыть меню" className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full border border-line">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
                <path d="M2 5h14M2 9h14M2 13h14" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </summary>
            <div className="absolute inset-x-0 top-full max-h-[calc(100vh-7rem)] overflow-y-auto border-b border-line bg-paper px-4 pb-8 pt-4 shadow-lg md:max-h-[calc(100vh-6.5rem)]">
              <div className="flex flex-col gap-3 text-base font-medium">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">Виды душевых</div>
                {KIND_LINKS.map((k) => (
                  <Link key={k.href} href={k.href}>
                    {k.label}
                  </Link>
                ))}
                <div className="mt-2 text-xs font-semibold uppercase tracking-wider text-muted">Компания</div>
                {NAV.map((n) => (
                  <Link key={n.href} href={n.href}>
                    {n.label}
                  </Link>
                ))}
                <a href={SITE.phone.href} data-place="menu" className="font-semibold">
                  {SITE.phone.display}
                </a>
                <MessengerLinks place="menu" />
              </div>
            </div>
          </details>
        </div>
      </Container>
    </header>
  );
}

export function Footer() {
  const year = new Date(SITE.contentUpdated).getFullYear();
  return (
    <footer className="mt-20 border-t border-line bg-card pb-20 md:pb-0">
      <Container className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <Logo />
          <p className="mt-4 text-sm text-muted">Работаем на совесть и относимся ко всем по-человечески.</p>
          <a href={SITE.phone.href} data-place="footer" className="mt-4 block text-lg font-semibold">
            {SITE.phone.display}
          </a>
          <MessengerLinks place="footer" className="mt-3" />
        </div>
        <div className="text-sm text-muted">
          <div className="mb-3 font-semibold text-ink">Контакты</div>
          <p>{SITE.address.full}</p>
          <p className="mt-2">{SITE.hours}</p>
          <p className="mt-2">
            <a href={`mailto:${SITE.email}`} className="hover:text-ink">{SITE.email}</a>
          </p>
        </div>
        <div className="text-sm text-muted">
          <div className="mb-3 font-semibold text-ink">Душевые на заказ</div>
          <ul className="space-y-2">
            <li><Link href="/" className="hover:text-ink">Стеклянные душевые перегородки</Link></li>
            {KIND_LINKS.map((k) => (
              <li key={k.href}><Link href={k.href} className="hover:text-ink">{k.label}</Link></li>
            ))}
            {TOPIC_LINKS.map((k) => (
              <li key={k.href}><Link href={k.href} className="hover:text-ink">{k.label}</Link></li>
            ))}
            <li>
              <a href={SITE.mirrorsUrl} target="_blank" rel="noopener" className="hover:text-ink">
                Зеркала на заказ в Москве ↗
              </a>
            </li>
          </ul>
        </div>
      </Container>
      <Container className="flex flex-col gap-3 border-t border-line py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
        <div>
          © {SITE.foundedYear}–{year} {SITE.brand}. {SITE.legalName}, ИНН {SITE.inn}, ОГРНИП {SITE.ogrnip}
        </div>
        <div className="flex flex-wrap gap-4">
          <Link href="/kontakty" className="hover:text-ink">Контакты</Link>
          <Link href="/policy" className="hover:text-ink">Политика конфиденциальности</Link>
        </div>
      </Container>
    </footer>
  );
}

export function MobileActionBar() {
  return (
    <div className={`fixed inset-x-0 bottom-0 z-30 grid gap-2 border-t border-line bg-paper/95 p-3 backdrop-blur md:hidden ${MESSENGERS.length ? "grid-cols-3" : "grid-cols-2"}`}>
      <a href={SITE.phone.href} data-place="mobile-bar" className="flex min-h-12 items-center justify-center rounded-full border border-line bg-card text-sm font-semibold">
        Позвонить
      </a>
      {MESSENGERS.length > 0 && (
        <details className="group relative">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center rounded-full border border-line bg-card text-sm font-semibold">
            Написать
          </summary>
          <div className="absolute bottom-full left-1/2 mb-2 flex w-48 -translate-x-1/2 flex-col gap-1 rounded-2xl border border-line bg-paper p-2 shadow-lg">
            {MESSENGERS.map((m) => (
              <a key={m.key} href={m.href} target="_blank" rel="noopener" data-place="mobile-bar" className="flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold hover:bg-card">
                <MessengerGlyph m={m} className="h-5 w-5" />
                {m.label}
              </a>
            ))}
          </div>
        </details>
      )}
      <a href="/#zayavka" data-mg-callback="" className="flex min-h-12 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white">
        Перезвоните
      </a>
    </div>
  );
}
