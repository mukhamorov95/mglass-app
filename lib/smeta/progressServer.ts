// Метрики уровня сметчика из базы (только сервер, service-role). Чистый расчёт — lib/smeta/level.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SmetchikMetrics } from './level'
import { SMETA_CATEGORY, GAP_SOURCE_ANSWER, GAP_SOURCE_KP, GAP_SOURCE_PROPOSAL } from './knowledge'

const LESSON_SOURCES = [GAP_SOURCE_ANSWER, GAP_SOURCE_KP, GAP_SOURCE_PROPOSAL]

export async function loadSmetchikMetrics(svc: SupabaseClient): Promise<SmetchikMetrics> {
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
    const r = await q
    return r.error ? 0 : r.count ?? 0
  }
  const head = { count: 'exact' as const, head: true }
  const [rules, estimates, kpDrafts, questionsAsked, lessonsOpen, lessonsLearned, queue, ratesToReview] = await Promise.all([
    count(svc.from('ai_knowledge').select('id', head).eq('category', SMETA_CATEGORY).eq('active', true)),
    count(svc.from('deal_estimates').select('id', head).not('estimated_at', 'is', null)),
    count(svc.from('deal_estimates').select('id', head).not('kp_id', 'is', null)),
    count(svc.from('deal_estimates').select('id', head).neq('questions', '[]')),
    count(svc.from('ai_knowledge_gaps').select('id', head).in('source', LESSON_SOURCES).eq('status', 'open')),
    count(svc.from('ai_knowledge_gaps').select('id', head).in('source', LESSON_SOURCES).not('knowledge_id', 'is', null)),
    count(svc.from('deal_estimates').select('id', head).in('status', ['requested', 'questions'])),
    count(svc.from('smeta_rates').select('key', head).not('review', 'is', null)),
  ])
  // Сверки с фактом закупок пока нет (факт — в Google-таблице отдела закупок): 0 и «не измерена».
  return { rules, estimates, kpDrafts, questionsAsked, lessonsOpen, lessonsLearned, queue, factChecked: 0, factErrorPct: null, ratesToReview }
}
