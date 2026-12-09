"use client";

import { useEffect, useRef, useState } from "react";

// 3D-конструктор душевой приложения в рамке. Адрес — app.mglass.pro: mglass-app.vercel.app в РФ режут.
// Контракт сообщений — docs/configurator/SITE_CONFIGURATOR_TASK.md: высота содержимого и событие
// «заявка отправлена» (сама заявка уже в CRM — её заводит приложение, сайт только ставит цель).
const ORIGIN = "https://app.mglass.pro";
const MODELS = ["М1", "М2", "М7", "М8", "М10"];

type Ym = (id: number, method: string, ...args: unknown[]) => void;

export function Constructor3D({ metrikaId }: { metrikaId: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [height, setHeight] = useState(1400);

  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("model");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- адрес рамки зависит от ?model, а страница статическая
    setSrc(`${ORIGIN}/embed/shower${m && MODELS.includes(m) ? `?model=${encodeURIComponent(m)}` : ""}`);
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== ORIGIN || e.source !== frame.current?.contentWindow) return;
      const d = e.data as { type?: string; height?: unknown; config?: { model?: unknown } } | null;
      if (!d || typeof d !== "object") return;
      if (d.type === "mglass-embed-height" && typeof d.height === "number" && Number.isFinite(d.height)) {
        setHeight(Math.min(8000, Math.max(600, Math.round(d.height))));
      }
      if (d.type === "mglass-shower-config" && metrikaId) {
        (window as unknown as { ym?: Ym }).ym?.(Number(metrikaId), "reachGoal", "lead_form", {
          form: "constructor_3d",
          model: typeof d.config?.model === "string" ? d.config.model : "",
        });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [metrikaId]);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card">
      {src ? (
        <iframe ref={frame} src={src} title="3D-конструктор душевой перегородки MGLASS" style={{ height }} className="block w-full border-0" />
      ) : (
        <div style={{ height }} className="grid place-items-center text-sm text-muted">Загружаем конструктор…</div>
      )}
    </div>
  );
}
