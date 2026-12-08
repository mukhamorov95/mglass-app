# mglass.pro — сайт душевых перегородок

Тот же движок, что `sites/zerkala` (принципы — `docs/site-pro/PRINCIPLES.md`).

- `npm run dev` — http://localhost:3200
- `npm run build:static` — готовые файлы в `out/` для хостинга reg.ru (с `.htaccess` и 301 со старых адресов Tilda)
- `npm run deploy` — сухой прогон выкладки; `bash scripts/deploy-ssh.sh --apply` — залить. Первая выкладка = переключение домена с Tilda, только по «да» владельца.
- Превью на Vercel — проект `mglass-pro` (корень `sites/pro`), закрыто от индексации (`SITE_INDEXABLE` не задан).
- Цены квиза — `content/prices.generated.ts` (движок душевых), счётчик заказов — `content/stats.generated.ts` (`npx tsx scripts/site-pro-stats.ts --write` из mglass-app).
