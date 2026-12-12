"use client";

import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MessengerLinks } from "@/components/Messengers";
import { KIND_PHOTOS } from "@/content/photos";
import { PRICES, PRICE_TERMS, type Kind, type Opening, type Tier } from "@/content/prices.generated";
import { readUtm } from "@/lib/utm";
import { SITE } from "@/lib/site";

// Квиз «Рассчитать стоимость»: те же вопросы, что на Tilda (вид, стекло, фурнитура, размеры),
// но цена «от» показывается ДО телефона. Цена — изделия; замер и монтаж — опция «под ключ»,
// без неё — свой монтаж по нашей схеме и доставка по России (владелец 08.12.2026). Цену не считает браузер и не пишет модель:
// это строки content/prices.generated.ts, посчитанные движком душевых приложения.

export type KindChoice = Kind | "other";
type Glass = "clear" | "extra" | "matte" | "tinted";
type Install = "turnkey" | "self";
type Contact = "call" | "whatsapp" | "telegram" | "max";

const CONTACTS: { v: Contact; label: string }[] = [
  { v: "whatsapp", label: "WhatsApp" },
  { v: "telegram", label: "Telegram" },
  { v: "max", label: "MAX" },
  { v: "call", label: "Звонок" },
];

// +7 (999) 123-45-67 по мере ввода: человек видит, что номер набран целиком.
function formatPhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("8")) d = "7" + d.slice(1);
  if (!d) return "";
  if (!d.startsWith("7")) d = "7" + d;
  d = d.slice(0, 11);
  const p = [d.slice(1, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)];
  let out = "+7";
  if (p[0]) out += ` (${p[0]}`;
  if (p[0].length === 3 && p[1]) out += ")";
  if (p[1]) out += ` ${p[1]}`;
  if (p[2]) out += `-${p[2]}`;
  if (p[3]) out += `-${p[3]}`;
  return out;
}

// Первый шаг — само изделие с ценой «от»: человек сразу видит, сколько стоит каждое.
const KINDS: { v: KindChoice; label: string; hint: string }[] = [
  { v: "walkin", label: "Стационарное стекло", hint: "Стекло без двери с трубой-стабилизатором (walk-in)" },
  { v: "niche", label: "Душевая в нишу", hint: "Прямая, от стены до стены, с дверью" },
  { v: "corner", label: "Угловая душевая", hint: "Две стеклянные стороны в углу, с дверью" },
  { v: "other", label: "Шторка на ванну или другое", hint: "Шторка, трапеция, по вашему проекту" },
];

const kindFrom = (k: KindChoice) => (k === "other" ? undefined : Math.min(...PRICES.filter((p) => p.kind === k).map((p) => p.from)));
const OPENINGS: { v: Opening; label: string; hint: string }[] = [
  { v: "swing", label: "Распашная", hint: "Дверь на петлях" },
  { v: "sliding", label: "Раздвижная", hint: "Дверь едет вдоль стены, рельсов на полу нет" },
];
const GLASSES: { v: Glass; label: string; hint: string }[] = [
  { v: "clear", label: "Прозрачное", hint: "Стандартное, с лёгким зеленоватым оттенком" },
  { v: "extra", label: "Осветлённое", hint: "Бесцветное, без оттенка" },
  { v: "matte", label: "Матовое", hint: "Скрывает силуэт" },
  { v: "tinted", label: "Тонированное", hint: "Бронза или графит" },
];
const TIERS: { v: Tier; label: string; hint: string }[] = [
  { v: "budget", label: "Стандарт", hint: "Нержавейка, проверенные петли и крепления" },
  { v: "premium", label: "Премиум", hint: "Фурнитура Vetro, больше цветов: чёрный, золото, бронза" },
];

const INSTALLS: { v: Install; label: string; hint: string }[] = [
  { v: "turnkey", label: "Под ключ", hint: `Наш замер и монтаж, гарантия ${SITE.warrantyMonths} мес. — Москва и область` },
  { v: "self", label: "Установлю сам", hint: `Схема монтажа, гарантия ${SITE.warrantySelfMonths} мес. на стекло и фурнитуру, доставка по России` },
];

