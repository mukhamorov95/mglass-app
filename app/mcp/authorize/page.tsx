import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/getRole'
import { isOwnerUser, validateAuthorize } from '@/lib/mcp/oauth'

// Экран согласия OAuth для коннектора Claude. Сюда Claude отправляет владельца
// при добавлении коннектора; «Разрешить» → /api/mcp/oauth/authorize → код → Claude.
export const dynamic = 'force-dynamic'

const box: React.CSSProperties = { maxWidth: 420, margin: '12vh auto', padding: 28, borderRadius: 16, border: '1px solid #e4e4e0', background: '#fff', fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif', color: '#111' }
const btn: React.CSSProperties = { flex: 1, padding: 12, borderRadius: 10, border: 0, fontSize: 14, fontWeight: 600, cursor: 'pointer' }

export default async function McpAuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') sp.set(k, v)

  const user = await getSessionUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(`/mcp/authorize?${sp.toString()}`)}`)

  const v = await validateAuthorize(sp)
  const owner = await isOwnerUser(user.id)

  return (
    <div style={box}>
      <h1 style={{ fontSize: 18, margin: '0 0 12px' }}>Подключить Claude к M-Glass App</h1>
      {!v.ok ? (
        <p style={{ color: '#dc2626', fontSize: 14 }}>{v.error}</p>
      ) : !owner ? (
        <p style={{ color: '#dc2626', fontSize: 14 }}>Подключать Claude может только владелец.</p>
      ) : (
        <>
          <p style={{ fontSize: 14, lineHeight: 1.5, color: '#444' }}>
            {v.clientName ?? 'Claude'} получит доступ от вашего имени: читать монтажи, замеры, заказы,
            рейтинги бригад и замерщиков, состояние агентов и задачи, а также создавать монтажи и замеры,
            отмечать выезды, ставить задачи агентам. Удалять ничего не сможет. Все вызовы пишутся в журнал.
          </p>
          <form method="post" action="/api/mcp/oauth/authorize" style={{ display: 'flex', gap: 10, marginTop: 18 }}>
            {Array.from(sp.entries()).map(([k, val]) => <input key={k} type="hidden" name={k} value={val} />)}
            <button name="decision" value="deny" style={{ ...btn, background: '#f1f1ef', color: '#111' }}>Отклонить</button>
            <button name="decision" value="allow" style={{ ...btn, background: '#111', color: '#fff' }}>Разрешить</button>
          </form>
        </>
      )}
    </div>
  )
}
