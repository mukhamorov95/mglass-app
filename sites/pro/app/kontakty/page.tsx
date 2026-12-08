import Link from "next/link";
import { QuizSection } from "@/components/blocks";
import { MESSENGERS, MessengerLinks } from "@/components/Messengers";
import { Breadcrumbs, Container, JsonLd } from "@/components/ui";
import { breadcrumbSchema, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

const TITLE = "Контакты — душевые перегородки на заказ в Москве — MGLASS";
const DESCRIPTION = `Телефон для расчёта и заказа душевых перегородок: ${SITE.phone.display}. Адрес: ${SITE.address.full}. Замер, изготовление и монтаж — ${SITE.serviceArea}.`;

export const metadata = pageMetadata({ path: "/kontakty", title: TITLE, description: DESCRIPTION });

export default function ContactsPage() {
  const crumbs = [
    { name: "Душевые перегородки", path: "/" },
    { name: "Контакты", path: "/kontakty" },
  ];
  return (
    <>
      <JsonLd data={breadcrumbSchema(crumbs)} />
      <Container>
        <Breadcrumbs items={crumbs} />
        <h1 className="mt-6 text-3xl font-bold tracking-tight sm:text-5xl">Контакты</h1>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-card p-6">
            <div className="text-sm text-muted">Телефон</div>
            <a href={SITE.phone.href} className="mt-1 block text-2xl font-semibold">
              {SITE.phone.display}
            </a>
            {MESSENGERS.length > 0 && (
              <>
                <div className="mt-4 text-sm text-muted">Написать</div>
                <MessengerLinks place="contacts" className="mt-2" />
              </>
            )}
          </div>
          <div className="rounded-2xl border border-line bg-card p-6">
            <div className="text-sm text-muted">Адрес</div>
            <div className="mt-1 text-lg font-semibold">{SITE.address.full}</div>
            <a href={SITE.address.mapsUrl} target="_blank" rel="noopener" className="mt-2 inline-block text-sm underline hover:text-ink">
              Мы на Яндекс Картах
            </a>
          </div>
          <div className="rounded-2xl border border-line bg-card p-6">
            <div className="text-sm text-muted">Где работаем</div>
            <div className="mt-1 text-lg font-semibold">{SITE.serviceArea}</div>
            <p className="mt-2 text-sm text-muted">Замер, изготовление, доставка и монтаж душевых перегородок. {SITE.hours}.</p>
          </div>
          <div className="rounded-2xl border border-line bg-card p-6">
            <div className="text-sm text-muted">Компания</div>
            <div className="mt-1 text-lg font-semibold">{SITE.brand}</div>
            <p className="mt-2 text-sm text-muted">
              {SITE.legalName}
              <br />
              ИНН {SITE.inn}, ОГРНИП {SITE.ogrnip}
              <br />
              Работаем с {SITE.foundedYear} года, {SITE.orders} заказов.
            </p>
          </div>
        </div>
        <p className="mt-8 max-w-2xl text-muted">
          Для быстрого расчёта пришлите ширину и высоту проёма и фото ванной. Не знаете, что выбрать, — смотрите{" "}
          <Link href="/razdvizhnye" className="underline hover:text-ink">раздвижные душевые перегородки</Link>.
        </p>
      </Container>
      <QuizSection />
    </>
  );
}
