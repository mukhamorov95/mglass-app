// Прогон «кто что видит»: выводы по снимку прав из базы.
//
// Снимок отдаёт SQL-функция security_access_snapshot (политики, гранты, RLS,
// подозрительные колонки). Здесь — правила, по которым он читается. Правила
// выведены из того, что реально нашлось 22.09.2026 и стоило дня работы:
//   • политика выдана роли PUBLIC → в неё входит anon, а предикат вида
//     `not is_partner()` анонима НЕ отсекает: is_partner() построен на EXISTS,
//     а EXISTS при пустом auth.uid() даёт false;
//   • у anon остались гранты на запись — тогда RLS единственные ворота;
//   • RLS включён, а политик нет → таблица молча отдаёт пусто (или, если ворота
//     не нужны, кто-то думает, что они есть);
//   • RLS вообще выключен на таблице с деньгами или людьми;
//   • пароль/секрет хранится колонкой.

// У политик INSERT условие живёт в check, а не в using: первый прогон из-за
// этого объявил «запись без входа» там, где проверка была.
export type SnapshotPolicy = { table: string; policy: string; cmd: string; roles: string[]; using: string | null; check?: string | null }
export type SnapshotGrant = { table: string; grantee: string; privilege: string }
export type SnapshotRls = { table: string; enabled: boolean; policies: number }
export type SnapshotColumn = { table: string; column: string }

export type AccessSnapshot = {
  policies: SnapshotPolicy[]
  grants: SnapshotGrant[]
  rls: SnapshotRls[]
  suspicious_columns: SnapshotColumn[]
}

export type Severity = 'high' | 'medium' | 'low'
export type Finding = { severity: Severity; code: string; table: string; title: string; detail: string }

