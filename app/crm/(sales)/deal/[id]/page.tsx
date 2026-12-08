// Сделка приложения внутри CRM: та же карточка, что /deal/[id], но в оболочке CRM —
// из воронки, «Сегодня» и «Входящих» сделка открывается, не выкидывая из CRM.
// Права — те же: карточка читает /api/deals/[id] (requireDealActor + canSeeDeal).
export { default } from '@/app/deal/[id]/page'