type Ym = (id: number, method: string, ...args: unknown[]) => void;

function goal(metrikaId: string, name: string, params?: Record<string, string>) {
  if (!metrikaId) return;
  try { (window as unknown as { ym?: Ym }).ym?.(Number(metrikaId), "reachGoal", name, params); } catch { /* Analytics must not interrupt submission. */ }
}

const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;

function Option({ active, onClick, label, hint, price, img }: { active: boolean; onClick: () => void; label: string; hint: string; price?: string; img?: StaticImageData }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`overflow-hidden rounded-2xl border text-left transition ${img ? "" : "p-4"} ${active ? "border-ink bg-ink text-white" : "border-line bg-card hover:border-ink"}`}
    >
      {img && (
        <span className="relative block aspect-[4/3]">
          <Image src={img} alt={label} fill sizes="(max-width: 640px) 50vw, 240px" className="object-cover" />
        </span>
      )}
      <span className={img ? "block p-3" : "contents"}>
      <span className="block font-semibold">{label}</span>
      <span className={`mt-1 block text-sm ${active ? "text-white/70" : "text-muted"}`}>{hint}</span>
      {price && <span className={`mt-2 block text-sm font-bold tabular-nums ${active ? "text-white" : "text-ink"}`}>{price}</span>}
      </span>
    </button>
  );
}