// Где лежат деньги и люди. Для них правила строже: тут и «RLS выключен» — высокий
// риск, а не замечание. Список ведём руками: он короткий и должен быть осознанным.
export const SENSITIVE_TABLES = new Set([
  "crm_dictation_words", // Личный словарь сотрудника; чтение своих строк по auth.uid().
  // Лаборатория ценообразования: закупочные цены, нормы, ставки, выведенные из окладов,
  // и себестоимость экспериментальных расчётов. Читает только сервер после проверки роли.
  'economics_lab_reference', 'economics_lab_reference_history',
  'economics_lab_projects', 'economics_lab_variants',
  'delivery_shipment_items',   // суммы отгруженных строк
  'client_reconciliations',    // акты сверки: долги и оплаты клиента
  'tempering_batches',         // листы на закалку: кто и когда отправил
  'tempering_batch_items',     // себестоимость закалки и продажная сумма строк
  'users', 'b2b_clients', 'b2b_client_legal_entities', 'b2b_orders', 'b2b_materials', 'b2b_inquiries',
  'materials', 'hardware_items', 'services', 'b2b_services', 'b2b_hole_prices', 'financial_settings',
  'supplier_price_rows', 'glass_price_matrix', 'purchase_orders', 'calculations',
  'commercial_proposals', 'configurator_projects', 'deals', 'deal_payments', 'payments', 'manager_stats_daily',
  'manager_stats_monthly', 'manager_day_stats', 'manager_month_plans', 'margin_edits', 'coefficients', 'process_cost_inputs', 'production_settings',
  'security_audit_runs',   // сам отчёт прогона — список дыр
  'upd_registry',          // реестр выданных УПД: номера, даты, покупатели, суммы
  'upd_series',            // первый номер серии УПД на год — задаёт бухгалтер
  'upd_downloads',         // кто и когда забрал УПД: журнал доступа, и тому, за кем он ведётся, не открыт
  'manager_schedules', 'wazzup_outgoing_messages', 'manager_coaching',
  'b2b_rates',        // закалка, кромка, мин. цены — себестоимость B2B
  'smeta_rates', 'smeta_rates_log',  // налоги, проценты чека, цели маржи сметчика — финдеталь CFO
  'deal_estimates',                  // себестоимость и цена сметчика по сделке
  'deal_estimate_requests',          // ключи заявок сметчика доступны только серверу
  'coaching_effect',  // результат человека по дням
  'installers',       // монтажники: телефоны и привязка к учёткам (кому видны адреса клиентов)
  'montage_media',    // подписи бригадиров: адрес, квартира, телефон клиента
  'review_requests',  // клиенты с телефонами для просьбы об отзыве
  'b2b_inquiry_notify', // кому уходят уведомления о заявках с телефонами клиентов
  'ivan_chat_replies', 'glasmen_chat_messages', 'avito_sales_control', 'avito_sales_dispatch', 'avito_estimate_ready', // переписка, режим и цены Ивана — только сервер
  'ivan_shadow_drafts', // черновики Ивана рядом с перепиской клиентов Авито и вилкой цены
  'b2b_inquiry_triage_settings', // порог «промышленной» заявки — коммерческое решение владельца
  'user_page_days',   // кто какие экраны открывает — поведение людей
  'user_active_minutes', // сколько минут человек реально работал в приложении
  'lead_distribution', // кому отдали заявку и почему: загрузка людей, телефоны клиентов
  'site_callback_settings', // кому АТС звонит по «Перезвоните мне» с сайта: внутренние номера людей
  'measure_requests', // адреса и телефоны клиентов, гонорар замерщика и отметка о выплате
  'measurer_schedules', // рабочее время людей
  'measurer_days_off',  // отпуска и выходные людей с причиной
  'b2b_partner_settings', // наценка точки партнёра — его коммерческая тайна
  'activity_log',     // кто менял права, пароли, реквизиты покупателя — и кому это видно
  'cfo_settings',     // постоянные расходы и ставки фондов заказа (сдельная, % продаж)
  'margin_book_rows', // расходы и маржа каждого объекта из книги «Маржа»
  'cron_runs',        // тексты ошибок кронов: внутренние адреса, имена таблиц, куски ответов
  'integration_errors', // журнал сбоев интеграций: тексты ошибок API, номера заявок
  'owner_digest_items', // утренняя сводка владельцу: долги клиентов, суммы, сверки денег
  'shop_board_cards', 'shop_board_events', // поручения цеха: кто взял, кто сорвал срок, переписка
  'pbx_calls',        // все звонки АТС: телефоны клиентов, кто и сколько говорил
  'inbound_events',   // сырые вебхуки Wazzup/АТС: тексты клиентов, телефоны, имена
  'contacts',         // клиенты розничной CRM: имена, закреплённый менеджер
  'accounting_posting_rules', // правила разнесения: ИНН поставщиков и по каким статьям мы им платим
  'accounting_posting_batches', // пачки разнесения: суммы прихода и расхода одним решением
  'contact_assignments', // журнал автораспределения клиентов по менеджерам
  'contact_reminders', // напоминания менеджера по клиенту без сделки в приложении
  'contact_channels', // телефоны, WhatsApp, Telegram клиентов
  'activities',       // лента клиента: переписка и звонки
  'crm_projector_state', // служебный курсор разбора — только сервер
  'crm_contact_summaries', // ИИ-сводка по клиенту: пересказ его переписки
  'ivan_qualifications', // квалификация Ивана: что клиент хочет, где, телефон, черновик ответа
  'deal_stage_events', // история этапов сделки: кто и когда двигал, причины отказа
  'deal_tasks', // задачи сделки: кому позвонить, результат разговора
  'service_dispatch_tasks', // назначенные отгрузки: адрес и контакт только в серверной очереди
  'crm_reply_templates', // шаблоны ответов клиентам: только сервер, правка по роли
  'crm_snapshots', // снимок сделок и задач amo: имена и телефоны клиентов — только сервер
  'client_advances',  // авансы клиентов: суммы, кто и когда заплатил вперёд
  'cashflow_subfund_plans', // план подфонда ДДС в месяц — оклады людей по именам
  'cashflow_period_snapshots', // план и факт поступлений компании по средам
  'integration_tokens', // токены внешних сервисов (Метрика) — доступ к чужим кабинетам
  'cashflow_account_balances', 'cashflow_transfers', // остатки денег на счетах и переводы между ними
  'payment_request_payments', 'fp_directives', // оплаты заявок и недельные решения о расходах
  'fp_distributions', // утверждённое распределение денег недели по фондам
  'finplan_model_versions', // утверждённые версии финмодели: оклады, постоянные, маржа
  'production_piece_marks', // кто и сколько листов сделал на этапе — выработка людей цеха
  'marketing_snapshots', // точки сквозной аналитики: расход на рекламу и цена заявки
  'mcp_oauth_clients', 'mcp_oauth_codes', 'mcp_oauth_tokens', // коннектор Claude: коды и токены входа владельца (хэши)
  'mcp_audit_log', // журнал вызовов коннектора Claude: аргументы с телефонами и адресами
])

