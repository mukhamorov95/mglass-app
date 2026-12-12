// Реестр ИИ-агентов M-Glass — единственный список, кто есть в команде и за что отвечает.
//
// Правило: у каждого агента ОДНА функция (поле role), и она не повторяет чужую.
// Экран /admin/agents строится из этого списка; тест __tests__/agents/registry.test.ts
// проверяет, что функции не дублируются, файлы инструкций существуют, а расписание
// совпадает с vercel.json. Новый агент = строка здесь + отчёт о работе (lib/agentMemory
// markAgentRun для кода, scripts/agent-report.mjs для агентов Claude Code).
//
// Формула агента: модель + инструкция + инструменты + цикл + память + проверка.
// Пустая строка в formula = звена нет; экран показывает его красным как долг.

export type AgentKind = 'background' | 'on-demand' | 'claude-code'

/** Откуда экран берёт «работает / сделал сегодня». */
export type StatusSource =
  | 'agent_settings'  // agent_settings + agent_logs (кроны-агенты, отчёты по вызову)
  | 'cron_runs'       // журнал cron_runs (кроны без модели и «Рекомендации»)
  | 'ivan'            // события Ивана в crm_lead_events

export type AgentFormula = {
  model: string
  instruction: string
  tools: string
  loop: string
  memory: string
  check: string
}

export type AgentDef = {
  key: string
  name: string
  emoji: string
  /** Одна функция агента. Уникальна в реестре. */
  role: string
  kind: AgentKind
  /** Пишет ли клиентам или партнёрам наружу. */
  writesOutside: boolean
  formula: AgentFormula
  /** Расписание в UTC (как в vercel.json). */
  crons?: string[]
  cronPath?: string
  /** Через сколько часов тишины фоновый агент считается «молчит». */
  maxQuietHours?: number
  status: StatusSource
  cronJob?: string
  /** Чьи функции агент забрал при чистке дублей. */
  absorbed?: string
  /** Расписание агента Claude Code (облачная задача по расписанию, не крон Vercel) — для карточки. */
  schedule?: string
}

