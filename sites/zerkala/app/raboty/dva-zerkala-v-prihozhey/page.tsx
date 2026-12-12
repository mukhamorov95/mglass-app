import { WorkReading } from "@/components/WorkReading";
import { readingSchema } from "@/lib/seo";
import type { Metadata } from "next";
import { JsonLd } from "@/components/ui";
import { breadcrumbSchema } from "@/lib/seo";
import { SITE } from "@/lib/site";
import StoryGallery from "./StoryGallery";
import "./story.css";

export const metadata: Metadata = {
  robots: { index: SITE.indexable, follow: SITE.indexable },
  "title": "Два зеркала в полный рост для одной прихожей",
  "description": "Одно зеркало отражает входную дверь. Второе вписано в узкий простенок между проходами.",
  "alternates": {
    "canonical": "https://www.mglass-zerkala.ru/raboty/dva-zerkala-v-prihozhey"
  },
  "openGraph": {
    "title": "Два зеркала в полный рост для одной прихожей",
    "url": "https://www.mglass-zerkala.ru/raboty/dva-zerkala-v-prihozhey",
    "images": [
      "https://www.mglass-zerkala.ru/objects/dva-zerkala-v-prihozhey/u-vhodnoy-dveri.webp"
    ]
  }
};

const photos = [
  {
    "src": "/objects/dva-zerkala-v-prihozhey/u-vhodnoy-dveri.webp",
    "alt": "Первое зеркало у входной двери. В отражении видны полотно двери и тёмное обрамление."
  },
  {
    "src": "/objects/dva-zerkala-v-prihozhey/mezhdu-proemami.webp",
    "alt": "Второе зеркало на узком простенке, в отражении — коридор."
  },
  {
    "src": "/objects/dva-zerkala-v-prihozhey/prostenok-do.webp",
    "alt": "Тот же простенок на замере, до установки зеркала."
  }
];