// Новые таблицы без денег и людей — перечислены явно, с причиной. Тест
// __tests__/access/newTablesClassified.test.ts требует, чтобы каждая таблица из
// миграций с 23.09 стояла в одном из списков: «решили, что не чувствительная»
// отличается от «забыли» только записью здесь.
export const NOT_SENSITIVE_TABLES = new Set<string>([
  'content_objects', 'content_publications', 'content_metrics', // реестр публикаций маркетинга: ЖК, ссылки, UTM, просмотры — без людей и денег
  'content_topics', 'content_drafts', 'photo_edit_jobs', // контент-конвейер: темы, черновики статей, обработка фото — без людей и денег (билеты фото — только сервер)
  'avito_items', 'avito_item_stats', // наши же объявления Авито и их просмотры/контакты по дням — ни клиентов, ни денег
  'marketing_daily_stats', // визиты сайтов и счётчики заявок по каналам — агрегаты, без клиентов и денег
])

// Таблицы витрины: их публичность — замысел, а не упущение.
const PUBLIC_BY_DESIGN = new Set([
  'shower_models', 'shower_model_images', 'mirror_lighting_tabs', 'partner_types',
])

// Здесь публичное ЧТЕНИЕ разрешено осознанно (контент витрины), но запись —
// нет: правила про запись для этих таблиц продолжают работать. Разделение
// важно: иначе, добавив таблицу в исключения, мы заодно перестали бы замечать
// открытую на ней запись.
const PUBLIC_READ_OK = new Set([
  'site_work_photos',   // фото работ для сайта, отдаются только approved = true
])

const WRITE_PRIVILEGES = new Set(['INSERT', 'UPDATE', 'DELETE'])

export function isClassifiedTable(table: string): boolean {
  return SENSITIVE_TABLES.has(table) || NOT_SENSITIVE_TABLES.has(table)
    || PUBLIC_BY_DESIGN.has(table) || PUBLIC_READ_OK.has(table)
}

const isPublicRole = (roles: string[]) => roles.some(r => r === 'PUBLIC' || r === 'anon')

// Политика, выданная PUBLIC, опасна не сама по себе, а когда её условие не
// требует сессии. Проверено на живой базе: предикаты с auth.uid() / auth.role()
// / is_owner() анонима отсекают (referral_clients отдал ему 0 строк), а
// «(NOT is_partner())» — нет: is_partner() построен на EXISTS, при пустом
// auth.uid() это false, значит NOT false = true. Без этой проверки прогон
// сыпал бы 21 находкой там, где настоящих единицы.
const SESSION_BOUND = /auth\.uid\(\)|auth\.role\(\)|is_owner\(\)|current_org_id\(\)|auth\.jwt\(\)/
export function requiresSession(expr: string | null | undefined): boolean {
  return SESSION_BOUND.test(expr ?? '')
}

// Политика проверяет сессию, если это видно хотя бы в одном из двух условий:
// USING (что видно) или WITH CHECK (что можно записать).
export function policyChecksSession(p: SnapshotPolicy): boolean {
  return requiresSession(p.using) || requiresSession(p.check)
}

// Читает — r и *; пишет — *, w (update), a (insert), d (delete).
const READ_CMDS = new Set(['r', '*'])
const WRITE_CMDS = new Set(['*', 'w', 'a', 'd'])

// Условие записи называет, кого пускает: текущего пользователя (created_by =
// auth.uid()) или функцию-список ролей (is_owner(), can_edit_pricing()). «Не
// партнёр», «вошёл», «своя организация» — это весь штат: 30.09 так маржу, налог и
// закупку месяцами мог переписать любой сотрудник, а прогон молчал — он спрашивал
// только про анонима. ИЛИ с таким условием расширяет узкое до всех.
const CALLER_BOUND = /=\s*\(?\s*(select\s+)?auth\.uid\(\)|auth\.uid\(\)\s*(as\s+uid\s*\)\s*)?=|\b(is_owner|is_admin|can_edit_[a-z_]+)\(\)/i
const STAFF_WIDE = /not\s+is_partner\(\)|auth\.role\(\)|current_org_id\(\)|auth\.uid\(\)\s*(as\s+uid\s*\)\s*)?is\s+not\s+null/i
export function namesWhoWrites(expr: string | null | undefined): boolean {
  const e = expr ?? ''
  if (!CALLER_BOUND.test(e)) return false
  return !(/\bor\b/i.test(e) && STAFF_WIDE.test(e))
}

// Для INSERT решает WITH CHECK, для остальных — USING (без него Postgres берёт
// USING и как проверку новой строки).
const writeCondition = (p: SnapshotPolicy) => (p.cmd === 'a' ? p.check : p.using ?? p.check) ?? null