export const AGENTS: AgentDef[] = [
  // ── Фоновые: работают сами по расписанию или по событию ─────────────────────
  {
    key: 'morning-briefing', name: 'Утренний брифинг', emoji: '☀️',
    role: 'Одна сводка владельцу в 09:05 МСК: деньги, продажи, цех, что ждёт решения. Плановые отчёты кронов и агентов приходят сюда строкой, отдельным сообщением — только авария',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'не нужна — считает код',
      instruction: 'app/api/cron/morning-briefing/route.ts',
      tools: 'чтение Supabase (деньги, цех, активность) + накопленные отчёты owner_digest_items (lib/ownerDigest.ts)',
      loop: 'один проход по расписанию',
      memory: 'не нужна',
      check: 'суммы из тех же функций, что /cfo и /ceo (lib/money/receivables)',
    },
    crons: ['5 6 * * *'], cronPath: '/api/cron/morning-briefing', maxQuietHours: 26,
    status: 'cron_runs', cronJob: 'morning-briefing',
    absorbed: 'chief-of-staff (бумажный агент из ai/agents — описывал этот же брифинг)',
  },
  {
    key: 'ceo', name: 'Динамика B2B', emoji: '📊',
    role: 'Сравнивает запуски и отметки оплаты внешних заказов за две полные недели. Предлагает, что проверить в продажах.',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'Расчёт без модели',
      instruction: 'app/api/cron/agent-ceo/route.ts — сравнение двух периодов',
      tools: 'Запущенные заказы B2B, отметки оплаты, утренняя сводка',
      loop: 'Каждое утро за 14 завершённых дней по Москве',
      memory: 'agent_settings.memory.weekly_comparison',
      check: 'Сверка с заказами, отдельно проверяются поступления в банке',
    },
    crons: ['30 5 * * *'], cronPath: '/api/cron/agent-ceo', maxQuietHours: 26,
    status: 'agent_settings',
    absorbed: 'Аналитик (analyst) — в 8:00 UTC считал те же цифры B2B и слал отдельное сообщение',
  },
  {
    key: 'production', name: 'Максим, производство', emoji: '🏭',
    role: 'Сроки и узкие места цеха: просроченные заказы, переделки, загрузка — строкой в блоке «Цех» утренней сводки',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'fast (lib/aiModels.ts)',
      instruction: 'app/api/cron/agent-production/route.ts — системный промпт',
      tools: 'нет: данные цеха собирает код',
      loop: 'один вызов модели',
      memory: 'agent_settings.memory: история просрочек',
      check: 'цифры в ответе сверяются с исходными (lib/agents/numberCheck.ts)',
    },
    crons: ['20 5 * * *'], cronPath: '/api/cron/agent-production', maxQuietHours: 26,
    status: 'agent_settings',
  },
  {
    key: 'catalog', name: 'Наполнитель справочников', emoji: '🧠',
    role: 'Находит пробелы в справочниках и предлагает позиции; в базу — только после одобрения',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'fast; разбор прайса PDF — smart',
      instruction: 'app/api/cron/agent-catalog/route.ts — системный промпт',
      tools: 'чтение справочников, загрузка прайса PDF, кнопки «одобрить/отклонить»',
      loop: 'один вызов модели, решение — человек',
      memory: 'agent_settings.memory.pending_approvals',
      check: 'одобрение владельца на каждую позицию',
    },
    crons: ['30 8 * * *'], cronPath: '/api/cron/agent-catalog', maxQuietHours: 26,
    status: 'agent_settings',
  },
  {
    key: 'revenue', name: 'Догонялка', emoji: '💰',
    role: 'Черновик напоминания менеджеру по расчёту, на который клиент не ответил (клиенту сам не пишет)',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'fast (lib/aiModels.ts)',
      instruction: 'app/api/cron/agent-revenue/route.ts — системный промпт',
      tools: 'чтение расчётов; отправка черновика менеджеру в Telegram',
      loop: 'один вызов на расчёт, не больше max_per_run',
      memory: 'agent_settings.memory: последний обработанный расчёт, счётчики',
      check: 'цена в черновике — из расчёта, модель её не придумывает',
    },
    crons: ['0 9 * * *'], cronPath: '/api/cron/agent-revenue', maxQuietHours: 26,
    status: 'agent_settings',
  },
  {
    key: 'vlad', name: 'Личный советник', emoji: '🧭',
    role: 'Разбор личного контура владельца: долги, задачи по ролям, дисциплина — дважды в день',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'flagship (lib/aiModels.ts)',
      instruction: 'app/api/cron/agent-vlad/route.ts — системный промпт',
      tools: 'нет: снимок контура и симуляции долгов считает код',
      loop: 'один вызов, ответ строго по схеме (инструмент advice)',
      memory: 'vlad_advice — прошлые разборы',
      check: 'цифры в ответе сверяются со снимком (lib/agents/numberCheck.ts)',
    },
    crons: ['0 6 * * *', '0 16 * * *'], cronPath: '/api/cron/agent-vlad', maxQuietHours: 14,
    status: 'agent_settings',
  },
  {
    key: 'recommendations', name: 'Рекомендации', emoji: '🎯',
    role: 'Предложения изменений в бизнесе с доказательствами из данных; решает владелец кнопкой',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'flagship5 (lib/aiModels.ts)',
      instruction: 'lib/ai/recommendations.ts',
      tools: 'факты из базы (lib/ai/recFacts.ts), база знаний',
      loop: 'генерация → перепроверка доказательств → решение владельца',
      memory: 'решения владельца и системные факты (systemFacts)',
      check: 'числа без доказательства отбрасываются (recEvidence.unverifiedNumbers) + тесты',
    },
    crons: ['0 6 * * *'], cronPath: '/api/cron/ai-recommendations', maxQuietHours: 26,
    status: 'cron_runs', cronJob: 'ai-recommendations',
  },
  {
    key: 'sales-monitor', name: 'Монитор продаж', emoji: '📈',
    role: 'Вечерний отчёт об активности каждого менеджера: звонки, сообщения, зависшие сделки',
    kind: 'background', writesOutside: false,
    formula: {
      model: 'не нужна — считает код',
      instruction: 'lib/salesMonitor.ts',
      tools: 'amoCRM только чтение',
      loop: 'один проход по расписанию',
      memory: 'не нужна',
      check: 'зоны воронки — строго по таблице SYSTEM.md',
    },
    crons: ['0 15 * * 1-5'], cronPath: '/api/cron/sales-monitor', maxQuietHours: 74,
    status: 'agent_settings',
    absorbed: 'sales-director (бумажный агент из ai/agents — описывал этот же мониторинг)',
  },
  {
    key: 'ivan', name: 'Иван', emoji: '💬',
    role: 'ИИ-менеджер по продажам: отвечает клиентам (сейчас канал — чат Авито), собирает портрет и передаёт менеджеру. Единственный, кто пишет клиентам',
    kind: 'background', writesOutside: true,
    formula: {
      model: 'flagship (lib/aiModels.ts)',
      instruction: 'lib/ai-tools/avitoManagerRuntime.ts — PERSONA',
      tools: 'база продаж /ai/knowledge (вся, с опытом менеджеров), калькулятор (цена — только кодом), передача менеджеру',
      loop: 'один ход на сообщение клиента; напоминания замолчавшим — крон avito-followup',
      memory: 'переписка, флаги портрета, примеры ответов менеджеров',
      check: 'стражи в коде (avitoGuards) + прогон реальных переписок scripts/evals/ivan',
    },
    crons: ['0 11 * * 1-6'], cronPath: '/api/cron/avito-followup', maxQuietHours: 48,
    status: 'ivan',
    absorbed: 'Напоминания Ивана (avito-followup) — это часть Ивана, а не отдельный агент',
  },

  // ── По вызову: работают, когда их зовёт человек ────────────────────────────
  {
    key: 'manager-assistant', name: 'Ассистент менеджера', emoji: '🧑‍💼',
    role: 'Отвечает менеджеру на вопросы о материалах, расчётах и скриптах продаж в /ai-assistant',
    kind: 'on-demand', writesOutside: false,
    formula: {
      model: 'smart (lib/aiModels.ts)',
      instruction: 'lib/salesManagerPrompt.ts + скрипты и бонусы + база знаний команды (ai_knowledge, опыт Александры)',
      tools: 'материалы, финнастройки, история расчётов, расчёт по номеру, запись пробела базы знаний',
      loop: 'цикл с инструментами, не больше 8 шагов (lib/ai/managerAssistant.ts)',
      memory: 'база знаний /ai/knowledge (пополняется владельцем) + пробелы ai_knowledge_gaps',
      check: 'scripts/evals/manager-assistant — 22 ситуации из переписок, жёсткие правила',
    },
    status: 'agent_settings',
  },
  {
    key: 'proposal-engineer', name: 'Инженер КП', emoji: '📐',
    role: 'Черновик коммерческого предложения из расчёта; цену считает калькулятор, не модель',
    kind: 'on-demand', writesOutside: false,
    formula: {
      model: 'не нужна для цены — quickCalc; модель только собирает текст',
      instruction: 'ai/agents/proposal-engineer-agent.md',
      tools: 'quickCalc, правила цен, генерация черновика (lib/ai-tools)',
      loop: 'расчёт → черновик → одобрение в /admin/ai-proposals',
      memory: 'agent_action_log',
      check: 'одобрение человека перед отправкой',
    },
    status: 'agent_settings',
  },
  {
    key: 'smetchik', name: 'Сметчик B2B и B2C', emoji: '🧮',
    role: 'Смета по сделке: строки себестоимости по фото, замерам и чертежам → черновик КП; цену считает код по формуле сметчика',
    kind: 'on-demand', writesOutside: false,
    formula: {
      model: 'Claude владельца, задача «Сметчик»: запуск по кнопке «Передать сметчику» и раз в час (подписка, без ключа API)',
      instruction: 'docs/smetchik/AGENT.md + методика docs/smetchik/PLAN.md',
      tools: 'коннектор M-Glass: smeta_take, smeta_queue, deal_brief, deal_images, smeta_prices, factory_cost, smeta_ask, smeta_estimate, smeta_rules, smeta_learn',
      loop: 'очередь → пакет сделки → фото → вопросы менеджеру → смета → черновик КП (менеджер проверяет)',
      memory: 'раздел «Сметы» на /ai/knowledge — общий для всей программы; пополняется сам: слово владельца сразу, поправки менеджеров — после «да»',
      check: 'цену считает priceDealLines (lib/smeta), модель только строки себестоимости; эталоны __tests__/smeta',
    },
    status: 'agent_settings',
  },
  {
    key: 'scan-design', name: 'Сканер дизайн-проектов', emoji: '🔍',
    role: 'Находит зеркала и стекло в PDF дизайн-проекта и выписывает позиции',
    kind: 'on-demand', writesOutside: false,
    formula: {
      model: 'smart (lib/aiModels.ts)',
      instruction: 'app/api/ai/scan-design/route.ts — SYSTEM',
      tools: 'страницы проекта картинками',
      loop: 'одна пачка страниц за вызов, повторный поиск с подсказкой',
      memory: 'уроки ошибок (scripts/scan-lessons.mjs) подмешиваются в промпт',
      check: '',
    },
    status: 'agent_settings',
  },

  // ── Агенты Claude Code: работают в сессиях разработки ──────────────────────
  {
    key: 'crm', name: 'Агент CRM', emoji: '🗂️',
    role: 'Ежедневный обход розничной CRM, починка и рост по лестнице уровней docs/CRM_LEVELS.md',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'opus', instruction: '.claude/agents/crm.md',
      tools: 'код, SQL, Vercel-логи, тесты; без отправки клиентам',
      loop: 'обход по таблице проверок → починка через PR',
      memory: 'docs/CRM_LEVELS.md, отчёт в приложение (scripts/agent-report.mjs)',
      check: 'npx vitest run __tests__/crm + ревьюер инвариантов',
    },
    schedule: 'Каждый день в 07:37 МСК — утренний обход (облачная задача «Агент CRM — утренний обход»)',
    status: 'agent_settings',
  },
  {
    key: 'invariant-reviewer', name: 'Ревьюер инвариантов', emoji: '🛡️',
    role: 'Проверяет каждый PR на пять правил проекта до мержа: amo только чтение, цена кодом, CFO, изоляция, service-role',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'opus', instruction: '.claude/agents/invariant-reviewer.md',
      tools: 'только чтение: git diff, Read, Grep',
      loop: 'по одному правилу на проход',
      memory: 'docs/WORKING_RULES.md §1',
      check: 'вердикт со ссылкой на строку дифа',
    },
    status: 'agent_settings',
  },
  {
    key: 'ivan-quality', name: 'Контролёр Ивана', emoji: '🧪',
    role: 'Раз в неделю прогоняет реальные переписки через Ивана, ставит оценки и собирает пробелы базы знаний',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'sonnet', instruction: '.claude/agents/ivan-quality.md',
      tools: 'scripts/evals/ivan (прогон), чтение базы знаний',
      loop: 'прогон → разбор провалов → предложение правки владельцу',
      memory: 'scripts/evals/ivan/cases.jsonl — растущий набор случаев',
      check: 'жёсткие правила проверяет код (scripts/evals/ivan/grade.ts)',
    },
    schedule: 'Каждый день в 07:55 МСК — разбор черновиков Ивана за сутки (облачная задача «Контролёр Ивана — день»)',
    status: 'agent_settings',
  },
  {
    key: 'marketing-object-collector', name: 'Сборщик объекта', emoji: '📦',
    role: 'По номеру заказа собирает карточку готового объекта: изделия, размеры, цены из КП, ЖК, чертёж без штампа',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'sonnet', instruction: '.claude/agents/marketing-object-collector.md',
      tools: 'чтение файлов заказа, PDF-редактура штампа; без публикаций',
      loop: 'шаги карточки по docs/sites/OBJECT_CARD.md',
      memory: 'content/marketing/objects/<slug>/card.md (docs/marketing/HANDOFF.md)',
      check: 'проверка get_text: в чертеже нет имени, адреса, телефона',
    },
    schedule: 'Пробный запуск 09.12 — изучение: что нужно для работы. Дальше — по вызову',
    status: 'agent_settings',
  },
  {
    key: 'marketing-photo-editor', name: 'Фоторедактор', emoji: '📷',
    role: 'Каждый день обрабатывает 3 наших кадра из архива «Монтажей» в папку обработанных; для объекта отбирает 5–8 кадров; изделие не меняет',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'sonnet', instruction: '.claude/agents/marketing-photo-editor.md',
      tools: 'photo_editor_take() + билеты /api/agents/photo-editor, правка через Higgsfield, карта различий',
      loop: 'по расписанию 13:2x МСК: 3 кадра → правка → сверка → хранилище marketing-photos и Яндекс Диск',
      memory: 'photo_edit_jobs (взятые кадры не повторяются); photos.md в папке объекта',
      check: 'карта различий: изменились только убранные предметы; подпись — по видимому',
    },
    status: 'agent_settings',
  },
  {
    key: 'marketing-author', name: 'Автор', emoji: '✍️',
    role: 'Дважды в день пишет статью по теме из очереди с постами для Telegram и Instagram; страницу объекта — по утверждённой карточке',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'opus', instruction: '.claude/agents/marketing-author.md',
      tools: 'очередь content_topics, факты sites/*/lib/site.ts; запись в content_drafts',
      loop: 'по расписанию 10:5x и 15:5x МСК: тема → статья → редактор → юрист → владелец',
      memory: 'content_drafts; texts.md в папке объекта (docs/marketing/HANDOFF.md)',
      check: 'каждая цифра — из КП или sites/*/lib/site.ts',
    },
    status: 'agent_settings',
  },
  {
    key: 'marketing-topic-finder', name: 'Искатель тем', emoji: '🧭',
    role: 'Подбирает темы статей для поиска (SEO) и ответов ИИ-ассистентов (GEO) по зеркалам, душевым и перегородкам — с зацепкой для постов',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'opus', instruction: '.claude/agents/marketing-topic-finder.md',
      tools: 'входы с поиска (marketing_daily_stats), страницы сайтов, вопросы клиентов, веб-поиск',
      loop: 'по расписанию пн и чт 09:4x МСК: держит в очереди не меньше 10 тем',
      memory: 'content_topics (повтор запроса по сайту база не пустит)',
      check: 'тема = один вопрос покупателя, на который отвечают факты sites/*/lib/site.ts',
    },
    status: 'agent_settings',
  },
  {
    key: 'marketing-editor', name: 'Редактор', emoji: '📝',
    role: 'Правит черновики автора: цифры против файла фактов, прямой ответ в начале, вопросы-ответы, язык без воды, посты',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'opus', instruction: '.claude/agents/marketing-editor.md',
      tools: 'чтение фактов сайтов; правка content_drafts',
      loop: 'по расписанию 12:5x и 17:5x МСК: все черновики → «отредактировано»',
      memory: 'content_drafts.editor_note — что поправил',
      check: 'каждая цифра есть в sites/*/lib/site.ts или прайсе сайта',
    },
    status: 'agent_settings',
  },
  {
    key: 'marketing-moderator', name: 'Юрист-модератор', emoji: '⚖️',
    role: 'Проверяет текст и фото перед публикацией: 38-ФЗ, персональные данные, правила площадки',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'opus', instruction: '.claude/agents/marketing-moderator.md',
      tools: 'чтение; пишет только вердикт (content_drafts.legal_note, review.md)',
      loop: 'по расписанию 19:1x МСК: все отредактированные статьи по пунктам docs/marketing/RULES.md',
      memory: 'review.md в папке объекта (docs/marketing/HANDOFF.md)',
      check: '«нельзя» блокирует публикацию',
    },
    status: 'agent_settings',
  },
  {
    key: 'marketing-publisher', name: 'Публикатор', emoji: '🚀',
    role: 'Выкладывает утверждённое владельцем: сайт и посты на площадках, только после явного «да»',
    kind: 'claude-code', writesOutside: true,
    formula: {
      model: 'sonnet', instruction: '.claude/agents/marketing-publisher.md',
      tools: 'сборка сайта, curl-проверки, API площадок',
      loop: 'выкладка → проверка всех URL → реестр публикаций',
      memory: 'реестр публикаций',
      check: 'все URL карты сайта отвечают 200',
    },
    status: 'agent_settings',
  },
  {
    key: 'marketing-analyst', name: 'Аналитик маркетинга', emoji: '📊',
    role: 'Считает заявки по каналам и сайтам из amoCRM (только чтение) и переходы из Метрики',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'sonnet', instruction: '.claude/agents/marketing-analyst.md',
      tools: 'amoCRM только чтение, lib/marketing/channels.ts, Метрика (когда будет токен)',
      loop: 'срез → сравнение окон → вывод',
      memory: 'экран /marketing',
      check: 'тесты channels.ts на каждый новый признак канала',
    },
    schedule: 'По будням в 07:43 МСК — заявки по каналам, выводы и рекомендации; по понедельникам — итог недели',
    status: 'agent_settings',
  },
  {
    key: 'marketing-seo', name: 'SEO-аналитик', emoji: '🔎',
    role: 'Индекс и позиции страниц сайтов, переобход после выкладки',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'sonnet', instruction: '.claude/agents/marketing-seo.md',
      tools: 'Вебмастер, выдача с регионом',
      loop: 'после выкладки и раз в неделю',
      memory: 'отчёт в приложение (scripts/agent-report.mjs)',
      check: 'в поиске + исключённые = карта сайта',
    },
    schedule: 'По понедельникам в 07:49 МСК — карты сайтов, страницы, входы с поиска',
    status: 'agent_settings',
  },
  {
    key: 'marketing-director', name: 'Маркетинг-директор', emoji: '🧑‍✈️',
    role: 'Раз в неделю по цифрам решает, какие объекты и площадки в работу, и пишет план владельцу',
    kind: 'claude-code', writesOutside: false,
    formula: {
      model: 'opus', instruction: '.claude/agents/marketing-director.md',
      tools: 'чтение /marketing, реестра публикаций, отчётов аналитика и SEO',
      loop: 'раз в неделю: что сработало → что сломано → план',
      memory: 'план недели в отчёте (scripts/agent-report.mjs plan)',
      check: 'план утверждает владелец',
    },
    schedule: 'По понедельникам в 08:13 МСК — план недели по отчётам аналитика и SEO',
    status: 'agent_settings',
  },
]

export const AGENT_BY_KEY: Record<string, AgentDef> = Object.fromEntries(AGENTS.map(a => [a.key, a]))

export const KIND_LABEL: Record<AgentKind, string> = {
  background: 'Работают сами',
  'on-demand': 'По вызову',
  'claude-code': 'В сессиях разработки (Claude Code)',
}

/** Звенья формулы, которых нет. */
export function missingLinks(f: AgentFormula): (keyof AgentFormula)[] {
  return (Object.keys(f) as (keyof AgentFormula)[]).filter(k => !f[k].trim())
}

export const FORMULA_LABEL: Record<keyof AgentFormula, string> = {
  model: 'Модель', instruction: 'Инструкция', tools: 'Инструменты',
  loop: 'Цикл', memory: 'Память', check: 'Проверка',
}

// Экран владельца. Технический реестр остаётся полным для истории и расписаний.
export const OWNER_AGENTS = [
  'morning-briefing', 'recommendations', 'ceo', 'production', 'sales-monitor', 'smetchik', 'ivan',
].map(key => AGENT_BY_KEY[key])
