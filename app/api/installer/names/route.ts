import { NextResponse } from 'next/server'
import { requireAnyPageAccess } from '@/lib/apiAuth'
import { listInstallers } from '@/lib/installations/installerServer'

// Имена монтажников для формы «Монтажей»: кого можно поставить на выезд.
// Только имена — без телефонов и учёток; пускает тех, кому открыт экран «Монтажи».
export async function GET() {
  const guard = await requireAnyPageAccess(['/installations'])
  if (guard instanceof NextResponse) return guard
  try {
    const list = (await listInstallers()).filter(i => i.active).map(i => ({ id: i.id, name: i.name, aliases: i.aliases }))
    return NextResponse.json(list)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
