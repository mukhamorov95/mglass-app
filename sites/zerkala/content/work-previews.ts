import hallway from "@/public/objects/dva-zerkala-v-prihozhey/u-vhodnoy-dveri.webp";
import { OBJECTS, type SiteObject } from "./objects";

// Общий список для кружков главной и карточек «Работ», включая отдельные статьи.
// Отдельные статьи не добавляем в OBJECTS: он генерирует страницы шаблона [slug].
export type WorkPreview = Pick<SiteObject, "slug" | "photos" | "card" | "highlights" | "published" | "related">;

export const WORK_PREVIEWS: WorkPreview[] = [
  {
    slug: "dva-zerkala-v-prihozhey",
    published: "2026-12-10",
    card: { label: "Зеркала в прихожей", line: "Два зеркала в полный рост для одной прихожей" },
    photos: [{
      img: hallway,
      alt: "Зеркало в полный рост рядом с входной дверью",
      caption: "Первое зеркало у входной двери",
    }],
    highlights: [],
    related: ["zerkala-v-prihozhuyu", "zerkala-v-polnyj-rost", "ustanovka-zerkal"],
  },
  ...OBJECTS,
].sort((a, b) => b.published.localeCompare(a.published));
