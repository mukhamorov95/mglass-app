import type { Metadata } from "next";
import StoryGallery from "./StoryGallery";
import "./story.css";

export const metadata: Metadata = {
  "title": "Раздвижная душевая дверь на роликах для ниши 1183 мм по замеру",
  "description": "Прозрачная дверь скользит вдоль стекла. Перед входом в душевую остаётся место, а через ограждение видна рельефная плитка.",
  "alternates": {
    "canonical": "https://mglass.pro/raboty/dushevaya-v-nishu-na-rolikah"
  },
  "openGraph": {
    "title": "Раздвижная душевая дверь на роликах для ниши 1183 мм по замеру",
    "url": "https://mglass.pro/raboty/dushevaya-v-nishu-na-rolikah",
    "images": [
      "https://mglass.pro/objects/dushevaya-v-nishu-na-rolikah/obshchiy-vid.webp"
    ]
  }
};

const photos = [
  {
    "src": "/objects/dushevaya-v-nishu-na-rolikah/obshchiy-vid.webp",
    "alt": "Душевая после монтажа. Стёкла закрывают вход между облицованными стенами."
  },
  {
    "src": "/objects/dushevaya-v-nishu-na-rolikah/otkrytyy-trek.webp",
    "alt": "Вид сбоку на верхнюю направляющую, ролики и ручку."
  },
  {
    "src": "/objects/dushevaya-v-nishu-na-rolikah/na-zamere.webp",
    "alt": "Душевая ниша на замере. На задней стене уже уложена рельефная плитка."
  }
];

