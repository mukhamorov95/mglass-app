import { ArticleData, Related } from "@/components/Reading";
import StoryGallery from "../dushevaya-v-nishu-na-rolikah/StoryGallery";
import "../dushevaya-v-nishu-na-rolikah/story.css";
import "./layout.css";

export const metadata = { title: "Стеклянная душевая в ЖК «Суббота» с распашной дверью и фурнитурой под золото", description: "Душевая в ЖК «Суббота»: фото до и после монтажа, чертёж, фурнитура и стоимость ограждения.", alternates: { canonical: "https://mglass.pro/raboty/dushevaya-v-nishu-zhk-subbota" } };
const mirrorStoryUrl = "https://www.mglass-zerkala.ru/raboty/zerkala-s-podsvetkoj-zhk-subbota";

const photos = [
  {
    "src": "/objects/dushevaya-v-nishu-zhk-subbota/gotovaya.webp",
    "alt": "После монтажа. Фурнитура ограждения в тон смесителю."
  },
  {
    "src": "/objects/dushevaya-v-nishu-zhk-subbota/na-zamere.webp",
    "alt": "На замере. Ниша с готовой отделкой и линейным сливом."
  },
  {
    "src": "/objects/dushevaya-v-nishu-zhk-subbota/obrazets.webp",
    "alt": "Образец стекла и отделки «золото браш»."
  }
];
export default function SubbotaStory() {
  return (<div className="project-story subbota">
<div className="crumb wrap">
<a href="https://mglass.pro">Душевые на заказ</a> / <a href="https://mglass.pro/raboty">Наши работы</a> / Душевая в ЖК «Суббота»</div>
<ArticleData id="sub" />
<article>
<section className="hero">
<div className="intro">
<span className="eyebrow">НАША РАБОТА · ЖК «СУББОТА», ДОНСТРОЙ</span>
<h1>Стеклянная душевая в ЖК «Суббота» с распашной дверью и фурнитурой под золото</h1>
<p className="lead">За прозрачным стеклом видна золотистая прожилка на чёрной стене. Тот же оттенок повторяется в лейке душа, петлях и длинной ручке двери.</p>
</div>
<StoryGallery photos={photos} />
<div className="summary">
<div className="facts">
<div>
<b>1434 × 2100 мм</b>размер ограждения</div>
<div>
<b>650 мм</b>ширина створки</div>
<div>
<b>119 500 ₽</b>изделие с фурнитурой</div>
<div>
<b>13 000 ₽</b>монтаж на объекте</div>
</div>
<aside id="zerkala" className="mirror-note">
  <strong>На этом объекте мы также изготовили зеркала с подсветкой</strong>
  <p>На сайте «M-Glass Зеркала» собрали фотографии, чертежи и цены зеркал из этого заказа.</p>
  <a href={mirrorStoryUrl}>Посмотреть зеркала в ЖК «Суббота» <span aria-hidden="true">→</span></a>
</aside>
<p>В ванной уже стояли верхний душ и смеситель. Мы закрыли нишу двумя секциями из осветлённого закалённого стекла толщиной 8 мм. Слева установили дверь, справа — неподвижное полотно. По расчёту за сентябрь 2026 года душевая с монтажом обошлась в <strong>132 500 ₽</strong>.</p>
<a className="btn" href="https://mglass.pro/?project=subbota#zayavka">Рассчитать свою душевую</a>
</div>
</section>
<section className="copy">
<h2>Карточка объекта</h2>
<dl>
<dt>Где</dt>
<dd>ЖК «Суббота», район Беговой, Москва</dd>
<dt>Что установили</dt>
<dd>Прямое ограждение в нишу с распашной дверью</dd>
<dt>Размеры</dt>
<dd>Ширина 1434 мм, высота 2100 мм</dd>
<dt>Материалы</dt>
<dd>Осветлённое закалённое стекло 8 мм, фурнитура «золото браш»</dd>
</dl>
</section>
<section className="copy">
<h2>Чертёж душевой</h2>
<p>Душевая показана в нижней части листа. Слева дан вид спереди, справа — сборка с обозначениями фурнитуры. На плане сверху дуга показывает, как дверь открывается внутрь. По этому виду удобно проверить, хватит ли места для хода створки.</p>
<figure>
<img src="/objects/dushevaya-v-nishu-zhk-subbota/chertezh.webp" alt="Чертежи заказа. Внизу — размеры душевой, план открывания и расположение фурнитуры." width="1600" height="3572" />
<figcaption>Чертежи заказа. Внизу — размеры душевой, план открывания и расположение фурнитуры.</figcaption>
</figure>
</section>
<section className="copy">
<h2>Ниша на замере и после монтажа</h2>
<figure>
<img src="/objects/dushevaya-v-nishu-zhk-subbota/na-zamere.webp" alt="На замере. Ниша с готовой отделкой и линейным сливом." width="960" height="1280" />
<figcaption>На замере. Ниша с готовой отделкой и линейным сливом.</figcaption>
</figure>
<p>На снимке с замера виден передний край светлого подиума. В глубине, вдоль тёмной стены, уже установлен линейный слив. На следующем фото можно сравнить тот же участок после установки стекла.</p>
<figure>
<img src="/objects/dushevaya-v-nishu-zhk-subbota/gotovaya.webp" alt="После монтажа. Фурнитура ограждения в тон смесителю." width="1044" height="1507" />
<figcaption>После монтажа. Фурнитура ограждения в тон смесителю.</figcaption>
</figure>
</section>
<section className="copy">
<h2>Как подобрали фурнитуру под смеситель</h2>
<figure>
<img src="/objects/dushevaya-v-nishu-zhk-subbota/obrazets.webp" alt="Образец стекла и отделки «золото браш»." width="960" height="1280" />
<figcaption>Образец стекла и отделки «золото браш».</figcaption>
</figure>
<p>На замер привезли образец — полоску металла с направленной шлифовкой рядом с прозрачным стеклом. На месте видно, как оттенок выглядит при свете ванной. Для этого заказа выбрали «золото браш».</p>
</section>
<section className="copy">
<h2>Как устроена дверь</h2>
<p>Если смотреть из ванной, петли находятся на левой стене. Справа от двери стоит неподвижное стекло с верхней штангой. Когда дверь закрывается, две секции сходятся на магнитном уплотнителе. Снизу предусмотрен порог, а на створке — горизонтальная ручка, на которую можно повесить полотенце.</p>
</section>
<section className="copy">
<h2 id="stoimost">Сколько стоила душевая</h2>
<p>Стоимость по коммерческому предложению от 17 сентября 2026 года.</p>
<dl>
<dt>Ограждение со стеклом и фурнитурой</dt>
<dd>119 500 ₽</dd>
<dt>Монтаж</dt>
<dd>13 000 ₽</dd>
<dt>Итого за изделие и установку</dt>
<dd>
<strong>132 500 ₽</strong>
</dd>
</dl>
</section>
<section className="copy">
<h2>В этом же заказе — зеркала с подсветкой</h2>
<figure>
<img src="/objects/dushevaya-v-nishu-zhk-subbota/zerkalo.webp" alt="Большая ванная. Светящаяся рамка зеркала над тумбой и мягкая подсветка стены." width="1044" height="1507" />
<figcaption>Большая ванная. Светящаяся рамка зеркала над тумбой и мягкая подсветка стены.</figcaption>
</figure>
<p>Для большой ванной мы сделали зеркало 1380 × 1000 мм с двумя подсветками, для малого санузла — зеркало 700 × 950 мм с чёрным матовым торцом. <a href={mirrorStoryUrl}>Все зеркала этого заказа с фотографиями, чертежами и ценами →</a>
</p>
</section>
<section className="copy">
<h2>Частые вопросы</h2>
<h3>650 мм — это ширина входа?</h3>
<p>Это ширина створки по чертежу. Если вам важна конкретная ширина свободного прохода, её стоит отдельно указать при расчёте.</p>
<h3>Куда открывается дверь в этой ванной?</h3>
<p>Внутрь душевой, в сторону левой стены. Траектория показана на плане под фронтальным видом.</p>
<h3>Что прислать для расчёта похожей душевой?</h3>
<p>Ширину ниши, желаемую высоту и общий снимок со стороны входа. На фото желательно захватить подиум и ближайшую сантехнику, чтобы обсудить сторону открывания.</p>
</section>
<section className="copy">
<h2>Что мы делаем по этой теме</h2>
<p>
<a href="https://mglass.pro/dver-v-nishu">Стеклянные двери в нишу</a>
</p>
<p>
<a href="https://mglass.pro/raboty/dushevaya-v-nishu-na-rolikah">Ещё одна наша работа — душевая в нише с дверью на роликах</a>
</p>
</section>
<section className="copy">
<h2>Хотите такую же душевую?</h2>
<p>Пришлите фото своей ванной. Рассчитаем ограждение по вашим размерам и укажем монтаж отдельной строкой.</p>
<a className="btn" href="https://mglass.pro/?project=subbota#zayavka">Рассчитать свою душевую</a>
</section>
</article>
<Related ids={["door","price"]} />
</div>);
}
