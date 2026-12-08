# ai/ — описания и политики AI-слоя M-Glass

> **Список агентов живёт не здесь, а в `lib/agents/registry.ts`.** Там у каждого агента одна
> функция, модель, инструкция, инструменты, цикл, память и проверка; по нему строится экран
> `/admin/agents` (статус, что сделано сегодня, что запланировано). Тест
> `__tests__/agents/registry.test.ts` не даёт реестру разойтись с кодом и `vercel.json`.
>
> Раньше этот README перечислял 5 агентов и 7 навыков, из которых в коде было 3 и 1, и папки
> `workflows/` и `memory/`, которых не было. Claude читал это как правду. Чистка — 08.12.2026.

## Что здесь есть на самом деле

```
ai/
├── README.md                  ← этот файл
├── agents/
│   └── proposal-engineer-agent.md   ← роль «Инженер КП» (в реестре: proposal-engineer)
├── skills/
│   └── create-commercial-proposal/  ← процедура черновика КП
├── tools/
│   └── tool-registry.ts       ← декларативный реестр инструментов с уровнями риска
├── policies/                  ← ограничения и безопасность (обязательны для всех агентов)
└── docs/                      ← планы и карты (исторические, сверяйте с кодом)
```

Удалены как дубли (08.12.2026):
- `chief-of-staff-agent` — описывал утренний брифинг; его делает крон `morning-briefing` (факты)
  и CEO-агент (вывод). Обе роли — в реестре.
- `sales-director-agent` — описывал мониторинг менеджеров; его делает `sales-monitor`.

Агенты `production-dispatcher` и `finance-controller` и навыки `check-catalog-item`,
`check-order-before-production`, `analyze-crm-day`, `generate-production-plan`, `check-margin`,
`audit-manager-work` не построены. Они остаются только как ключи в `tools/tool-registry.ts`
(план), на экране агентов их нет, пока нет кода.

## `policies/` — обязательны для любого агента

- `ai-safety-policy.md` — что AI никогда не делает
- `approval-policy.md` — уровни действий и кто что может
- `permissions-policy.md` — матрица прав по агентам

## Принципы

1. **AI не заменяет решение человека** — готовит информацию и черновики.
2. **Деньги считает код.** Модель не называет цену; в сводках кронов каждая цифра сверяется
   с данными (`lib/agents/numberCheck.ts`).
3. **AmoCRM — только чтение.**
4. **Каждый агент отчитывается** на экран `/admin/agents`: кроны — `markAgentRun`/`finishRun`
   (`lib/agentMemory.ts`), агенты Claude Code — `node scripts/agent-report.mjs`.
5. **Наружу пишут только двое:** Иван (клиенты Авито) и публикатор (после «да» владельца).
6. **Модель — по уровню из `lib/aiModels.ts`**, не строкой.