export function Quiz({
  endpoint,
  source,
  phone,
  metrikaId,
  defaultKind,
  defaultOpening,
}: {
  endpoint: string;
  source: string;
  phone: { display: string; href: string };
  metrikaId: string;
  defaultKind?: KindChoice;
  defaultOpening?: Opening;
}) {
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<KindChoice | null>(defaultKind ?? null);
  const [opening, setOpening] = useState<Opening | null>(defaultOpening ?? null);
  const [glass, setGlass] = useState<Glass | null>(null);
  const [tier, setTier] = useState<Tier | null>(null);
  const [install, setInstall] = useState<Install | null>(null);
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [contact, setContact] = useState<Contact>("whatsapp");
  const [phoneValue, setPhoneValue] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  // Шаг с картинками выше следующего: без подкрутки квиз уезжает вверх, и человек его теряет.
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    const el = boxRef.current;
    if (el && el.getBoundingClientRect().top < 80) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [step]);

  const needsOpening = kind === "corner" || kind === "niche";
  const steps = ["kind", ...(needsOpening ? ["opening"] : []), "glass", "tier", "install", "size", "result"] as const;
  const current = steps[Math.min(step, steps.length - 1)];
  const total = steps.length;

  const price =
    kind && kind !== "other" && tier
      ? PRICES.find((p) => p.kind === kind && p.tier === tier && (kind === "walkin" || p.opening === opening))
      : undefined;

  const canNext =
    (current === "kind" && kind) ||
    (current === "opening" && opening) ||
    (current === "glass" && glass) ||
    (current === "tier" && tier) ||
    (current === "install" && install) ||
    current === "size";

  // Шаг с одним вариантом переходит дальше сам — лишнее нажатие «Далее» теряет людей.
  // stepsAfter — список шагов уже с учётом выбора (вид «угловая» добавляет шаг двери).
  function go(to: number, list: readonly string[] = steps) {
    const n = Math.min(to, list.length - 1);
    if (list[n] === "result") goal(metrikaId, "quiz_price", { kind: kind ?? "", price: price ? String(price.from) : "none" });
    if (step === 0) goal(metrikaId, "quiz_start");
    goal(metrikaId, "quiz_step", { step: String(list[n]) });
    setStep(n);
  }
  function next() {
    go(step + 1);
  }
  function pick(apply: () => void, list?: readonly string[]) {
    apply();
    setTimeout(() => go(step + 1, list), 180);
  }

  function describe() {
    const k = KINDS.find((x) => x.v === kind)?.label;
    const o = needsOpening ? OPENINGS.find((x) => x.v === opening)?.label.toLowerCase() : "";
    const t = TIERS.find((x) => x.v === tier)?.label.toLowerCase();
    const i = install === "turnkey" ? "под ключ (замер и монтаж)" : install === "self" ? "без монтажа, сам по схеме" : "—";
    return `Душевая: ${[k, o].filter(Boolean).join(", ")}; фурнитура ${t ?? "—"}; установка: ${i}`;
  }

  const seen = useRef(new Set<string>());
  function stage(key: "started" | "ready" | "submitted" | "accepted" | "error") {
    const ym = (window as unknown as { ym?: Ym }).ym;
    if (!endpoint || !metrikaId || !ym || seen.current.has(key)) return;
    try {
      ym(Number(metrikaId), "params", { mg_form_v1: { quiz: { [key]: 1 } } });
      seen.current.add(key);
    } catch { /* Analytics is optional. */ }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!endpoint) {
      setState("error");
      return;
    }
    if (!form.get("website")) {
      stage("started");
      stage("ready");
      stage("submitted");
    }
    setState("sending");
    const g = GLASSES.find((x) => x.v === glass)?.label ?? "—";
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: form.get("phone"),
          sizes: width || height ? `${width || "?"} × ${height || "?"} мм` : "",
          comment: [`Связаться: ${CONTACTS.find((c) => c.v === contact)?.label}`, `Стекло: ${g}`, price
            ? `На сайте показана цена изделия от ${rub(price.from)}${install === "turnkey" ? `, под ключ от ${rub(price.turnkeyFrom)}` : ""} (${price.model}, ${price.size})`
            : "Цену сайт не показал"].join(". "),
          website: form.get("website"),
          consent: form.get("consent") === "on",
          product: describe(),
          source,
          page: window.location.origin + window.location.pathname,
          title: document.title,
          referrer: document.referrer,
          utm: readUtm(),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      if (!form.get("website")) stage("accepted");
      setState("sent");
      goal(metrikaId, "lead_form", { form: "quiz" });
    } catch {
      if (!form.get("website")) stage("error");
      setState("error");
    }
  }

  const input = "w-full rounded-xl border border-line bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ink";

  if (state === "sent") {
    return (
      <div role="status" className="rounded-2xl border border-line bg-card p-6">
        <div className="text-lg font-semibold">Заявка отправлена</div>
        <p className="mt-2 text-muted">
          {contact === "call" ? "Перезвоним" : `Напишем в ${CONTACTS.find((c) => c.v === contact)?.label}`} в рабочее время ({SITE.hours}), уточним размеры и пришлём точную цену.
          Хотите быстрее — напишите сами, можно сразу с фото ванной:
        </p>
        <MessengerLinks place="quiz_sent" className="mt-3" />
      </div>
    );
  }

  return (
    <div ref={boxRef} className="scroll-mt-32">
      <div className="mb-4 flex items-center justify-between text-sm text-muted">
        <span>
          Шаг {step + 1} из {total}
        </span>
        <span aria-hidden="true" className="flex gap-1">
          {steps.map((s, i) => (
            <span key={s} className={`h-1.5 w-6 rounded-full ${i <= step ? "bg-ink" : "bg-line"}`} />
          ))}
        </span>
      </div>

      {current === "kind" && (
        <fieldset>
          <legend className="mb-1 text-lg font-semibold">Что нужно?</legend>
          <p className="mb-3 text-sm text-muted">Цена изделия. Замер и монтаж — по желанию, следующими шагами.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {KINDS.map((o) => {
              const f = kindFrom(o.v);
              return (
                <Option
                  key={o.v}
                  active={kind === o.v}
                  img={KIND_PHOTOS[o.v]}
                  onClick={() => {
                    const withOpening = o.v === "corner" || o.v === "niche";
                    pick(
                      () => { setKind(o.v); if (!withOpening) setOpening(null); },
                      ["kind", ...(withOpening ? ["opening"] : []), "glass", "tier", "install", "size", "result"],
                    );
                  }}
                  label={o.label}
                  hint={o.hint}
                  price={f ? `от ${rub(f)}` : "по проекту"}
                />
              );
            })}
          </div>
        </fieldset>
      )}
      {current === "opening" && (
        <fieldset>
          <legend className="mb-3 text-lg font-semibold">Как открывается дверь?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {OPENINGS.map((o) => (
              <Option key={o.v} active={opening === o.v} onClick={() => pick(() => setOpening(o.v))} label={o.label} hint={o.hint} />
            ))}
          </div>
        </fieldset>
      )}
      {current === "glass" && (
        <fieldset>
          <legend className="mb-3 text-lg font-semibold">Вид стекла?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {GLASSES.map((o) => (
              <Option key={o.v} active={glass === o.v} onClick={() => pick(() => setGlass(o.v))} label={o.label} hint={o.hint} />
            ))}
          </div>
        </fieldset>
      )}
      {current === "tier" && (
        <fieldset>
          <legend className="mb-3 text-lg font-semibold">Класс фурнитуры?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {TIERS.map((o) => (
              <Option key={o.v} active={tier === o.v} onClick={() => pick(() => setTier(o.v))} label={o.label} hint={o.hint} />
            ))}
          </div>
        </fieldset>
      )}
      {current === "install" && (
        <fieldset>
          <legend className="mb-3 text-lg font-semibold">Как установить?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {INSTALLS.map((o) => (
              <Option
                key={o.v}
                active={install === o.v}
                onClick={() => pick(() => setInstall(o.v))}
                label={o.label}
                hint={o.hint}
                price={price && o.v === "turnkey" ? `+ ${rub(price.turnkeyFrom - price.from)}` : undefined}
              />
            ))}
          </div>
        </fieldset>
      )}
      {current === "size" && (
        <fieldset>
          <legend className="mb-1 text-lg font-semibold">Размеры перегородки</legend>
          <p className="mb-3 text-sm text-muted">
            {install === "self"
              ? "Примерные размеры, если знаете. Как точно замерить проём, подскажем и пришлём схему."
              : "Если не знаете — пропустите, замерщик снимет размеры сам."}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm">
              <span>Ширина, мм</span>
              <input value={width} onChange={(e) => setWidth(e.target.value.replace(/\D/g, "").slice(0, 5))} inputMode="numeric" placeholder="например, 1200" className={input} />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span>Высота, мм</span>
              <input value={height} onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 5))} inputMode="numeric" placeholder="обычно 2000" className={input} />
            </label>
          </div>
        </fieldset>
      )}
      {current === "result" && (
        <div>
          {price ? (
            <div className="rounded-2xl bg-brass-soft p-5">
              <div className="text-sm text-muted">Изделие без замера и монтажа</div>
              <div className="mt-1 text-3xl font-bold tabular-nums">от {rub(price.from)}</div>
              {install === "turnkey" ? (
                <div className="mt-3 border-t border-ink/10 pt-3">
                  <div className="text-sm text-muted">Под ключ: с замером и монтажом, стоимость замера вычитаем из заказа</div>
                  <div className="text-2xl font-bold tabular-nums">от {rub(price.turnkeyFrom)}</div>
                </div>
              ) : (
                <p className="mt-3 border-t border-ink/10 pt-3 text-sm text-ink/75">
                  Схема монтажа — в комплекте, гарантия {SITE.warrantySelfMonths} месяцев на стекло и фурнитуру. Доставку по России посчитаем отдельно. Нужен наш замер и монтаж по Москве и области — от {rub(price.turnkeyFrom)} под ключ.
                </p>
              )}
              <p className="mt-2 text-sm text-ink/75">
                Пример: {price.size}, {PRICE_TERMS}.
                {kind === "walkin" ? " В комплекте: закалённое стекло, П-профиль, труба-стабилизатор 30 × 10 с креплением к стене." : ""}
                {glass && glass !== "clear" ? " Осветлённое, матовое или тонированное стекло стоит дороже — посчитаем точно." : ""}
                {" "}Точную цену по вашим размерам назовём после расчёта.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-brass-soft p-5">
              <div className="text-lg font-semibold">Посчитаем по вашему проекту</div>
              <p className="mt-1 text-sm text-ink/75">Шторки на ванну, трапеции и нестандартные конструкции считаем индивидуально — пришлите размеры или фото.</p>
            </div>
          )}
          <form onSubmit={onSubmit} className="mt-5 grid gap-3">
            <ul className="grid gap-1.5 text-sm text-ink/80">
              <li>✓ Бесплатный 3D-проект душевой</li>
              <li>✓ Стоимость замера вычитаем из заказа под ключ</li>
              <li>✓ Гарантия {SITE.warrantyMonths} месяцев по договору</li>
            </ul>
            <p className="mt-2 font-semibold">Куда прислать точный расчёт?</p>
            <div role="radiogroup" aria-label="Как удобнее связаться" className="flex flex-wrap gap-2">
              {CONTACTS.map((c) => (
                <button
                  key={c.v}
                  type="button"
                  role="radio"
                  aria-checked={contact === c.v}
                  onClick={() => setContact(c.v)}
                  className={`min-h-10 rounded-full border px-4 text-sm font-semibold transition ${contact === c.v ? "border-ink bg-ink text-white" : "border-line bg-card hover:border-ink"}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
              <label className="grid gap-1.5 text-sm">
                <span>
                  Телефон <span className="text-brass">*</span>
                </span>
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  minLength={18}
                  maxLength={18}
                  inputMode="tel"
                  placeholder="+7 (___) ___-__-__"
                  value={phoneValue}
                  onChange={(e) => {
                    const value = e.target.value ? formatPhone(e.target.value) : "";
                    setPhoneValue(value);
                    if (value.replace(/\D/g, "").length > 1) stage("started");
                    if (value.length === 18) stage("ready");
                  }}
                  title="Номер целиком: +7 и 10 цифр"
                  className={input + " ym-disable-keys"}
                />
              </label>
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 opacity-0" />
            <label className="flex items-start gap-2.5 text-sm text-muted">
              <input name="consent" type="checkbox" required className="mt-1 h-4 w-4 accent-[#141413]" />
              <span>
                Согласен на обработку персональных данных по{" "}
                <Link href="/policy" className="underline hover:text-ink">
                  политике конфиденциальности
                </Link>
              </span>
            </label>
            <button
              type="submit"
              disabled={state === "sending"}
              className="mt-1 inline-flex min-h-12 items-center justify-center rounded-full bg-ink px-8 font-semibold text-white transition-colors hover:bg-black disabled:opacity-60"
            >
              {state === "sending" ? "Отправляем…" : contact === "call" ? "Жду звонка с расчётом" : `Прислать расчёт в ${CONTACTS.find((c) => c.v === contact)?.label}`}
            </button>
            {state === "error" && (
              <div role="alert" className="text-sm">
                Не получилось отправить заявку. Позвоните нам:{" "}
                <a href={phone.href} className="font-semibold underline">
                  {phone.display}
                </a>{" "}
                или напишите в мессенджер:
                <MessengerLinks place="quiz_error" size="sm" className="mt-2" />
              </div>
            )}
          </form>
        </div>
      )}

      {current !== "result" && (
        <div className="mt-5 flex items-center gap-3">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} className="min-h-11 rounded-full border border-line bg-card px-5 text-sm font-semibold">
              Назад
            </button>
          )}
          <button
            type="button"
            onClick={next}
            disabled={!canNext}
            className="min-h-11 rounded-full bg-ink px-6 text-sm font-semibold text-white transition-colors hover:bg-black disabled:opacity-40"
          >
            {current === "size" ? "Показать цену" : "Далее"}
          </button>
          {current === "size" && !width && !height && (
            <button type="button" onClick={next} className="text-sm text-muted underline">
              Не знаю размеры
            </button>
          )}
        </div>
      )}
      {current === "result" && (
        <button type="button" onClick={() => setStep(0)} className="mt-3 text-sm text-muted underline">
          Пересчитать
        </button>
      )}
    </div>
  );
}
