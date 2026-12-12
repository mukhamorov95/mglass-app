import corner from "@/assets/photos/dushevaya-13534.jpg";

export const readings = {
  sub: { path: "/raboty/dushevaya-v-nishu-zhk-subbota", title: "Стеклянная душевая в ЖК «Суббота» с распашной дверью и фурнитурой под золото", image: "/objects/dushevaya-v-nishu-zhk-subbota/gotovaya.webp", caption: "Распашная дверь и неподвижное стекло в нише 1434 мм", date: "2026-12-12" },
  roll: { path: "/raboty/dushevaya-v-nishu-na-rolikah", title: "Раздвижная душевая дверь на роликах для ниши 1183 мм по замеру", image: "/objects/dushevaya-v-nishu-na-rolikah/obshchiy-vid.webp", caption: "Дверь сдвигается вдоль неподвижного стекла", date: "2026-12-12" },
  corner: { path: "/raboty/uglovaya-dushevaya-u-tumby", title: "Угловая душевая с чёрными роликами рядом с тумбой", image: corner.src, caption: "Справа от душевой — тумба с раковиной, слева — подвесной унитаз", date: "2026-12-12" },
  price: { path: "/vopros/stoimost-dushevoy-pod-klyuch", title: "Сколько стоит душевая перегородка под ключ в Москве в 2026 году?", image: "/objects/dushevaya-v-nishu-zhk-subbota/gotovaya.webp", caption: "ЖК «Суббота». Стекло, фурнитура и монтаж по смете — 132 500 ₽", date: "2026-12-12" },
  door: { path: "/vopros/raspashnaya-ili-razdvizhnaya", title: "Какую дверь выбрать для душевой — распашную или раздвижную?", image: "/objects/dushevaya-v-nishu-na-rolikah/otkrytyy-trek.webp", caption: "Верхняя направляющая и ролики раздвижной двери", date: "2026-12-12" },
  width: { path: "/vopros/shirina-vhoda-v-dushevuyu", title: "Какой ширины нужен вход в душевую?", image: "/objects/dushevaya-v-nishu-na-rolikah/prohod.webp", caption: "Схема открывания. При ширине ниши 1183 мм проход составляет 560 мм", date: "2026-12-12" },
};
export type Reading = keyof typeof readings;
