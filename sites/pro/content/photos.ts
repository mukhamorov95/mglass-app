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

// Наши работы — кадры из архива «Монтажей» (Яндекс Диск «Монтажи M-Glass», разбор montage_media:
// «готово», без людей, документов и адресов в кадре). Отобраны 08.12.2026 по слову владельца
// «можно взять с Яндекс.Диска». EXIF снят, полоса с маркой телефона обрезана. Подпись — по
// видимому в кадре; подпись из Telegram на сайт не идёт — в ней адреса и телефоны клиентов.
// Все 13 кадров обработаны 09.12.2026 по правилу владельца: убраны полотенца, флаконы, швабра, провод,
// корзинка на стойке душа, баночки в нише; стекло почищено; изделие не тронуто, каждый кадр сверен картой
// различий (docs/sites/STRUCTURE_PRO_PEREGORODKI.md, §1). Полные версии — Яндекс Диск «Маркетинг/Фото для
// сайтов — обработанные/mglass.pro».
// kind — вид по кадру: им страницы видов выбирают свои работы.
import w6943 from "@/assets/photos/dushevaya-6943.jpg";
import w11608 from "@/assets/photos/dushevaya-11608.jpg";
import w15432 from "@/assets/photos/dushevaya-15432.jpg";
import w10454 from "@/assets/photos/dushevaya-10454.jpg";
import w10455 from "@/assets/photos/dushevaya-10455.jpg";
import w14949 from "@/assets/photos/dushevaya-14949.jpg";
import w13534 from "@/assets/photos/dushevaya-13534.jpg";
import w15920 from "@/assets/photos/dushevaya-15920.jpg";
import w12880 from "@/assets/photos/dushevaya-12880.jpg";
import w15244 from "@/assets/photos/dushevaya-15244.jpg";
import w15867 from "@/assets/photos/dushevaya-15867.jpg";
import w15651 from "@/assets/photos/dushevaya-15651.jpg";
import w8241 from "@/assets/photos/dushevaya-8241.jpg";
import w10099 from "@/assets/photos/dushevaya-10099.jpg";
import w10167 from "@/assets/photos/dushevaya-10167.jpg";
import w11659 from "@/assets/photos/dushevaya-11659.jpg";
import w13776 from "@/assets/photos/dushevaya-13776.jpg";
import w15846 from "@/assets/photos/dushevaya-15846.jpg";

export type WorkKind = "walkin" | "niche" | "corner" | "bath";
export type Work = { img: StaticImageData; alt: string; caption: string; kind: WorkKind; opening?: "swing" | "sliding" };

export const WORKS: Work[] = [
  { img: w12880, alt: "Прямая стеклянная душевая в нише с двумя распашными створками и золотой фурнитурой", caption: "Прямая распашная в нишу, золотая фурнитура", kind: "niche", opening: "swing" },
  { img: w14949, alt: "Раздвижная душевая в нишу на открытом чёрном треке с верхним душем", caption: "Раздвижная в нишу, открытый трек, чёрный", kind: "niche", opening: "sliding" },
  { img: w6943, alt: "Стационарное стекло walk-in душевой с верхней лейкой и трапом в полу", caption: "Walk-in, одно стекло без двери", kind: "walkin" },
  { img: w15244, alt: "Душевая в нише с распашной створкой на золотых петлях и синей мозаикой", caption: "Распашная в нишу, золотой профиль", kind: "niche", opening: "swing" },
  { img: w13534, alt: "Угловая душевая с раздвижными дверями на открытых чёрных треках", caption: "Угловая раздвижная, чёрная фурнитура", kind: "corner", opening: "sliding" },
  { img: w10454, alt: "Стеклянная шторка на ванну в санузле с зеркалами с подсветкой", caption: "Шторка на ванну", kind: "bath" },
  { img: w15867, alt: "Душевая в нише с распашной дверью из рифлёного стекла в чёрном профиле", caption: "Распашная в нишу, рифлёное стекло", kind: "niche", opening: "swing" },
  { img: w11608, alt: "Стеклянная стенка walk-in душевой со штангой к стене рядом с гидромассажной ванной", caption: "Walk-in рядом с ванной", kind: "walkin" },
  { img: w15920, alt: "Угловая душевая с раздвижными дверьми на открытых роликах и чёрной фурнитурой", caption: "Угловая раздвижная, открытые ролики", kind: "corner", opening: "sliding" },
  { img: w15651, alt: "Угловая душевая из тонированного стекла с распашной дверью в чёрном профиле", caption: "Угловая распашная, тонированное стекло", kind: "corner", opening: "swing" },
  { img: w10455, alt: "Раздвижная душевая дверь на открытых роликах, стена под дерево и золотая лейка", caption: "Прямая раздвижная, открытый трек", kind: "niche", opening: "sliding" },
  { img: w15432, alt: "Walk-in душевая с тонированным неподвижным стеклом и распоркой", caption: "Walk-in, тонированное стекло", kind: "walkin" },
];

// Ещё работы — только на страницах своего вида, на главной их нет: иначе сетка главной из 12 кадров стала бы
// наполовину шторками. Шторки на ванну добавлены 09.12.2026: 6 объектов из «Монтажей» (по одному кадру с
// объекта, оценка разбора 4 из 5, без блокеров), обработаны и сверены картой различий так же. Кадр 15890
// отбракован: модель стёрла чёрный полотенцесушитель — это не мусор, а интерьер.
export const MORE_WORKS: Work[] = [
  { img: w13776, alt: "Складная шторка на ванну из рифлёного стекла с петлями цвета золото", caption: "Складная шторка, рифлёное стекло, золото", kind: "bath" },
  { img: w10099, alt: "Стеклянная шторка на ванну с распашной створкой на чёрных петлях", caption: "Шторка с распашной створкой, чёрная фурнитура", kind: "bath" },
  { img: w11659, alt: "Стеклянная шторка на всю длину ванны, створки на чёрных петлях", caption: "Шторка на всю длину ванны, створки на петлях", kind: "bath" },
  { img: w15846, alt: "Стеклянная шторка на ванну в тонкой чёрной раме", caption: "Шторка в тонкой чёрной раме", kind: "bath" },
  { img: w8241, alt: "Стеклянная шторка на ванну в профиле цвета золото со штангой", caption: "Шторка в золотом профиле со штангой", kind: "bath" },
  { img: w10167, alt: "Раздвижная стеклянная шторка на ванну на верхнем треке", caption: "Раздвижная шторка на верхнем треке", kind: "bath", opening: "sliding" },
];

// Картинка у каждого вида в первом шаге квиза — человек выбирает глазами, а не по названию.
export const KIND_PHOTOS: Record<"walkin" | "niche" | "corner" | "other", StaticImageData> = {
  walkin: w6943,
  niche: w14949,
  corner: w15651,
  other: w10454,
};

export const worksOf = (kind: WorkKind, opening?: "swing" | "sliding") =>
  [...WORKS, ...MORE_WORKS].filter((w) => w.kind === kind && (!opening || w.opening === opening));
