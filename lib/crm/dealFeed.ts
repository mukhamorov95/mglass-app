// CRM 10.4: карточка сделки = лента клиента. Звонки и переписка лежат у клиента (activities по
// contact_id), смены этапа — у сделки (deal_stage_events). Чистая часть сводит их в одну ленту.

export type FeedActivity = {
  id: number
  kind: string
  channel: string | null
  direction: string | null
  author_kind: string | null
  author_name: string | null
  text: string | null
  attachments: { uri?: string; kind?: string; type?: string }[] | null
  meta: Record<string, unknown> | null
  occurred_at: string
}

export type FeedStage = { id: number; from_stage: string | null; to_stage: string; by_name: string | null; at: string }

export type FeedEntry =
  | { type: 'activity'; key: string; at: string; item: FeedActivity }
  | { type: 'stage'; key: string; at: string; item: FeedStage }

// Новые снизу, как в мессенджере. Время сравниваем как время: Z и +00:00 приходят вперемешку.
export function mergeFeed(activities: FeedActivity[], stages: FeedStage[]): FeedEntry[] {
  const out: FeedEntry[] = [
    ...activities.map(a => ({ type: 'activity' as const, key: `a${a.id}`, at: a.occurred_at, item: a })),
    ...stages.map(s => ({ type: 'stage' as const, key: `s${s.id}`, at: s.at, item: s })),
  ]
  return out.sort((x, y) => Date.parse(x.at) - Date.parse(y.at))
}

export function feedCounts(activities: FeedActivity[]) {
  let calls = 0, missed = 0, messages = 0
  for (const a of activities) {
    if (a.kind === 'call') {
      calls++
      if (a.direction === 'in' && Number(a.meta?.talk_sec ?? 0) === 0) missed++
    } else if (a.kind === 'message') messages++
  }
  return { calls, missed, messages }
}