export function auditAccess(s: AccessSnapshot): Finding[] {
  const out: Finding[] = []

  // 1. Пароли и секреты колонками.
  for (const c of s.suspicious_columns ?? []) {
    out.push({
      severity: 'high', code: 'secret_column', table: c.table,
      title: `Секрет хранится колонкой: ${c.table}.${c.column}`,
      detail: 'Пароли и токены живут в Supabase Auth или в переменных окружения, а не в таблице: колонку читает каждый, кому видна строка.',
    })
  }

  // 2. Политики, выданные PUBLIC/anon, условие которых не требует сессии.
  // Открытость на чтение и на запись считаем ОТДЕЛЬНО: публичная витрина с
  // read-политикой не значит, что в таблицу можно писать (на этом прогон
  // ошибся в первый раз и обвинил site_work_photos и task_queue в записи).
  const openRead = new Set<string>()
  const openWrite = new Set<string>()
  for (const p of s.policies ?? []) {
    if (PUBLIC_BY_DESIGN.has(p.table) || !isPublicRole(p.roles)) continue
    if (policyChecksSession(p)) continue
    if (READ_CMDS.has(p.cmd)) openRead.add(p.table)
    if (WRITE_CMDS.has(p.cmd)) openWrite.add(p.table)
    const writes = p.cmd !== 'r'
    if (!writes && PUBLIC_READ_OK.has(p.table)) continue
    const sensitive = SENSITIVE_TABLES.has(p.table)
    out.push({
      severity: writes || sensitive ? 'high' : 'medium',
      code: writes ? 'public_write_policy' : 'public_read_policy',
      table: p.table,
      title: `${writes ? 'Запись' : 'Чтение'} без входа в систему: ${p.table} · ${p.policy}`,
      detail: `Политика выдана роли PUBLIC (в неё входит anon). Предикат «${p.using ?? '—'}» анонима не отсекает, если построен на is_partner(): EXISTS при пустом auth.uid() даёт false. Нужно TO authenticated.`,
    })
  }

  // 3. Состояние RLS: выключенный RLS — дыра сам по себе.
  const rlsOff = new Set<string>()
  for (const r of s.rls ?? []) {
    if (PUBLIC_BY_DESIGN.has(r.table)) continue
    if (!r.enabled) {
      rlsOff.add(r.table)
      out.push({
        severity: SENSITIVE_TABLES.has(r.table) ? 'high' : 'medium',
        code: 'rls_off', table: r.table,
        title: `RLS выключен: ${r.table}`,
        detail: 'Без RLS таблицу читает любой, у кого есть сессия и публичный ключ.',
      })
    }
  }

  // 4. Гранты анонима опасны там, где ворота и так открыты: политика без
  // проверки сессии или выключенный RLS. Сами по себе гранты — вторая линия:
  // в базе их сотни (дефолт Supabase), и поимённый список превратил бы отчёт
  // в шум. Их считаем одной строкой.
  const writeOpen = (t: string) => openWrite.has(t) || rlsOff.has(t)
  const readOpen  = (t: string) => openRead.has(t) || rlsOff.has(t)
  const anonWrites = (s.grants ?? []).filter(g => g.grantee === 'anon' && WRITE_PRIVILEGES.has(g.privilege) && !PUBLIC_BY_DESIGN.has(g.table))
  // Одна строка на таблицу, а не на каждое право: INSERT/UPDATE/DELETE по одной
  // таблице — это одна и та же дыра, и тремя строками она только топит остальное.
  const byTable = new Map<string, string[]>()
  for (const g of anonWrites) {
    if (!writeOpen(g.table)) continue
    byTable.set(g.table, [...(byTable.get(g.table) ?? []), g.privilege])
  }
  for (const [table, privs] of byTable) {
    out.push({
      severity: 'high', code: 'anon_write_open', table,
      title: `Аноним может писать в ${table}`,
      detail: `Права ${privs.sort().join(', ')} у anon, и ворота открыты (политика без проверки сессии или выключенный RLS). Снять грант и закрыть политику.`,
    })
  }
  const dormant = new Set(anonWrites.filter(g => !writeOpen(g.table)).map(g => g.table))
  if (dormant.size > 0) {
    out.push({
      severity: 'low', code: 'anon_write_grants_dormant', table: '—',
      title: `У анонима остались права записи на ${dormant.size} таблиц`,
      detail: 'Сейчас их держит RLS, но это вторая линия обороны, а не первая: при ослаблении любой политики они сработают. Снимать по мере ревизии: revoke insert, update, delete … from anon.',
    })
  }

  for (const g of s.grants ?? []) {
    if (g.grantee !== 'anon' || g.privilege !== 'SELECT') continue
    if (!SENSITIVE_TABLES.has(g.table) || !readOpen(g.table)) continue
    out.push({
      severity: 'high', code: 'anon_read_sensitive', table: g.table,
      title: `Аноним может читать ${g.table}`,
      detail: 'В этой таблице деньги или персональные данные, и ворота открыты. Публичный ключ лежит в коде страницы, искать его не надо.',
    })
  }

  // 5. RLS включён, а политик нет: чаще всего так и задумано (таблица только
  // для сервисного ключа), но иногда это экран, который молча показывает пусто.
  // Одной строкой, чтобы не топить важное.
  const silent = (s.rls ?? []).filter(r => r.enabled && r.policies === 0 && !PUBLIC_BY_DESIGN.has(r.table))
  if (silent.length > 0) {
    out.push({
      severity: 'low', code: 'rls_no_policies', table: '—',
      title: `RLS включён без политик: ${silent.length} таблиц`,
      detail: `Такая таблица отдаёт 200 и пустой массив — экран выглядит рабочим, просто «данных нет». Если чтение нужно с клиента, политики не хватает: ${silent.slice(0, 6).map(r => r.table).join(', ')}${silent.length > 6 ? '…' : ''}`,
    })
  }

  // 6. Запись в таблицу с деньгами или людьми, открытая всему штату. Политики
  // складываются через ИЛИ, поэтому хватает одной широкой — строка на таблицу.
  // Выданное анониму уже в п. 2, здесь — вошедшие.
  const staffWide = new Map<string, SnapshotPolicy[]>()
  for (const p of s.policies ?? []) {
    if (!SENSITIVE_TABLES.has(p.table) || !WRITE_CMDS.has(p.cmd)) continue
    if (!p.roles.some(r => r === 'authenticated' || r === 'PUBLIC')) continue
    if (isPublicRole(p.roles) && !policyChecksSession(p)) continue
    if (namesWhoWrites(writeCondition(p))) continue
    staffWide.set(p.table, [...(staffWide.get(p.table) ?? []), p])
  }
  for (const [table, ps] of staffWide) {
    out.push({
      severity: 'high', code: 'staff_wide_write', table,
      title: `Запись открыта всему штату: ${table}`,
      detail: `Политики ${ps.map(p => `«${p.policy}»`).join(', ')} пускают на запись любого вошедшего сотрудника (условие «${writeCondition(ps[0]) ?? 'нет'}»). Назвать, кого пускать: функция-список ролей (can_edit_pricing(), is_owner()) или текущий пользователь (… = auth.uid()).`,
    })
  }

  const rank: Record<Severity, number> = { high: 0, medium: 1, low: 2 }
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.table.localeCompare(b.table))
}

