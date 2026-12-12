import Link from "next/link";
import { Story, articleMeta } from "@/components/Reading";
import { PRICES, PRICE_TERMS } from "@/content/prices.generated";
import { rub, lowTurnkey } from "@/lib/prices";

export const metadata = articleMeta("price","Пять примеров расчёта душевых в Москве. Что входит в цену, сколько стоит монтаж в ЖК «Суббота» и как сравнить две сметы.");
export default function Price() {
  return <Story id="price" intro={`В Москве стационарное стекло с замером и монтажом у MGLASS стоит от ${rub(lowTurnkey(["walkin"]))}. Для ниши с распашной дверью ориентир — от ${rub(lowTurnkey(["niche"],"swing"))}. Доставка оплачивается отдельно.`} service="/ceny" related={["sub","door"]}>
    <h2>Пять вариантов для разных ванных</h2>
    <p>В первом столбце цен учтены стекло и фурнитура. Во втором — ещё и замер с монтажом. Все примеры рассчитаны для базовой комплектации. Условия расчёта — {PRICE_TERMS}.</p>
    <table className="w-full text-left text-sm tabular-nums sm:text-base">
      <thead><tr><th>Конструкция</th><th>Изделие</th><th>Под ключ</th></tr></thead>
      <tbody>{PRICES.filter(p=>p.tier==="budget").map(p=><tr key={p.model} className="border-t border-line">
        <th scope="row" className="py-4 pr-1">{p.kind==="walkin"?"Без двери":(p.kind==="corner"?"Угол":"Ниша")+(p.opening==="swing"?", на петлях":", на роликах")}<span className="block font-normal text-muted">{p.size}</span></th>
        <td className="pr-1">от {rub(p.from)}</td><td>от {rub(p.turnkeyFrom)}</td>
      </tr>)}</tbody>
    </table>
    <p>Обратите внимание на ширину. В таблице распашная дверь рассчитана для метровой ниши, раздвижная — для полутораметровой. Разница в цене двух строк сама по себе не показывает доплату за ролики.</p>
    <h2>За что заплатили в ЖК «Суббота»</h2>
    <p>Для ниши 1434 × 2100 мм выбрали осветлённое стекло 8 мм и фурнитуру в цвете «золото браш». В предложении от 17 сентября 2026 года стекло с фурнитурой стоило 119 500 ₽, монтаж — 13 000 ₽. Вместе — <strong>132 500 ₽</strong>. Это цена конкретного ограждения с установкой. <Link href="/raboty/dushevaya-v-nishu-zhk-subbota">Посмотреть чертёж и фотографии</Link>.</p>
    <h2>Как сравнить предложения по своей ванной</h2>
    <p>Попросите посчитать одинаковый проём, высоту, вид стекла и цвет фурнитуры. Отдельно уточните стоимость выезда, доставки до дома, подъёма на этаж и установки. В MGLASS стоимость замера засчитываем при заказе под ключ с монтажом.</p>
    <p>Для предварительного расчёта достаточно общего фото и примерной ширины. Если рядом с душем стоит тумба, захватите её в кадр. Так можно сразу обсудить открывание двери и <Link href="/vopros/shirina-vhoda-v-dushevuyu">ширину входа</Link>.</p>
  </Story>;
}
