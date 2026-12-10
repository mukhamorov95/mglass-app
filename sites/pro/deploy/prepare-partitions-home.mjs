// Prepare a new index.html from the existing static Tilda export for review before release.
import { readFile, writeFile } from "node:fs/promises";

const [source, destination] = process.argv.slice(2);
if (!source || !destination) throw new Error("Укажите исходный index.html и путь к новой копии");
const html = await readFile(source, "utf8");
const hero = /<div class='tn-atom'\s*field='tn_text_1652717310930'>(<span[^>]*>Душевые перегородки<\/span> по вашим размерам)<\/div>/g;
if ([...html.matchAll(hero)].length !== 1 || /<h1(?:\s|>)/i.test(html)) {
  throw new Error("Разметка главной страницы изменилась. Проверьте заголовок перед подготовкой копии.");
}
const css = "<style>@media(max-width:640px){#allrecords{overflow-x:clip}} h1.tn-atom{margin:0}</style>";
const result = html.replace(hero, "<h1 class='tn-atom' field='tn_text_1652717310930'>$1</h1>").replace("</head>", css + "</head>");
await writeFile(destination, result, { flag: "wx" });
