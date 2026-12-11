import { sendDealMessage } from '@/lib/crm/sendDealMessage'

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return sendDealMessage(req, ctx, false)
}
