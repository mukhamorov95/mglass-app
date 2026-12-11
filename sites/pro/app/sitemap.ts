import type { MetadataRoute } from "next";
import { LANDINGS } from "@/content/landings";
import { SITE, abs } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date(SITE.contentUpdated);
  return [
    { url: abs("/"), lastModified, changeFrequency: "weekly", priority: 1 },
    { url: abs("/razdvizhnye"), lastModified, changeFrequency: "monthly", priority: 0.8 },
    ...LANDINGS.map((l) => ({ url: abs(`/${l.slug}`), lastModified, changeFrequency: "monthly" as const, priority: 0.8 })),
    { url: abs("/3d-proekt"), lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: abs("/raboty/dushevaya-v-nishu-zhk-subbota"), lastModified: new Date("2026-12-11"), changeFrequency: "yearly", priority: 0.7 },
    { url: abs("/raboty/dushevaya-v-nishu-na-rolikah"), lastModified: new Date("2026-12-10"), changeFrequency: "yearly", priority: 0.7 },
    { url: abs("/raboty"), lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: abs("/otzyvy"), lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: abs("/vopros"), lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: abs("/kontakty"), lastModified, changeFrequency: "yearly", priority: 0.5 },
    { url: abs("/policy"), lastModified, changeFrequency: "yearly", priority: 0.2 },
  ];
}
