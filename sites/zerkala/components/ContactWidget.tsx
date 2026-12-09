import Script from "next/script";
import { SITE } from "@/lib/site";

// Тексты окна — те, что владелец видел в демо app.mglass.pro/w/demo.html 09.12.2026.
export function ContactWidget() {
  if (!SITE.contactWidget) return null;
  const m = SITE.messengers;
  return (
    <Script
      src="https://app.mglass.pro/w/contact.js"
      strategy="afterInteractive"
      data-site="zerkala"
      data-phone={SITE.phone.href.replace(/^tel:/, "")}
      data-phone-label={SITE.phone.display}
      data-whatsapp={m.whatsapp || undefined}
      data-telegram={m.telegram || undefined}
      data-max={m.max || undefined}
      data-policy="/politika-konfidencialnosti"
      data-metrika={SITE.metrikaId || undefined}
      data-endpoint={SITE.contactWidgetLive ? undefined : ""}
      data-invite="on"
      data-invite-title="Нужно зеркало по вашим размерам?"
      data-invite-text="Посчитаем стоимость: оставьте телефон — менеджер перезвонит, уточнит размеры и назовёт цену."
      data-invite-image="https://app.mglass.pro/w/img/zerkala-invite.jpg"
      data-invite-image-alt="Прямоугольное зеркало с тёплой подсветкой за зеркалом — наша работа"
      data-invite-skip="/politika-konfidencialnosti"
    />
  );
}
