'use client'

import { useState } from 'react'

export default function ForgotPin() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const values = new FormData(e.currentTarget)
    const pin = values.get('newPin')
    if (pin !== values.get('confirm')) return setError('ПИН-коды не совпадают')
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/vlad/pin', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset', password: values.get('password'), pin }),
      })
      const data = await res.json()
      if (res.ok && data.ok) {
        window.location.reload()
        return
      }
      setError(data.error || 'Не удалось изменить ПИН')
    } catch {
      setError('Проверьте соединение и повторите.')
    }
    setBusy(false)
  }

  if (!open) return <button type="button" className="min-h-11 px-2 text-sm underline underline-offset-4" onClick={() => setOpen(true)}>Забыл PIN?</button>
  const field = 'mt-1 mb-3 block w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base text-slate-950'
  return (
    <form onSubmit={submit} className="mt-4 max-w-sm rounded-2xl bg-white p-4 text-left text-sm text-slate-900">
      <h2 className="text-base font-semibold">Новый PIN</h2>
      <p className="my-3 text-slate-600">Один код для «Влада» и личных карточек «Личного бренда». Пароль CRM останется прежним.</p>
      <label>Текущий пароль CRM<input className={field} name="password" autoComplete="current-password" type="password" required /></label>
      <label>Новый PIN · 6 цифр<input className={field} name="newPin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required /></label>
      <label>Повтори PIN<input className={field} name="confirm" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required /></label>
      {error && <p role="alert" className="mb-2 text-red-700">{error}</p>}
      <button disabled={busy} className="min-h-11 w-full rounded-xl bg-slate-950 font-semibold text-white">{busy ? 'Проверяем…' : 'Сохранить PIN и войти'}</button>
      <button type="button" disabled={busy} className="min-h-11 w-full" onClick={() => { setOpen(false); setError('') }}>Отмена</button>
    </form>
  )
}
