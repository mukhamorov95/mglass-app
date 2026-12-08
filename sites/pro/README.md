# mglass.pro — сайт душевых перегородок

Тот же движок, что `sites/zerkala` (принципы — `docs/site-pro/PRINCIPLES.md`).

- `npm run dev` — http://localhost:3200
- `npm run build:static` — готовые файлы в `out/`. С 08.12.2026 сайт живёт на российском сервере Рег.облака (тот же, что вход app.mglass.pro), nginx — `deploy/nginx-mglass-pro.conf` (301 со старых адресов Tilda там же)
- `npm run deploy` — сухой прогон выкладки; `bash scripts/deploy-ssh.sh --apply` — залить. Ключ и адрес — `~/.config/mglass-deploy/pro.env` (`DEPLOY_KEY`).
- Превью на Vercel — проект `mglass-pro` (корень `sites/pro`), закрыто от индексации (`SITE_INDEXABLE` не задан).
- Цены квиза — `content/prices.generated.ts` (движок душевых), счётчик заказов — `content/stats.generated.ts` (`npx tsx scripts/site-pro-stats.ts --write` из mglass-app).
