import { SITE } from "@/lib/site";

// Переписка приходит в CRM через Wazzup. Клик считает цель Метрики messenger_click (Tracking.tsx).
export const MESSENGERS = [
  { key: "whatsapp", label: "WhatsApp", href: SITE.messengers.whatsapp, dot: "bg-[#25D366]" },
  { key: "telegram", label: "Telegram", href: SITE.messengers.telegram, dot: "bg-[#229ED9]" },
  { key: "max", label: "MAX", href: SITE.messengers.max, dot: "bg-[#6A4CFF]" },
].filter((m) => m.href);

export function MessengerLinks({ tone = "light", className = "" }: { tone?: "light" | "dark"; className?: string }) {
  if (!MESSENGERS.length) return null;
  const pill =
    tone === "dark"
      ? "border-white/25 text-white hover:bg-white/10"
      : "border-line bg-card text-ink hover:border-ink";
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {MESSENGERS.map((m) => (
        <a
          key={m.key}
          href={m.href}
          target="_blank"
          rel="noopener"
          className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold ${pill}`}
        >
          <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${m.dot}`} />
          {m.label}
        </a>
      ))}
    </div>
  );
}
