// Чья выписка — по номеру нашего счёта: 40802… — счёт ИП, 40702… — коммерческой организации (ООО).
// 21.10 выписку ООО загрузили под переключателем ИП: 105 строк легли в ИП, 4 провелись в его ДДС.

export type BankUnit = 'ip' | 'ooo'

const LABEL: Record<BankUnit, string> = { ip: 'ИП', ooo: 'ООО' }

export function unitOfAccount(account: string | null | undefined): BankUnit | null {
  const a = (account ?? '').replace(/\D/g, '')
  if (a.startsWith('40802')) return 'ip'
  if (a.startsWith('40702')) return 'ooo'
  return null
}

// Текст отказа, если хоть один наш счёт в выписке чужой выбранному переключателю; неизвестный счёт не мешает
export function unitMismatch(accounts: string[], unit: BankUnit): string | null {
  for (const acc of accounts) {
    const real = unitOfAccount(acc)
    if (real && real !== unit) {
      return `Это выписка счёта ${LABEL[real]} (${acc}), а выбрано ${LABEL[unit]}. Переключите на ${LABEL[real]} и загрузите снова`
    }
  }
  return null
}

/**
 * Чей это файл, когда человек просто бросил выписку в окно загрузки (Б10).
 * Файл сильнее подсказки экрана: 21.10 выписку ООО загрузили под переключателем ИП,
 * и 105 строк легли не туда. Поэтому юнит берём из номера счёта, а выбор на экране
 * остаётся запасным ответом — на случай, когда счёт в файле не опознан.
 */
export type UnitPick =
  | { ok: true; unit: BankUnit; fromFile: boolean; account: string | null }
  | { ok: false; error: string }

export function pickUnit(accounts: string[], fallback: BankUnit): UnitPick {
  const seen: { unit: BankUnit; account: string }[] = []
  for (const acc of accounts) {
    const u = unitOfAccount(acc)
    if (u && !seen.some(s => s.unit === u)) seen.push({ unit: u, account: acc })
  }
  if (seen.length > 1) {
    return { ok: false, error: `В файле счета и ИП, и ООО (${seen.map(s => s.account).join(', ')}) — так выписки не загружаем: выгрузите из банка отдельно по каждому счёту` }
  }
  if (seen.length === 1) return { ok: true, unit: seen[0].unit, fromFile: true, account: seen[0].account }
  return { ok: true, unit: fallback, fromFile: false, account: accounts[0] ?? null }
}

export const unitLabel = (u: BankUnit) => LABEL[u]