export default function ProjectStory() {
  return (<div className="project-story">
<div className="crumb wrap">
<a href="https://mglass.pro">Душевые на заказ</a> / <a href="https://mglass.pro/raboty">Наши работы</a> / Раздвижная душевая дверь на роликах для ниши 1183 мм по замеру</div>
<article>
<section className="hero">
<div className="intro">
<span className="eyebrow">НАША РАБОТА · ДЕКАБРЬ 2026</span>
<h1>Раздвижная душевая дверь на роликах для ниши 1183 мм по замеру</h1>
<p className="lead">Прозрачная дверь скользит вдоль стекла. Перед входом в душевую остаётся место, а через ограждение видна рельефная плитка.</p>
</div>
<StoryGallery photos={photos} />
<div className="summary">
<div className="facts">
<div>
<b>1183 мм</b>
<small>ширина по замеру основания</small>
</div>
<div>
<b>Раздвижная</b>
<small>дверь вдоль неподвижного стекла</small>
</div>
<div>
<b>Открытые ролики</b>
<small>на верхней направляющей</small>
</div>
<div>
<b>137 950 ₽</b>
<small>весь заказ: душевая и два зеркала</small>
</div>
</div>
<p>На замере зафиксировали ширину основания готовой ниши. После монтажа верхняя направляющая проходит от стены до стены, а створка движется параллельно неподвижному стеклу.</p>
<a className="btn" href="https://mglass.pro/?project=roliki#zayavka">Рассчитать душевую</a>
<a className="cross" href="https://www.mglass-zerkala.ru/raboty/dva-zerkala-v-prihozhey">
<img src="/objects/dushevaya-v-nishu-na-rolikah/u-vhodnoy-dveri.webp" alt="" />
<span>В прихожей этой квартиры мы установили два зеркала. Посмотреть оба изделия →</span>
</a>
</div>
</section>
<div className="copy">
<section>
<h2>Карточка объекта</h2>
<ul>
<li>Конструкция — раздвижная душевая дверь в нише.</li>
<li>Фурнитура — открытая верхняя направляющая с роликами.</li>
<li>Время монтажа — декабрь 2026 года.</li>
</ul>
</section>
<section id="chertezhi">
<h2>Чертежи объекта</h2>
<p>На нижней размерной линии замерщик записал 1183 мм по переднему краю основания. Чтобы определить ширину прохода при сдвинутой двери, нужен отдельный размер на чертеже конструкции.</p>
<figure>
<a href="/objects/dushevaya-v-nishu-na-rolikah/eskiz-zamera.webp">
<img src="/objects/dushevaya-v-nishu-na-rolikah/eskiz-zamera.webp" alt="Замер душевой ниши — лист замерщика с размерами" />
</a>
<figcaption>Замер душевой ниши. <a href="/objects/dushevaya-v-nishu-na-rolikah/eskiz-zamera.webp">Открыть эскиз в полном размере</a>
</figcaption>
</figure>
</section>
<h2>От замера до монтажа</h2>
<div className="pair">
<figure>
<img src="/objects/dushevaya-v-nishu-na-rolikah/na-zamere.webp" alt="Ниша до установки ограждения: светлая облицовка и вертикальная полоса рельефной плитки" />
<figcaption>
<strong>На замере.</strong> Плитка уже уложена. Проём открыт, в душевой ещё лежат инструменты.</figcaption>
</figure>
<figure>
<img src="/objects/dushevaya-v-nishu-na-rolikah/obshchiy-vid.webp" alt="Та же ниша после монтажа прозрачной раздвижной двери" />
<figcaption>
<strong>После монтажа.</strong> Вход закрыт прозрачным стеклом. Через него видна та же рельефная полоса на задней стене.</figcaption>
</figure>
</div>
<h2>Как устроена дверь</h2>
<p>На фотографии сверху хорошо видна металлическая направляющая с роликами. Ниже, на стекле справа, — небольшая круглая ручка. Вход расположен на приподнятом основании, а вдоль левой стены внутри душевой проходит линейный трап.</p>
<figure>
<img loading="lazy" src="/objects/dushevaya-v-nishu-na-rolikah/otkrytyy-trek.webp" alt="Раздвижная дверь душевой, вид сбоку на верхние ролики и ручку" />
<figcaption>Вид под углом. Здесь лучше различимы ролики над стеклом и ручка на подвижной створке.</figcaption>
</figure>
<section id="prohod">
<h2>Как проверить, сколько места останется для входа в душ</h2>
<p>На замере этой ниши записали 1183 мм по переднему краю основания. В замерном эскизе ширина свободного прохода при полностью открытой двери не указана. Чтобы понять, удобно ли будет заходить, попросите показать дверь в полностью открытом положении и проставить на чертеже ширину свободного входа.</p>
<figure style={{"margin": "22px 0", "padding": "16px", "background": "white", "borderRadius": "14px"}}>
<figcaption>
<strong>Вид сверху · дверь открыта</strong>
</figcaption>
<div style={{"display": "grid", "gridTemplateColumns": "55% 45%", "alignItems": "end", "borderInline": "5px solid #494640", "margin": "20px 0 10px", "paddingBlock": "6px"}}>
<div style={{"borderTop": "5px solid #557c80", "borderBottom": "5px solid #829fa2", "height": "13px"}} aria-label="Створка сдвинута вдоль неподвижного стекла">
</div>
<div style={{"textAlign": "center", "borderBottom": "2px dashed #846842", "fontSize": "14px"}}>↔ проход</div>
</div>
<small>Две линии слева — неподвижное стекло и сдвинутая створка. Пунктир справа — свободное место для входа. Пропорции условные.</small>
</figure>
<p>До согласования заказа попросите отметить на одном листе три вещи: общую ширину ниши, сторону сдвига двери и свободный проход при полном открывании. Если перед входом стоит тумба или раковина, покажите её на плане: так будет видно, с какой стороны удобнее подходить.</p>
</section>
<p>
<a href="https://mglass.pro/razdvizhnye">Посмотреть варианты раздвижных душевых</a> · <a href="https://mglass.pro/?project=roliki#zayavka">Рассчитать душевую по своим размерам</a>
</p>
<h2>Два зеркала в этой же квартире</h2>
<p>Вместе с душевой мы установили два высоких прямоугольных зеркала. Одно заняло узкий простенок, второе расположилось рядом с входной дверью.</p>
<div id="oba-zerkala" className="pair">
<figure>
<img src="/objects/dushevaya-v-nishu-na-rolikah/u-vhodnoy-dveri.webp" alt="Первое зеркало в полный рост рядом с входной дверью" />
<figcaption>
<strong>Первое зеркало — у входной двери.</strong> В полотне видна дверь с тёмным обрамлением.</figcaption>
</figure>
<figure>
<img src="/objects/dushevaya-v-nishu-na-rolikah/mezhdu-proemami.webp" alt="Второе зеркало на узком простенке между проёмами" />
<figcaption>
<strong>Второе зеркало — на узком простенке.</strong> В отражении видна противоположная часть коридора.</figcaption>
</figure>
</div>
<details>
<summary>Посмотреть простенок на замере</summary>
<div className="pair">
<figure>
<img loading="lazy" src="/objects/dushevaya-v-nishu-na-rolikah/prostenok-do.webp" alt="На замере: узкий простенок между проёмами и трубы под потолком" />
<figcaption>На замере. Справа виден открытый проём, сверху проходят коммуникации.</figcaption>
</figure>
</div>
</details>
<p>
<a href="https://www.mglass-zerkala.ru/raboty/dva-zerkala-v-prihozhey">Оба зеркала в прихожей — фотографии замера и монтажа на сайте зеркал M-Glass</a>
</p>
<section id="stoimost">
<h2>Сколько стоили душевая и два зеркала</h2>
<p>Этот объект оформляли одним заказом: в прихожей установили два зеркала, в ванной — раздвижную душевую. Общая сумма по договору составила <strong>137 950 ₽</strong>.</p>
</section>
<section>
<h2>Частые вопросы</h2>
<h3>Можно ли по размеру 1183 мм определить ширину входа?</h3>
<p>По одной этой отметке — нет. Часть ниши занимает неподвижное стекло. Проход измеряют между краем открытой двери и противоположной стороной входа.</p>
</section>
</div>
</article>
</div>);
}
