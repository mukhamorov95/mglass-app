// Единственное место, где записаны версии моделей Claude.
//
// Код вызывает модель по уровню (AI_MODELS.fast / smart / flagship …), а не строкой.
// Смена поколения = правка этого файла (или переменной окружения AI_MODEL_<УРОВЕНЬ>
// в Vercel для быстрого отката без деплоя).
//
// Почему уровней пять, а не три: в декабре 2026 вызовы сидят на разных поколениях,
// и этот файл фиксирует как есть, ничего не меняя в поведении. Сводить flagship /
// flagship5 / latest в один уровень — только после прогона проверок (evals) на
// каждом контуре. Что ломается при переходе на поколение 5.5:
//   • tool_choice { type: 'tool' | 'any' } → 400 (нужен 'auto' + просьба в промпте
//     или structured outputs) — так сейчас устроены Иван, kp-import и др.;
//   • temperature / top_p / top_k → 400;
//   • thinking нельзя выключить, по умолчанию effort 'medium'.
// Поэтому миграция — отдельным шагом с evals (scripts/evals/), а не заменой строки.

export const MODEL_IDS = {
  opus55: 'claude-opus-5-5',
  opus5: 'claude-opus-5',
  opus48: 'claude-opus-4-8',
  sonnet5: 'claude-sonnet-5',
  haiku45: 'claude-haiku-4-5-20251001',
} as const

export type ModelTier = 'fast' | 'smart' | 'flagship' | 'flagship5' | 'latest'

const DEFAULTS: Record<ModelTier, string> = {
  // короткая классификация, однострочные сводки кронов
  fast: MODEL_IDS.haiku45,
  // тексты, разбор документов, аналитика
  smart: MODEL_IDS.sonnet5,
  // диалог с клиентом (Иван), советник владельца, разбор чертежей и КП
  flagship: MODEL_IDS.opus48,
  // контуры, уже переведённые на Opus 5 (импорт КП, конфигуратор, рекомендации)
  flagship5: MODEL_IDS.opus5,
  // контуры на текущем поколении 5.5 (уже без forced tool_choice)
  latest: MODEL_IDS.opus55,
}

function pick(tier: ModelTier): string {
  const env = typeof process !== 'undefined' ? process.env[`AI_MODEL_${tier.toUpperCase()}`] : undefined
  return env && env.startsWith('claude-') ? env : DEFAULTS[tier]
}

export const AI_MODELS: Readonly<Record<ModelTier, string>> = {
  fast: pick('fast'),
  smart: pick('smart'),
  flagship: pick('flagship'),
  flagship5: pick('flagship5'),
  latest: pick('latest'),
}
