import type { StaticImageData } from "next/image";
import shower from "@/assets/photos/dushevaya-zoloto-brash-subbota.jpg";

// Фото — только наши объекты (тот же кадр стоит на сайте зеркал, объект «Суббота»).
// Новые кадры душевых добавляет фоторедактор по карточке объекта (docs/sites/OBJECT_CARD.md).
export const HERO: { img: StaticImageData; alt: string; caption: string; place: string } = {
  img: shower,
  alt: "Стеклянная душевая перегородка с распашной дверью, фурнитура и штанга в цвете золото браш",
  caption: "Душевая 1434 × 2100 мм, фурнитура — золото браш",
  place: "ЖК «Суббота»",
};
