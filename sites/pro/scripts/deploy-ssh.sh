#!/usr/bin/env bash
# Выкладка out/ сайта mglass.pro по SSH-ключу — как у сайта зеркал (sites/zerkala).
# С 08.12.2026 сайт живёт на российском сервере Рег.облака (тот же, что вход app.mglass.pro),
# nginx — deploy/nginx-mglass-pro.conf. Ключ — DEPLOY_KEY в pro.env.
# Без флага — только показывает, что изменится; заливает с --apply.
# Хост, пользователь и каталог сайта — в ~/.config/mglass-deploy/pro.env, не в репозитории.
# Каждая новая страница выходит на сайт только после отдельного «да» владельца на её текст.
set -euo pipefail
# ПЕРВАЯ выкладка = переключение домена с Tilda: только по отдельному «да» владельца.

cd "$(dirname "$0")/.."
CONF_DIR="${MGLASS_DEPLOY_DIR:-$HOME/.config/mglass-deploy}"
case "$CONF_DIR" in *" "*) echo "Путь к ключу без пробелов: $CONF_DIR"; exit 1 ;; esac
# shellcheck disable=SC1091
source "$CONF_DIR/pro.env"
: "${DEPLOY_HOST:?}" "${DEPLOY_USER:?}" "${DEPLOY_PATH:?}"

APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1

[ -f out/sitemap.xml ] || { echo "Нет out/ — сначала npm run build:static"; exit 1; }

# Карта сайта должна быть из той же сборки, что и правка дат (08.12 ушла карта с датой 19.11).
updated=$(sed -n 's/.*contentUpdated: "\([0-9-]*\)".*/\1/p' lib/site.ts)
grep -q "<lastmod>$updated" out/sitemap.xml || { echo "В out/sitemap.xml нет lastmod $updated — пересоберите из смерженного main"; exit 1; }

git fetch -q origin main
# Main двигают соседние сессии — сверяем только папку сайта.
if ! git diff --quiet HEAD origin/main -- . || [ -n "$(git status --porcelain -- .)" ]; then
  echo "Внимание: папка сайта не равна origin/main или в ней есть незакоммиченные правки"
  [ "$APPLY" = 1 ] && { echo "Выкладка только из смерженного main"; exit 1; }
fi

KEY="${DEPLOY_KEY:-$CONF_DIR/regru_pro}"
case "$KEY" in *" "*) echo "Путь к ключу без пробелов: $KEY"; exit 1 ;; esac
SSH=(ssh -o BatchMode=yes -o IdentitiesOnly=yes -i "$KEY"
     -o UserKnownHostsFile="$CONF_DIR/known_hosts" -o StrictHostKeyChecking=yes)
RSYNC=(rsync -rlzc --delete-after --exclude=.htaccess --itemize-changes -e "${SSH[*]}")
TARGET="$DEPLOY_USER@$DEPLOY_HOST:${DEPLOY_PATH:?}/"

if [ "$APPLY" = 0 ]; then
  changes=$("${RSYNC[@]}" --dry-run out/ "$TARGET")
  echo "Новые страницы (уйдут в публикацию):"
  echo "$changes" | awk '$1 ~ /^<f\+/ && $2 ~ /\.html$/ {print "  + " $2}'
  echo "Изменённые страницы:"
  echo "$changes" | awk '$1 ~ /^<f[^+]/ && $2 ~ /\.html$/ {print "  ~ " $2}'
  echo "Всего файлов к передаче: $(echo "$changes" | grep -c '^<f' || true). Залить: bash scripts/deploy-ssh.sh --apply"
  exit 0
fi

sent=$("${RSYNC[@]}" out/ "$TARGET")
echo "Передано файлов: $(echo "$sent" | grep -c '^<f' || true)"

site=$(sed -n 's/.*NEXT_PUBLIC_SITE_URL=\([^ ]*\).*/\1/p' package.json)
site=${site:-https://mglass.pro}
# curl запускается на самом сервере: VPN на Маке (Happ) резолвит домен на своём узле и 08.12 после
# переезда отдавал старый Tilda даже при --resolve на наш IP
host=${site#https://}
C=(chk)
chk() { "${SSH[@]}" "$DEPLOY_USER@$DEPLOY_HOST" "curl -s --resolve $host:443:127.0.0.1 $(printf '%q ' "$@")"; }
bad=0
for u in $("${C[@]}" "$site/sitemap.xml?cb=$(date +%s)" | grep -o '<loc>[^<]*' | sed 's/<loc>//'); do
  code=$("${C[@]}" -o /dev/null -w '%{http_code}' -H 'Cache-Control: no-cache' "$u")
  [ "$code" = 200 ] || { echo "  $code $u"; bad=$((bad + 1)); }
done
echo "Адреса sitemap не 200: $bad"
# Старые адреса Tilda должны отдавать 301 на живые страницы
for p in /promo /page30665261.html /policy-none; do
  code=$("${C[@]}" -o /dev/null -w '%{http_code}' "$site$p")
  [ "$code" = 301 ] || { echo "  $code $site$p (ждали 301)"; bad=$((bad + 1)); }
done
[ "$bad" = 0 ]