// Отчёт уходит в телеграм с parse_mode: HTML: один «<» в имени политики или
// в тексте ошибки — и Bot API отвергает сообщение целиком.
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function countBySeverity(f: Finding[]) {
  return {
    high: f.filter(x => x.severity === 'high').length,
    medium: f.filter(x => x.severity === 'medium').length,
    low: f.filter(x => x.severity === 'low').length,
  }
}

// Короткий отчёт владельцу: сначала сколько, потом что именно — но не всё
// подряд, иначе сообщение не читают. Полный список остаётся в базе.
export function formatReport(f: Finding[], prev?: Finding[] | null): string {
  const c = countBySeverity(f)
  if (f.length === 0) return '🔒 Прогон доступов: чисто. Ни одной находки.'

  const prevCodes = new Set((prev ?? []).map(x => `${x.code}|${x.table}`))
  const fresh = f.filter(x => !prevCodes.has(`${x.code}|${x.table}`))

  const lines = [`🔒 Прогон доступов: ${c.high} важных, ${c.medium} средних, ${c.low} мелких.`]
  if (prev && fresh.length) lines.push(`Новых с прошлого раза: ${fresh.length}.`)
  if (prev && !fresh.length) lines.push('Новых с прошлого раза нет.')
  lines.push('')
  for (const x of f.filter(x => x.severity === 'high').slice(0, 8)) lines.push(`• ${escapeHtml(x.title)}`)
  const restHigh = c.high - Math.min(c.high, 8)
  if (restHigh > 0) lines.push(`…и ещё ${restHigh} важных`)
  lines.push('', 'Полный список — «Безопасность» в админке.')
  return lines.join('\n')
}