export default function ProjectStory() {
  return (<div className="project-story">
<JsonLd data={breadcrumbSchema([
  { name: "Зеркала на заказ", path: "/" },
  { name: "Наши работы", path: "/raboty" },
  { name: "Два зеркала в полный рост для одной прихожей", path: "/raboty/dva-zerkala-v-prihozhey" },
])} />
<div className="crumb wrap">
<a href="https://www.mglass-zerkala.ru">Зеркала на заказ</a> / <a href="https://www.mglass-zerkala.ru/raboty">Наши работы</a> / Два зеркала в полный рост для одной прихожей</div>
<JsonLd data={readingSchema("/raboty/dva-zerkala-v-prihozhey", "Два зеркала в полный рост для одной прихожей", "Одно зеркало отражает входную дверь. Второе вписано в узкий простенок между проходами.", photos, "2026-12-10")} />
<article>
<section className="hero">
<div className="intro">
<span className="eyebrow">НАША РАБОТА · ДЕКАБРЬ 2026</span>
<h1>Два зеркала в полный рост для одной прихожей</h1>
<p className="lead">Одно зеркало отражает входную дверь. Второе вписано в узкий простенок между проходами.</p>
<a className="cross" href="https://mglass.pro/raboty/dushevaya-v-nishu-na-rolikah">
<img src="/objects/dva-zerkala-v-prihozhey/obshchiy-vid.webp" alt="Раздвижная душевая дверь после монтажа" />
<span>
<strong>В этой же квартире — душевая кабина</strong>
<br />Мы установили раздвижную дверь в нишу. Фото и замер на mglass.pro →</span>
</a>
</div>
<StoryGallery photos={photos} />
<div className="summary">
<div className="facts">
<div>
<b>2 зеркала</b>
<small>в полный рост</small>
</div>
<div>
<b>У входа</b>
<small>одно зеркало рядом с дверью</small>
</div>
<div>
<b>На простенке</b>
<small>второе — между проходами</small>
</div>
<div>
<b>137 950 ₽</b>
<small>весь заказ: душевая и два зеркала</small>
</div>
</div>
<p>В этом заказе два разных места установки. Рядом с входной дверью в зеркале виден весь дверной проём. На соседнем простенке границы полотна особенно хорошо читаются по тёмной окантовке.</p>
<a className="btn" href="https://www.mglass-zerkala.ru/#zayavka">Узнать цену своего зеркала</a>
</div>
</section>
<div className="copy">
<section>
<h2>Карточка объекта</h2>
<ul>
<li>Изделия — два высоких прямоугольных зеркала.</li>
<li>Места установки — рядом с входной дверью и на узком простенке.</li>
<li>Время монтажа — декабрь 2026 года.</li>
</ul>
</section>
<section id="chertezhi">
<h2>Чертежи объекта</h2>
<p>На листе отмечены ширина участка 1257 мм, высота 2954 мм и положение круглого отверстия Ø68 мм. Эти размеры описывают место установки. Размеры каждого изготовленного зеркала уточняют по его рабочему чертежу.</p>
<figure>
<a href="/objects/dva-zerkala-v-prihozhey/eskiz-steny.webp">
<img src="/objects/dva-zerkala-v-prihozhey/eskiz-steny.webp" alt="Замер стены под зеркало — лист замерщика с размерами" />
</a>
<figcaption>Замер стены под зеркало. <a href="/objects/dva-zerkala-v-prihozhey/eskiz-steny.webp">Открыть эскиз в полном размере</a>
</figcaption>
</figure>
</section>
<h2>Два зеркала после монтажа</h2>
<div id="oba-zerkala" className="pair">
<figure>
<img src="/objects/dva-zerkala-v-prihozhey/u-vhodnoy-dveri.webp" alt="Первое зеркало в полный рост рядом с входной дверью" />
<figcaption>
<strong>Первое зеркало — у входной двери.</strong> В полотне видна дверь с тёмным обрамлением.</figcaption>
</figure>
<figure>
<img src="/objects/dva-zerkala-v-prihozhey/mezhdu-proemami.webp" alt="Второе зеркало на узком простенке между проёмами" />
<figcaption>
<strong>Второе зеркало — на узком простенке.</strong> В отражении видна противоположная часть коридора.</figcaption>
</figure>
</div>
<h2>Как выглядел простенок до установки</h2>
<p>На снимке замерщика хорошо видны границы участка: слева дверное обрамление, справа торец стены. Под потолком проходят трубы. На монтажном фото те же ориентиры позволяют увидеть, сколько места занимает зеркало и где остаются открытыми края стены.</p>
<div className="pair">
<figure>
<img loading="lazy" src="/objects/dva-zerkala-v-prihozhey/prostenok-do.webp" alt="На замере: узкий простенок между проёмами и трубы под потолком" />
<figcaption>На замере. Справа виден открытый проём, сверху проходят коммуникации.</figcaption>
</figure>
<figure>
<img loading="lazy" src="/objects/dva-zerkala-v-prihozhey/mezhdu-proemami.webp" alt="После монтажа: высокое прямоугольное зеркало с тёмной окантовкой на простенке" />
<figcaption>После монтажа. Полотно занимает узкую стену рядом с проходом и отражает противоположную часть коридора.</figcaption>
</figure>
</div>
<h2>Что обсудить на замере зеркала в полный рост</h2>
<p>Покажите замерщику, откуда вы будете смотреться и в какую сторону открывается соседняя дверь. Для высокого полотна важны и верхняя граница после отделки потолка, и нижняя кромка относительно будущего плинтуса. Эти детали удобнее согласовать на эскизе, пока зеркало ещё не изготовлено.</p>
<h2>Душевая кабина в этой же квартире</h2>
<figure>
<img loading="lazy" src="/objects/dva-zerkala-v-prihozhey/obshchiy-vid.webp" alt="Готовая душевая с раздвижной стеклянной дверью" />
<figcaption>Санузел после установки раздвижной двери на открытых роликах.</figcaption>
</figure>
<p>В санузле M-Glass установила прозрачную раздвижную душевую на открытых роликах. Створка сдвигается вдоль соседнего стекла и оставляет свободным пространство перед входом. <a href="https://mglass.pro/raboty/dushevaya-v-nishu-na-rolikah">Посмотреть замер ниши, устройство двери и фото готовой душевой на mglass.pro</a>.</p>
<p>
<a href="https://www.mglass-zerkala.ru/raboty">Другие работы M-Glass по зеркалам</a>
</p>
<section id="stoimost">
<h2>Сколько стоили душевая и два зеркала</h2>
<p>Этот объект оформляли одним заказом: в прихожей установили два зеркала, в ванной — раздвижную душевую. Общая сумма по договору составила <strong>137 950 ₽</strong>.</p>
</section>
<section>
<h2>Частые вопросы</h2>
<h3>Какие размеры нужны для зеркала рядом с дверью?</h3>
<p>На этом замере зафиксировали ширину и высоту участка стены, а также положение отверстия. Для заказа отдельно согласуют границы полотна относительно дверного обрамления, потолка и плинтуса.</p>
<p>
<a href="https://www.mglass-zerkala.ru/#zayavka">Рассчитать зеркало по своим размерам</a>
</p>
</section>
</div>
<p><a href="/zerkala-v-prihozhuyu">Зеркала в прихожую</a> · <a href="/zerkala-v-polnyj-rost">Зеркала в полный рост</a> · <a href="/ustanovka-zerkal">Установка зеркал</a></p>
<WorkReading work="dva-zerkala-v-prihozhey" />
</article>
</div>);
}
