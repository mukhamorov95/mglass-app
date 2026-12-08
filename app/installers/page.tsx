'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import InstallersBoard from '@/components/installations/InstallersBoard'
import LossReport from '@/components/installations/LossReport'

// Монтажники — справочник людей для кабинета (docs/installations/INSTALLER_CABINET.md).
// Человек ↔ имена, которыми его пишут в карточках выездов ↔ учётка с ролью «Монтажник».
// Смотрят владелец и логист, правит владелец. Сверху — рейтинг бригад и людей (К3).

type Installer = { id: number; name: string; aliases: string[]; user_id: string | null; phone: string | null; photo_url: string | null; active: boolean; crew_id: number | null }
type U = { id: string; name: string | null; email: string; active: boolean }
type Data = { installers: Installer[]; users: U[]; crews: { id: number; name: string; active: boolean }[]; unmatched: { name: string; trips: number }[]; canEdit: boolean; error?: string }

export default function InstallersPage() {
  const [data, setData] = useState<Data | null>(null)
  const [edit, setEdit] = useState<Partial<Installer> & { aliasText?: string } | null>(null)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch('/api/installer/team')
    const json = await res.json().catch(() => ({ error: 'Сервер не ответил' }))
    setData(res.ok ? json : { installers: [], users: [], crews: [], unmatched: [], canEdit: false, error: json.error })
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка с сервера при открытии
  useEffect(() => { load() }, [load])

  async function save() {
    if (!edit) return
    setSaving(true); setErr('')
    const body = { id: edit.id, name: edit.name, aliases: edit.aliasText ?? edit.aliases, user_id: edit.user_id ?? null, phone: edit.phone ?? null, photo_url: edit.photo_url ?? null, active: edit.active ?? true, crew_id: edit.crew_id ?? null }
    const res = await fetch('/api/installer/team', { method: edit.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const json = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) { setErr(json.error ?? 'Не сохранилось'); return }
    setEdit(null); load()
  }

  if (!data) return <div className="p-6 text-[13px] text-[#9a9a95]">Загружаю…</div>
  if (data.error) return <div className="p-6 text-[13px] text-red-700">{data.error}</div>
  const userName = (id: string | null) => { const u = data.users.find(x => x.id === id); return u ? (u.name || u.email) : null }
  const taken = new Set(data.installers.map(i => i.user_id).filter(Boolean))

  return (
    <div className="max-w-5xl mx-auto px-4 py-5">
      <div className="flex items-center justify-between mb-1">
        <h1 className="text-[20px] font-semibold text-[#111110]">Монтажные бригады</h1>
        {data.canEdit && <button onClick={() => setEdit({ name: '', aliasText: '', active: true })} className="text-[13px] font-semibold bg-[#111110] text-white rounded-lg px-3 py-1.5">+ Монтажник</button>}
      </div>
      <div className="mt-3 mb-6"><InstallersBoard /></div>
      <div className="mb-6"><LossReport /></div>
      <h2 className="text-[15px] font-semibold text-[#111110] mb-1">Справочник</h2>
      <p className="text-[12px] text-[#6b6b66] mb-4">
        Выезд виден монтажнику в <Link href="/installer" className="text-blue-700">кабинете</Link>, если одно из его имён указано в людях выезда или в названии бригады.
        Чтобы монтажник вошёл сам: создайте учётку с ролью «Монтажник» в <Link href="/admin/users" className="text-blue-700">Пользователях</Link> и привяжите её здесь.
      </p>

      {data.unmatched.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-900">
          Имена в выездах за 90 дней, которых нет ни у одного монтажника (их выезды никто не видит):{' '}
          {data.unmatched.map(u => `${u.name} (${u.trips})`).join(', ')}
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#e4e4e0] divide-y divide-[#f0f0ec]">
        {data.installers.map(i => (
          <div key={i.id} className={`px-4 py-3 flex items-center gap-3 ${i.active ? '' : 'opacity-50'}`}>
            {i.photo_url
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={i.photo_url} alt="" className="w-9 h-9 rounded-full object-cover" />
              : <div className="w-9 h-9 rounded-full bg-sky-100 text-sky-800 flex items-center justify-center font-bold text-[13px]">{i.name.slice(0, 1)}</div>}
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-semibold text-[#111110]">{i.name}{!i.active && ' · не работает'}</div>
              <div className="text-[12px] text-[#6b6b66]">В карточках: {i.aliases.join(', ') || '—'}{i.crew_id ? ` · бригада «${data.crews.find(c => c.id === i.crew_id)?.name ?? '?'}»` : ''}</div>
              <div className={`text-[12px] ${i.user_id ? 'text-emerald-700' : 'text-[#9a9a95]'}`}>{i.user_id ? `Учётка: ${userName(i.user_id) ?? 'привязана'}` : 'Учётки нет — сам не войдёт'}</div>
            </div>
            <Link href={`/installer?installerId=${i.id}`} className="text-[12px] text-blue-700">Кабинет</Link>
            {data.canEdit && <button onClick={() => setEdit({ ...i, aliasText: i.aliases.join(', ') })} className="text-[12px] text-[#6b6b66] border border-[#e4e4e0] rounded-lg px-2.5 py-1">Изменить</button>}
          </div>
        ))}
        {!data.installers.length && <div className="px-4 py-6 text-[13px] text-[#9a9a95]">Монтажников пока нет</div>}
      </div>

      {edit && (
        <div className="fixed inset-0 bg-black/30 flex items-end sm:items-center justify-center z-50" onClick={() => setEdit(null)}>
          <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full max-w-md p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h2 className="text-[16px] font-semibold">{edit.id ? 'Монтажник' : 'Новый монтажник'}</h2>
            <label className="block text-[12px] text-[#6b6b66]">Имя
              <input value={edit.name ?? ''} onChange={e => setEdit({ ...edit, name: e.target.value })} className="mt-1 w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110]" />
            </label>
            <label className="block text-[12px] text-[#6b6b66]">Как пишут в карточках выездов (через запятую)
              <input value={edit.aliasText ?? ''} onChange={e => setEdit({ ...edit, aliasText: e.target.value })} placeholder="Вова, Владимир" className="mt-1 w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110]" />
            </label>
            <label className="block text-[12px] text-[#6b6b66]">Бригада
              <select value={edit.crew_id ?? ''} onChange={e => setEdit({ ...edit, crew_id: e.target.value ? Number(e.target.value) : null })} className="mt-1 w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110] bg-white">
                <option value="">— сам по себе —</option>
                {data.crews.filter(c => c.active || c.id === edit.crew_id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="block text-[12px] text-[#6b6b66]">Учётка для входа (роль «Монтажник»)
              <select value={edit.user_id ?? ''} onChange={e => setEdit({ ...edit, user_id: e.target.value || null })} className="mt-1 w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110] bg-white">
                <option value="">— нет —</option>
                {data.users.filter(u => u.id === edit.user_id || !taken.has(u.id)).map(u => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
              </select>
              {!data.users.length && <span className="block mt-1 text-[11px] text-[#9a9a95]">Учёток с ролью «Монтажник» пока нет.</span>}
            </label>
            <label className="block text-[12px] text-[#6b6b66]">Телефон
              <input value={edit.phone ?? ''} onChange={e => setEdit({ ...edit, phone: e.target.value })} className="mt-1 w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110]" />
            </label>
            <label className="block text-[12px] text-[#6b6b66]">Фото (ссылка https://)
              <input value={edit.photo_url ?? ''} onChange={e => setEdit({ ...edit, photo_url: e.target.value })} className="mt-1 w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110]" />
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={edit.active ?? true} onChange={e => setEdit({ ...edit, active: e.target.checked })} /> Работает
            </label>
            {err && <div className="text-[12px] text-red-700">{err}</div>}
            <div className="flex gap-2 pt-1">
              <button onClick={save} disabled={saving || !edit.name?.trim()} className="flex-1 bg-[#111110] text-white rounded-lg py-2 text-[14px] font-semibold disabled:opacity-40">Сохранить</button>
              <button onClick={() => setEdit(null)} className="px-4 text-[13px] text-[#9a9a95]">Отмена</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
