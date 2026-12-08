import { SITE } from "@/lib/site";

type Key = "whatsapp" | "telegram" | "max";
type Messenger = { key: Key; label: string; href: string; brand: string };

// Переписка приходит в CRM через Wazzup. Клик считает цель Метрики messenger_click (Tracking.tsx),
// data-place говорит, какая кнопка сработала: полоса над шапкой, первый экран, заявка, подвал.
const ALL: Messenger[] = [
  { key: "whatsapp", label: "WhatsApp", href: SITE.messengers.whatsapp, brand: "#25D366" },
  { key: "telegram", label: "Telegram", href: SITE.messengers.telegram, brand: "#26A5E4" },
  { key: "max", label: "MAX", href: SITE.messengers.max, brand: "#6D5BF6" },
];
export const MESSENGERS = ALL.filter((m) => m.href);

// Контуры WhatsApp и Telegram — simple-icons 16.40 (CC0). Значка MAX в наборе нет — облачко на градиенте.
const PATHS: Record<Exclude<Key, "max">, string> = {
  whatsapp: "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z",
  telegram: "M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z",
};

type Brand = React.CSSProperties & { "--brand": string };

export function MessengerGlyph({ m, className = "h-5 w-5", invertOnHover = false }: { m: Messenger; className?: string; invertOnHover?: boolean }) {
  if (m.key === "max") {
    return (
      <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#3D8BFF,#8A4DFF)] ${invertOnHover ? "ring-white/0 transition group-hover/m:ring-2 group-hover/m:ring-white/70" : ""} ${className}`}>
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%] fill-white">
          <path d="M12 3.6c-4.97 0-9 3.3-9 7.4 0 2.2 1.17 4.18 3.03 5.53L5.4 20.4l4.1-1.95c.8.17 1.63.26 2.5.26 4.97 0 9-3.3 9-7.4s-4.03-7.7-9-7.7z" />
        </svg>
      </span>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      style={{ "--brand": m.brand } as Brand}
      className={`shrink-0 fill-[var(--brand)] transition-colors ${invertOnHover ? "group-hover/m:fill-white" : ""} ${className}`}
    >
      <path d={PATHS[m.key]} />
    </svg>
  );
}

export function PhoneGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`shrink-0 fill-none stroke-current ${className}`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 4h3.2l1.6 4-2 1.3a11 11 0 0 0 6.9 6.9l1.3-2 4 1.6V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
    </svg>
  );
}

// strip — полоса над шапкой: на телефоне круглые значки без подписи, с планшета — как sm
const SIZES = {
  sm: { pill: "min-h-8 gap-1.5 px-3 text-[13px]", glyph: "h-4 w-4", label: "" },
  md: { pill: "min-h-11 gap-2 px-3 text-sm sm:px-4", glyph: "h-5 w-5", label: "" },
  strip: { pill: "h-9 w-9 justify-center text-[13px] md:h-auto md:min-h-8 md:w-auto md:gap-1.5 md:px-3", glyph: "h-5 w-5 md:h-4 md:w-4", label: "hidden md:inline" },
};
const TONES = {
  light: "border-line bg-card text-ink",
  dark: "border-white/20 text-white",
};

// Кнопки мессенджеров: при наведении заливаются цветом мессенджера и чуть приподнимаются.
export function MessengerLinks({
  place,
  tone = "light",
  size = "md",
  className = "",
}: {
  place: string;
  tone?: "light" | "dark";
  size?: keyof typeof SIZES;
  className?: string;
}) {
  if (!MESSENGERS.length) return null;
  const s = SIZES[size];
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {MESSENGERS.map((m) => (
        <a
          key={m.key}
          href={m.href}
          target="_blank"
          rel="noopener"
          data-place={place}
          aria-label={`Написать в ${m.label}`}
          style={{ "--brand": m.brand } as Brand}
          className={`group/m inline-flex items-center rounded-full border font-semibold transition duration-200 hover:-translate-y-0.5 active:scale-95 hover:border-[var(--brand)] hover:bg-[var(--brand)] hover:text-white hover:shadow-[0_8px_20px_-8px_var(--brand)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] ${TONES[tone]} ${s.pill}`}
        >
          <MessengerGlyph m={m} className={s.glyph} invertOnHover />
          {s.label ? <span className={s.label}>{m.label}</span> : m.label}
        </a>
      ))}
    </div>
  );
}

// Ряд под главной кнопкой первого экрана: написать можно, не листая до формы.
export function MessengerRow({ className = "" }: { className?: string }) {
  if (!MESSENGERS.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${className}`}>
      <span className="text-sm text-muted">Или напишите:</span>
      <MessengerLinks place="hero" />
    </div>
  );
}
