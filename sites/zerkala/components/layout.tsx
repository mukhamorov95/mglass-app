import Link from "next/link";
import { landingsByCluster } from "@/content/landings";
import { outbound } from "@/lib/outbound";
import { SITE } from "@/lib/site";
import { MenuCloser } from "./MenuCloser";
import { MESSENGERS, MessengerGlyph, MessengerLinks, PhoneGlyph } from "./Messengers";
import { Container } from "./ui";

// Душевые делаем на соседнем сайте; ссылка с метками, клик считает цель Метрики out_mglass_pro.
const SHOWERS = "https://mglass.pro/";

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label={`${SITE.brand} — зеркала на заказ, на главную`}>
      <span aria-hidden="true" className="relative block h-8 w-6 rounded-full border-2 border-ink">
        <span className="absolute inset-1 rounded-full bg-gradient-to-br from-white via-brass-soft to-brass/40" />
      </span>
      <span className="leading-tight">
        <span className="block text-base font-bold tracking-tight">{SITE.brand}</span>
        <span className="block text-[11px] text-muted">зеркала на заказ</span>
      </span>
    </Link>
  );
}

// Полоса над шапкой: позвонить или написать — с любой страницы, не листая до формы. Живёт внутри
// липкой шапки, поэтому при прокрутке остаётся на экране. На телефоне — телефон и круглые значки.
// На планшете меню свёрнуто в «гамбургер»: развёрнутое не помещалось в 768 px.
function ContactStrip() {
  return (
    <div className="bg-ink text-white">
      <Container className="flex h-11 items-center justify-between gap-4 md:h-10">
        <span className="hidden truncate text-[13px] text-white/60 md:block">{SITE.serviceArea}</span>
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
  const clusters = landingsByCluster();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
      <MenuCloser />
      <ContactStrip />
      <Container className="flex h-16 items-center justify-between gap-4">
        <Logo />
        <nav aria-label="Основное меню" className="hidden items-center text-sm font-medium lg:flex lg:gap-5 lg:whitespace-nowrap xl:gap-6">
          <details className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-brass">
              Каталог
              <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" className="transition-transform group-open:rotate-180">
                <path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </summary>
            <div className="absolute left-1/2 top-9 grid w-[640px] -translate-x-1/2 grid-cols-3 gap-6 rounded-2xl border border-line bg-card p-6 shadow-xl">
              {clusters.map((c) => (
                <div key={c.key}>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{c.title}</div>
                  <ul className="space-y-1.5">
                    {c.items.map((l) => (
                      <li key={l.slug}>
                        <Link href={`/${l.slug}`} className="hover:text-brass">
                          {l.navLabel}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
          <Link href="/zerkala-s-podsvetkoj" className="hover:text-brass">С подсветкой</Link>
          <Link href="/zerkala-v-vannuyu" className="hover:text-brass">В ванную</Link>
          <Link href="/vopros" className="hover:text-brass">Вопросы</Link>
          <Link href="/otzyvy" className="hover:text-brass">Отзывы</Link>
          <Link href="/raboty" className="hover:text-brass">Работы</Link>
          <Link href="/kontakty" className="hover:text-brass">Контакты</Link>
          <a href={outbound(SHOWERS, "shapka", "desktop")} target="_blank" rel="noopener" className="hidden font-semibold text-brass hover:text-ink lg:inline">
            Душевые ↗
          </a>
        </nav>
        <div className="flex items-center gap-3">
          <a href="#zayavka" className="hidden min-h-10 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-black sm:inline-flex">
            Рассчитать
          </a>
          <details className="group lg:hidden">
            <summary aria-label="Открыть меню" className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full border border-line">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
                <path d="M2 5h14M2 9h14M2 13h14" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </summary>
            <div className="absolute inset-x-0 top-full max-h-[calc(100vh-7rem)] overflow-y-auto border-b md:max-h-[calc(100vh-6.5rem)] border-line bg-paper px-4 pb-8 pt-4 shadow-lg">
              <a href={outbound(SHOWERS, "shapka", "mobile")} target="_blank" rel="noopener" className="mb-1 flex items-center justify-between rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                <span>Душевые и шторки на ванну</span>
                <span className="whitespace-nowrap pl-3 font-semibold text-brass">mglass.pro ↗</span>
              </a>
              {clusters.map((c) => (
                <div key={c.key} className="border-b border-line py-3">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{c.title}</div>
                  <div className="flex flex-wrap gap-2">
                    {c.items.map((l) => (
                      <Link key={l.slug} href={`/${l.slug}`} className="rounded-full border border-line bg-card px-3 py-1.5 text-sm">
                        {l.navLabel}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
              <div className="flex flex-col gap-3 pt-4 text-base font-medium">
                <Link href="/vopros">Вопросы</Link>
                <Link href="/otzyvy">Отзывы</Link>
                <Link href="/raboty">Наши работы</Link>
                <Link href="/kontakty">Контакты</Link>
                <a href={SITE.phone.href} data-place="menu" className="font-semibold">{SITE.phone.display}</a>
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
  const clusters = landingsByCluster();
  const year = new Date(SITE.contentUpdated).getFullYear();
  return (
    <footer className="mt-20 border-t border-line bg-card pb-20 md:pb-0">
      <Container className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Logo />
          <p className="mt-4 text-sm text-muted">
            Зеркала на заказ по вашим размерам. {SITE.serviceArea}; {SITE.shipping.toLowerCase()}.
          </p>
          <a href={SITE.phone.href} className="mt-4 block text-lg font-semibold">
            {SITE.phone.display}
          </a>
          <MessengerLinks place="footer" className="mt-3" />
          <p className="mt-3 text-sm text-muted">{SITE.address.full}</p>
        </div>
        {clusters.slice(0, 3).map((c) => (
          <div key={c.key}>
            <div className="mb-3 text-sm font-semibold">{c.title}</div>
            <ul className="space-y-2 text-sm text-muted">
              {c.items.map((l) => (
                <li key={l.slug}>
                  <Link href={`/${l.slug}`} className="hover:text-ink">{l.h1}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
      <Container className="flex flex-col gap-3 border-t border-line py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
        <div>
          © {SITE.foundedYear}–{year} {SITE.brand}. {SITE.legalName}, ИНН {SITE.inn}, ОГРНИП {SITE.ogrnip}
        </div>
        <div className="flex flex-wrap gap-4">
          {clusters.slice(3).flatMap((c) => c.items).map((l) => (
            <Link key={l.slug} href={`/${l.slug}`} className="hover:text-ink">{l.navLabel}</Link>
          ))}
          <Link href="/vopros" className="hover:text-ink">Вопросы</Link>
          <Link href="/otzyvy" className="hover:text-ink">Отзывы</Link>
          <Link href="/raboty" className="hover:text-ink">Работы</Link>
          <Link href="/kontakty" className="hover:text-ink">Контакты</Link>
          <Link href="/politika-konfidencialnosti" className="hover:text-ink">Политика конфиденциальности</Link>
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
      {/* С виджетом кнопка открывает его форму «Перезвоните мне» (как в демо, одобренном 09.12); не загрузился — ведёт к заявке */}
      <a href="#zayavka" data-mg-callback={SITE.contactWidget ? "" : undefined} className="flex min-h-12 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white">
        {SITE.contactWidget ? "Перезвоните" : "Рассчитать"}
      </a>
    </div>
  );
}
