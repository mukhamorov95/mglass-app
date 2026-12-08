'use client'

import { useEffect, useState, Fragment } from 'react'
import { PRODUCTION_STAGES } from '@/lib/productionStages'
import type { UserPermissions } from '@/lib/permissions'
import { DEFAULT_PERMISSIONS } from '@/lib/permissions'
import { MANAGER_HOMES, type ManagerHome } from '@/lib/managerHome'

type User = {
  id: string
  email: string
  name: string | null
  role: 'admin' | 'manager' | 'buyer' | 'ceo' | 'cfo' | 'commercial' | 'production' | 'seo' | 'measurer' | 'installer'
  active: boolean
  manager_code: number | null
  see_all_orders: boolean
  can_view_all_clients: boolean
  can_view_all_deals: boolean
  amo_user_id: number | null
  pbx_ext: string | null
  max_discount_percent: number | null
  can_delete: boolean
  permissions: UserPermissions
  production_stations: string[] | null
  can_view_money: boolean
  bonus_eligible: boolean
  hired_at: string | null
  created_at: string
  telegram_bound?: boolean   // привязан ли к боту — без этого уведомления не доходят
}

// Станции цеха — словарь совпадает с lib/productionStages.ts DetailStageKey (без 'problem').
// Станция = этап маршрута, поэтому список берётся из PRODUCTION_STAGES, а не
// повторяется здесь руками: своя копия уже успела разойтись с общей («Сверловка»
// против «Сверление») и новый этап в неё не попадал бы вовсе.
const STATIONS: { value: string; label: string }[] =
  PRODUCTION_STAGES.map(s => ({ value: s.key, label: s.label }))

const ROLE_LABELS: Record<string, { label: string; color: string }> = {
  admin:      { label: 'Администратор', color: 'bg-purple-50 text-purple-700' },
  manager:    { label: 'Менеджер',      color: 'bg-blue-50 text-blue-700' },
  buyer:      { label: 'Закупщик',      color: 'bg-emerald-50 text-emerald-700' },
  ceo:        { label: 'CEO',           color: 'bg-amber-50 text-amber-700' },
  commercial: { label: 'Коммерческий',  color: 'bg-indigo-50 text-indigo-700' },
  production: { label: 'Производство',  color: 'bg-orange-50 text-orange-700' },
  seo:        { label: 'SEO',           color: 'bg-rose-50 text-rose-700' },
  cfo:        { label: 'Финдиректор',   color: 'bg-teal-50 text-teal-700' },
  measurer:   { label: 'Замерщик',      color: 'bg-cyan-50 text-cyan-700' },
  installer:  { label: 'Монтажник',     color: 'bg-sky-50 text-sky-800' },
  office:     { label: 'Офис-менеджер', color: 'bg-sky-50 text-sky-700' },
  logist:     { label: 'Логистика',     color: 'bg-lime-50 text-lime-700' },
  partner:    { label: 'Клиент B2B',    color: 'bg-fuchsia-50 text-fuchsia-700' },
  accountant: { label: 'Бухгалтерия',   color: 'bg-slate-50 text-slate-700' },
}

const PERM_LABELS: { key: keyof UserPermissions; icon: string; label: string }[] = [
  { key: 'see_mglass',   icon: '🪞', label: 'MGlass' },
  { key: 'see_b2b',      icon: '📦', label: 'B2B' },
  { key: 'see_calendar', icon: '📅', label: 'Календарь' },
  { key: 'see_clients',  icon: '👤', label: 'Клиенты' },
  { key: 'see_earnings', icon: '💰', label: 'Заработки' },
  // Видеть «Маржу» и дописывать расходы объектов; владельцы видят её всегда.
  { key: 'margin_edit',  icon: '📐', label: 'Маржа' },
]

// Две главные группы-заголовка: офис M-Glass и цех. Обе по умолчанию свёрнуты.
const USER_GROUPS: { key: string; label: string; hint: string; match: (u: User) => boolean }[] = [
  { key: 'mglass',     label: 'M-Glass',     hint: 'офис, продажи, управление', match: u => u.role !== 'production' },
  { key: 'production', label: 'Производство', hint: 'цех — рабочие по станциям',  match: u => u.role === 'production' },
]

function fmtCode(code: number | null): string {
  if (code === null) return '—'
  return String(code).padStart(2, '0')
}

function resolvePerms(raw: unknown): UserPermissions {
  if (raw && typeof raw === 'object') {
    return { ...DEFAULT_PERMISSIONS, ...(raw as Partial<UserPermissions>) }
  }
  return { ...DEFAULT_PERMISSIONS }
}

export default function UsersPage() {
  const [users, setUsers]               = useState<User[]>([])
  const [roleFilter, setRoleFilter]     = useState('all')
  const [loading, setLoading]           = useState(true)
  const [loadError, setLoadError]       = useState(false)
  const [showInvite, setShowInvite]     = useState(false)
  const [inviteEmail, setInviteEmail]   = useState('')
  const [invitePassword, setInvitePassword] = useState('')
  const [inviteRole, setInviteRole]     = useState<'partner' | 'manager' | 'production' | 'office' | 'logist' | 'buyer' | 'measurer' | 'installer' | 'admin'>('manager')
  const [inviteName, setInviteName]     = useState('')
  const [inviteLink, setInviteLink]     = useState<string | null>(null)
  const [linkCopied, setLinkCopied]     = useState(false)
  const [saving, setSaving]             = useState(false)
  const [error, setError]               = useState<string | null>(null)
  const [editingPassword, setEditingPassword]   = useState<string | null>(null)
  const [editPasswordValue, setEditPasswordValue] = useState('')
  const [telegramCode, setTelegramCode] = useState<{ userId: string; code: string } | null>(null)
  const [expandedPerms, setExpandedPerms] = useState<Set<string>>(new Set())
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
  const [expandedStations, setExpandedStations] = useState<Set<string>>(new Set())

  useEffect(() => { fetchUsers() }, [])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setShowInvite(false); setError(null) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  async function fetchUsers() {
    setLoading(true)
    setLoadError(false)
    try {
      const res  = await fetch('/api/admin/users')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const rows = (Array.isArray(data) ? data : []).map((u: User) => ({
        ...u,
        permissions: resolvePerms(u.permissions),
      }))
      setUsers(rows)
    } catch (e) {
      console.error(e)
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  // password_plain — не колонка, а канал передачи нового пароля в Supabase Auth
  // (роут /api/admin/users его не сохраняет). Поэтому тип отдельный.
  async function updateUser(id: string, fields: Partial<User> & { password_plain?: string }) {
    const { password_plain: _pw, ...visible } = fields
    setUsers(prev => prev.map(u => u.id === id ? { ...u, ...visible } : u))
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...fields }),
    })
    if (!res.ok) await fetchUsers()
  }

  async function togglePerm(u: User, key: keyof UserPermissions) {
    const updated = { ...resolvePerms(u.permissions), [key]: !u.permissions[key] }
    setUsers(prev => prev.map(x => x.id === u.id ? { ...x, permissions: updated } : x))
    await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, permissions: updated }),
    })
  }

  // Доступ закупщика к B2B-калькулятору: нет / только M GLASS / все клиенты.
  // Без скоупа калькулятор для закупщика закрыт (закупка не продаёт).
  async function setBuyerScope(u: User, scope: 'mglass_only' | 'all_clients' | null) {
    const updated = { ...resolvePerms(u.permissions), b2b_client_scope: scope }
    setUsers(prev => prev.map(x => x.id === u.id ? { ...x, permissions: updated } : x))
    await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, permissions: updated }),
    })
  }

  // Начальный экран менеджера (У2): B2B-менеджер начинает день с просчётов,
  // розничный — со сделок AmoCRM. Пусто — общая панель, как было.
  async function setHomeRoute(u: User, home: ManagerHome | null) {
    const updated = { ...resolvePerms(u.permissions), home_route: home }
    setUsers(prev => prev.map(x => x.id === u.id ? { ...x, permissions: updated } : x))
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, permissions: updated }),
    })
    if (!res.ok) setError('Не удалось сохранить начальный экран')
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const res = await fetch('/api/admin/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inviteEmail, password: invitePassword, role: inviteRole, name: inviteName }),
    })
    const json = await res.json()
    setSaving(false)
    if (!res.ok) { setError(json.error ?? 'Ошибка'); return }
    setShowInvite(false)
    setInviteEmail(''); setInvitePassword(''); setInviteName(''); setInviteRole('manager')
    fetchUsers()
  }

  // Пригласить ссылкой: человек сам задаёт пароль (владелец его не вводит и не
  // узнаёт — пароль не попадает в браузер владельца). Пароль не нужен.
  async function inviteByLink() {
    setSaving(true); setError(null); setInviteLink(null)
    const res = await fetch('/api/admin/invite-link', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inviteEmail, role: inviteRole, name: inviteName }),
    })
    const json = await res.json()
    setSaving(false)
    if (!res.ok) { setError(json.error ?? 'Ошибка'); return }
    setInviteLink(json.link)
    fetchUsers()
  }

  // Сброс пароля существующему: ссылку он откроет сам и задаст новый пароль.
  async function resetLink(userId: string) {
    setError(null); setInviteLink(null)
    const res = await fetch('/api/admin/invite-link', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    })
    const json = await res.json()
    if (!res.ok) { setError(json.error ?? 'Ошибка'); setShowInvite(true); return }
    setInviteLink(json.link); setShowInvite(true)
  }

  async function copyInviteLink() {
    if (!inviteLink) return
    try { await navigator.clipboard.writeText(inviteLink); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 1500) } catch { /* noop */ }
  }

  function closeInvite() {
    setShowInvite(false); setError(null); setInviteLink(null)
    setInviteEmail(''); setInvitePassword(''); setInviteName(''); setInviteRole('manager')
  }

  // Посмотреть действующий пароль нельзя ни владельцу, ни кому-либо ещё:
  // он хранится только хешем в Supabase Auth. Можно задать новый.
  function startEditPassword(u: User) {
    setEditingPassword(u.id)
    setEditPasswordValue('')
  }

  async function savePassword(id: string) {
    const val = editPasswordValue.trim()
    setEditingPassword(null)
    if (!val) return
    await updateUser(id, { password_plain: val })
  }

  function toggleExpandPerms(id: string) {
    setExpandedPerms(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function toggleGroup(key: string) {
    setExpandedGroups(prev => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  function toggleStations(id: string) {
    setExpandedStations(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  return (
    <div className="min-h-screen bg-[#f8f8f7] p-6">
      <div className="max-w-5xl mx-auto">

        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-[18px] font-semibold text-[#111110]">Пользователи</h1>
            <p className="text-[12px] text-[#9a9a95] mt-0.5">Роли, доступ и права в системе MGlass</p>
          </div>
          <button onClick={() => setShowInvite(true)}
            className="px-4 py-2 bg-[#111110] text-white text-[13px] font-medium rounded-lg hover:bg-[#2a2a28]">
            + Добавить
          </button>
        </div>

        {/* Легенда */}
        <div className="bg-white border border-[#e4e4e0] rounded-xl px-4 py-3 mb-4 text-[11px] text-[#6b6b66] flex flex-wrap gap-x-6 gap-y-1">
          <span><span className="font-semibold text-[#111110]">Код</span> — суффикс в номере заказа (00→1795-00, 02→1796-02)</span>
          <span><span className="font-semibold text-[#111110]">Скидка</span> — максимальный % который менеджер может дать клиенту</span>
          <span><span className="font-semibold text-[#111110]">Удаление</span> — право удалять заказы и расчёты</span>
          <span><span className="font-semibold text-[#111110]">Заказы</span> — все или только свои</span>
          <span><span className="font-semibold text-[#111110]">Клиенты</span> — все или только свои</span>
          <span><span className="font-semibold text-[#111110]">Доступ</span> — разделы меню которые видит менеджер</span>
        </div>

        {/* Warning: managers with no discount limit set */}
        {(() => {
          const noLimit = users.filter(u => u.role !== 'admin' && u.max_discount_percent === null)
          if (!noLimit.length) return null
          return (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4 text-[12px] text-amber-800 flex items-start gap-2">
              <span className="mt-0.5 flex-shrink-0">⚠️</span>
              <span>
                <span className="font-semibold">{noLimit.length} {noLimit.length === 1 ? 'менеджер' : 'менеджера/менеджеров'}</span> без лимита скидки: {noLimit.map(u => u.name ?? u.email).join(', ')}.
                Без явного лимита используется fallback 5% — установите значение вручную.
              </span>
            </div>
          )
        })()}

        {/* Фильтр по роли — «выпадающий список» отделов (напр. Производство) */}
        <div className="flex items-center gap-2 mb-3">
          <span className="text-[12px] text-[#9a9a95]">Отдел:</span>
          <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)}
            className="text-[13px] px-3 py-1.5 rounded-lg border border-[#e4e4e0] bg-white cursor-pointer outline-none focus:border-[#111110]">
            <option value="all">Все ({users.length})</option>
            <option value="manager">Менеджеры ({users.filter(u => u.role === 'manager').length})</option>
            <option value="production">Производство ({users.filter(u => u.role === 'production').length})</option>
            <option value="seo">SEO ({users.filter(u => u.role === 'seo').length})</option>
            <option value="commercial">Коммерческий ({users.filter(u => u.role === 'commercial').length})</option>
            <option value="buyer">Закупщики ({users.filter(u => u.role === 'buyer').length})</option>
            <option value="measurer">Замерщики ({users.filter(u => u.role === 'measurer').length})</option>
            <option value="admin">Администраторы ({users.filter(u => u.role === 'admin').length})</option>
          </select>
        </div>

        <div className="bg-white rounded-xl border border-[#e4e4e0] overflow-hidden">
          {loadError ? (
            <div className="p-8 text-center text-[13px] text-[#9a9a95]">
              Не удалось загрузить пользователей.{' '}
              <button onClick={() => fetchUsers()} className="text-[#111110] font-medium underline">Повторить</button>
            </div>
          ) : loading ? (
            <div className="p-8 text-center text-[13px] text-[#9a9a95]">Загрузка...</div>
          ) : users.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[#9a9a95]">Нет пользователей</div>
          ) : (
            <table className="w-full text-[12px]">
              <thead className="bg-[#fafaf9] border-b border-[#e4e4e0]">
                <tr>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Сотрудник</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Пароль</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Роль</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="Код в номере заказа">Код</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="Максимальная скидка %">Скидка</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="Право удалять">Удаление</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="Видит все заказы или только свои">Заказы</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="Видит всех клиентов или только своих">Клиенты</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="Видит все лиды CRM или только свои назначенные">Лиды CRM</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="AmoCRM User ID для раздела Менеджер">AMO ID</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest" title="Внутренний номер АТС: с него звонит кнопка «Позвонить» в CRM">Внутр. №</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Статус</th>
                  <th className="text-center px-3 py-3 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Доступ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f8f8f7]">
                {USER_GROUPS.map(g => {
                  const members = users.filter(u => (roleFilter === 'all' || u.role === roleFilter) && g.match(u))
                  if (members.length === 0) return null
                  const groupOpen = expandedGroups.has(g.key)
                  return (
                    <Fragment key={g.key}>
                      <tr onClick={() => toggleGroup(g.key)}
                        className="cursor-pointer select-none bg-[#f0f0ec] hover:bg-[#e8e8e4] border-t-2 border-[#e4e4e0]">
                        <td colSpan={11} className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-[#6b6b66] w-3 inline-block">{groupOpen ? '▼' : '▶'}</span>
                            <span className="font-semibold text-[14px] text-[#111110]">{g.label}</span>
                            <span className="text-[11px] text-[#9a9a95]">· {g.hint} · {members.length}</span>
                          </div>
                        </td>
                      </tr>
                      {groupOpen && members.map(u => {
                  const rl      = ROLE_LABELS[u.role] ?? ROLE_LABELS.manager
                  const isAdmin = u.role === 'admin'
                  const isBuyer = u.role === 'buyer'
                  const permsExpanded = expandedPerms.has(u.id)
                  const perms   = resolvePerms(u.permissions)

                  return (
                    <Fragment key={u.id}>
                      <tr className="hover:bg-[#fafaf9]">

                        {/* Сотрудник */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full bg-[#f0f0ec] flex items-center justify-center text-[11px] font-bold text-[#6b6b66] flex-shrink-0">
                              {fmtCode(u.manager_code)}
                            </div>
                            <div>
                              <p className="font-semibold text-[#111110]">{u.name ?? '—'}</p>
                              <p className="text-[11px] text-[#9a9a95]">{u.email}</p>
                            </div>
                          </div>
                        </td>

                        {/* Пароль */}
                        <td className="px-4 py-3">
                          {editingPassword === u.id ? (
                            <input
                              autoFocus type="text"
                              value={editPasswordValue}
                              onChange={e => setEditPasswordValue(e.target.value)}
                              onBlur={() => savePassword(u.id)}
                              onKeyDown={e => { if (e.key === 'Enter') savePassword(u.id); if (e.key === 'Escape') setEditingPassword(null) }}
                              className="font-mono text-[12px] border border-blue-300 rounded px-2 py-0.5 w-36 outline-none"
                              placeholder="новый пароль"
                            />
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span
                                onClick={() => startEditPassword(u)}
                                className="font-mono text-[12px] text-[#9a9a95] cursor-pointer hover:text-blue-600"
                                title="Задать новый пароль (посмотреть существующий нельзя)">
                                ••••••••
                              </span>
                              <button onClick={() => startEditPassword(u)} className="text-[#d4d4ce] hover:text-blue-400 text-[11px]">✏️</button>
                              <button onClick={() => resetLink(u.id)} className="text-[#d4d4ce] hover:text-blue-500 text-[11px]" title="Ссылка: пусть задаст пароль сам">🔗</button>
                            </div>
                          )}
                        </td>

                        {/* Роль */}
                        <td className="px-4 py-3">
                          <select value={u.role}
                            onChange={e => updateUser(u.id, { role: e.target.value as User['role'] })}
                            className={`text-[11px] font-medium px-2 py-1 rounded-full border-0 cursor-pointer ${rl.color}`}>
                            <option value="manager">Менеджер</option>
                            <option value="buyer">Закупщик</option>
                            <option value="measurer">Замерщик</option>
                            <option value="installer">Монтажник</option>
                            <option value="ceo">CEO</option>
                            <option value="cfo">Финдиректор</option>
                            <option value="commercial">Коммерческий</option>
                            <option value="production">Производство</option>
                            <option value="seo">SEO</option>
                            <option value="admin">Администратор</option>
                          </select>
                          {u.role === 'production' && (() => {
                            const stOpen  = expandedStations.has(u.id)
                            const enabled = STATIONS.filter(s => (u.production_stations ?? []).includes(s.value))
                            return (
                              <div className="mt-1.5 max-w-[240px]">
                                <button onClick={() => toggleStations(u.id)}
                                  className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#f0f0ec] text-[#6b6b66] hover:bg-[#e8e8e4]"
                                  title="Этапы цеха — какие задачи видит рабочий. Нажми, чтобы добавить или убрать.">
                                  <span className="text-[9px]">{stOpen ? '▼' : '▶'}</span>
                                  <span>Этапы</span>
                                  <span className="text-[#9a9a95] font-normal">
                                    · {enabled.length ? enabled.map(s => s.label).join(', ') : 'не заданы'}
                                  </span>
                                </button>
                                {stOpen && (
                                  <div className="mt-1.5 flex flex-wrap gap-1">
                                    {STATIONS.map(s => {
                                      const on = (u.production_stations ?? []).includes(s.value)
                                      return (
                                        <button key={s.value}
                                          onClick={() => {
                                            const cur = u.production_stations ?? []
                                            const next = on ? cur.filter(x => x !== s.value) : [...cur, s.value]
                                            updateUser(u.id, { production_stations: next })
                                          }}
                                          className={`text-[10px] px-2 py-0.5 rounded-full font-medium transition-colors ${on ? 'bg-orange-100 text-orange-700' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                                          {on ? '✓ ' : ''}{s.label}
                                        </button>
                                      )
                                    })}
                                  </div>
                                )}
                              </div>
                            )
                          })()}
                          {/* Доступ к «Деньгам» цеха: read-only витрина финансов производства */}
                          {!isAdmin && u.role !== 'ceo' && u.role !== 'cfo' && (
                            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                              <button
                                onClick={() => updateUser(u.id, { can_view_money: !u.can_view_money })}
                                title="Видит раздел «Деньги» в производстве (финмодель, ТБ, бонусный фонд). Только просмотр."
                                className={`text-[10px] px-2 py-0.5 rounded-full font-medium transition-colors ${u.can_view_money ? 'bg-amber-100 text-amber-700' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                                💰 Деньги: {u.can_view_money ? 'видит' : 'нет'}
                              </button>
                              {u.role === 'production' && (
                                <button
                                  onClick={() => updateUser(u.id, { bonus_eligible: !u.bonus_eligible })}
                                  title="Участвует в бонусном фонде цеха. Состав назначает владелец — стаж рядом только справка."
                                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium transition-colors ${u.bonus_eligible ? 'bg-emerald-100 text-emerald-700' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                                  🏆 Бонус: {u.bonus_eligible ? 'да' : 'нет'}
                                </button>
                              )}
                              <label className="flex items-center gap-1 text-[10px] text-[#9a9a95]" title="Дата приёма на работу — справка рядом с составом бонусного фонда, на участие не влияет">
                                Принят:
                                <input type="date" value={u.hired_at ?? ''}
                                  onChange={e => updateUser(u.id, { hired_at: e.target.value || null })}
                                  className="border border-[#e4e4e0] rounded-md px-1.5 py-0.5 text-[10px] font-mono bg-white outline-none focus:border-[#111110]" />
                              </label>
                            </div>
                          )}
                        </td>

                        {/* Код менеджера */}
                        <td className="px-3 py-3 text-center">
                          <input
                            type="number" min="0" max="99"
                            value={u.manager_code ?? 0}
                            onChange={e => updateUser(u.id, { manager_code: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })}
                            className="w-14 text-center border border-[#e4e4e0] rounded-lg px-2 py-1 text-[12px] font-mono outline-none focus:border-[#111110]"
                            title={`Формат: ${fmtCode(u.manager_code)}`}
                          />
                        </td>

                        {/* Максимальная скидка */}
                        <td className="px-3 py-3 text-center">
                          {isAdmin ? (
                            <span className="text-[11px] text-[#9a9a95] font-mono">∞</span>
                          ) : u.max_discount_percent === null ? (
                            <button
                              onClick={() => updateUser(u.id, { max_discount_percent: 10 })}
                              className="text-[11px] px-2.5 py-1 rounded-full font-medium bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200"
                              title="Нажми чтобы задать лимит 10%">
                              не задан
                            </button>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <input
                                type="number" min="0" max="100"
                                value={u.max_discount_percent}
                                onChange={e => updateUser(u.id, { max_discount_percent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                                className="w-14 text-center border border-[#e4e4e0] rounded-lg px-2 py-1 text-[12px] font-mono outline-none focus:border-[#111110]"
                              />
                              <span className="text-[11px] text-[#9a9a95]">%</span>
                            </div>
                          )}
                        </td>

                        {/* Право удаления */}
                        <td className="px-3 py-3 text-center">
                          {isAdmin ? (
                            <span className="text-[11px] font-semibold text-emerald-600">✓</span>
                          ) : (
                            <button
                              onClick={() => updateUser(u.id, { can_delete: !u.can_delete })}
                              className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors ${u.can_delete ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                              {u.can_delete ? '✓ да' : '✕ нет'}
                            </button>
                          )}
                        </td>

                        {/* Видимость заказов */}
                        <td className="px-3 py-3 text-center">
                          {isAdmin ? (
                            <span className="text-[11px] font-semibold text-emerald-600">Все</span>
                          ) : (
                            <button
                              onClick={() => updateUser(u.id, { see_all_orders: !u.see_all_orders })}
                              className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors ${u.see_all_orders ? 'bg-blue-50 text-blue-700 hover:bg-blue-100' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                              {u.see_all_orders ? 'Все' : 'Свои'}
                            </button>
                          )}
                        </td>

                        {/* Видимость клиентов */}
                        <td className="px-3 py-3 text-center">
                          {isAdmin ? (
                            <span className="text-[11px] font-semibold text-emerald-600">Все</span>
                          ) : (
                            <button
                              onClick={() => updateUser(u.id, { can_view_all_clients: !u.can_view_all_clients })}
                              className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors ${u.can_view_all_clients ? 'bg-blue-50 text-blue-700 hover:bg-blue-100' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                              {u.can_view_all_clients ? 'Все' : 'Свои'}
                            </button>
                          )}
                        </td>

                        {/* Видимость лидов CRM */}
                        <td className="px-3 py-3 text-center">
                          {isAdmin ? (
                            <span className="text-[11px] font-semibold text-emerald-600">Все</span>
                          ) : (
                            <button
                              onClick={() => updateUser(u.id, { can_view_all_deals: !u.can_view_all_deals })}
                              className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors ${u.can_view_all_deals ? 'bg-blue-50 text-blue-700 hover:bg-blue-100' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                              {u.can_view_all_deals ? 'Все' : 'Свои'}
                            </button>
                          )}
                        </td>

                        {/* AmoCRM User ID */}
                        <td className="px-3 py-3 text-center">
                          <input
                            type="number" min="0"
                            value={u.amo_user_id ?? ''}
                            placeholder="ID"
                            onChange={e => updateUser(u.id, { amo_user_id: e.target.value ? Number(e.target.value) : null })}
                            className="w-24 text-center border border-[#e4e4e0] rounded-lg px-2 py-1 text-[12px] font-mono outline-none focus:border-[#111110] placeholder-[#c4c4be]"
                          />
                        </td>

                        <td className="px-3 py-3 text-center">
                          <input
                            defaultValue={u.pbx_ext ?? ''}
                            placeholder="—"
                            inputMode="numeric"
                            onBlur={e => { const v = e.target.value.replace(/\D/g, '') || null; if (v !== (u.pbx_ext ?? null)) updateUser(u.id, { pbx_ext: v }) }}
                            className="w-16 text-center border border-[#e4e4e0] rounded-lg px-2 py-1 text-[12px] font-mono outline-none focus:border-[#111110] placeholder-[#c4c4be]"
                          />
                        </td>

                        {/* Статус */}
                        <td className="px-3 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button onClick={() => updateUser(u.id, { active: !u.active })}
                              className={`text-[11px] px-2 py-1 rounded-full font-medium transition-colors ${u.active ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'bg-[#f0f0ec] text-[#9a9a95]'}`}>
                              {u.active ? 'Активен' : 'Откл.'}
                            </button>
                            <button
                              onClick={async () => {
                                const res = await fetch('/api/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'telegram_code', userId: u.id }) })
                                const data = await res.json()
                                if (data.code) setTelegramCode({ userId: u.id, code: data.code })
                              }}
                              className={`text-[11px] px-2 py-1 rounded-full transition-colors ${
                                u.telegram_bound
                                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'bg-blue-50 text-blue-600 hover:bg-blue-100'}`}
                              title={u.telegram_bound
                                ? 'Telegram привязан. Нажмите, чтобы выдать новый код (перепривязка)'
                                : 'Не привязан к боту — уведомления не приходят. Нажмите, чтобы выдать код'}>
                              {u.telegram_bound ? 'TG ✓' : 'TG'}
                            </button>
                          </div>
                        </td>

                        {/* Доступ — expand button */}
                        <td className="px-3 py-3 text-center">
                          {isAdmin ? (
                            <span className="text-[10px] text-[#9a9a95]">Всё</span>
                          ) : isBuyer ? (
                            <div className="flex flex-col items-center gap-1">
                              <select
                                value={perms.b2b_client_scope ?? ''}
                                onChange={e => setBuyerScope(u, (e.target.value || null) as 'mglass_only' | 'all_clients' | null)}
                                title="Доступ закупщика к B2B-калькулятору"
                                className="text-[10px] font-medium px-2 py-1 rounded-full border border-[#e4e4e0] bg-white cursor-pointer outline-none focus:border-[#111110]">
                                <option value="">Только каталог</option>
                                <option value="mglass_only">Просчёт: M GLASS</option>
                                <option value="all_clients">Просчёт: все клиенты</option>
                              </select>
                              <button
                                onClick={() => togglePerm(u, 'manager_workspace')}
                                title="Вкладка «Менеджер»: полный контур MGlass (B2C) + B2B поверх закупщика"
                                className={`text-[10px] px-2.5 py-1 rounded-full font-medium transition-colors ${perms.manager_workspace ? 'bg-[#111110] text-white hover:opacity-90' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                                {perms.manager_workspace ? '✓ Менеджер' : '+ Менеджер'}
                              </button>
                              <button
                                onClick={() => togglePerm(u, 'margin_edit')}
                                title="«Маржа» в «Воронке и продажах»: видеть и дописывать расходы объектов. Каждая правка — в журнале действий"
                                className={`text-[10px] px-2.5 py-1 rounded-full font-medium transition-colors ${perms.margin_edit ? 'bg-[#111110] text-white hover:opacity-90' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                                {perms.margin_edit ? '✓ Маржа' : '+ Маржа'}
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center gap-1">
                              <button
                                onClick={() => toggleExpandPerms(u.id)}
                                className={`text-[10px] px-2.5 py-1 rounded-full font-medium transition-colors ${permsExpanded ? 'bg-[#111110] text-white' : 'bg-[#f0f0ec] text-[#6b6b66] hover:bg-[#e8e8e4]'}`}
                                title="Настроить разделы доступа">
                                {permsExpanded ? '▲ Скрыть' : '▼ Права'}
                              </button>
                              {u.role === 'manager' && (
                                <select
                                  value={perms.home_route ?? ''}
                                  onChange={e => setHomeRoute(u, (e.target.value || null) as ManagerHome | null)}
                                  title="Куда попадает человек со входа в приложение"
                                  className="text-[10px] font-medium px-2 py-1 rounded-full border border-[#e4e4e0] bg-white cursor-pointer outline-none focus:border-[#111110]">
                                  <option value="">Вход: Утро (главная)</option>
                                  {MANAGER_HOMES.map(h => (
                                    <option key={h.value} value={h.value}>Вход: {h.label}</option>
                                  ))}
                                </select>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>

                      {/* Permissions expansion row */}
                      {!isAdmin && !isBuyer && permsExpanded && (
                        <tr key={`${u.id}-perms`} className="bg-[#fafaf9]">
                          <td colSpan={11} className="px-6 py-4 border-t border-[#f0f0ec]">
                            <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-2.5">Разделы меню</p>
                            <div className="flex flex-wrap gap-2">
                              {PERM_LABELS.map(p => {
                                const enabled = perms[p.key]
                                return (
                                  <button
                                    key={p.key}
                                    onClick={() => togglePerm(u, p.key)}
                                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-all ${
                                      enabled
                                        ? 'bg-white border-emerald-300 text-emerald-700 shadow-sm hover:border-emerald-400'
                                        : 'bg-[#f5f5f3] border-[#e4e4e0] text-[#b8b8b2] hover:bg-[#efefec] hover:text-[#6b6b66]'
                                    }`}>
                                    <span className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center flex-shrink-0 text-[9px] font-bold ${
                                      enabled ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-[#d4d4ce] bg-white'
                                    }`}>
                                      {enabled ? '✓' : ''}
                                    </span>
                                    <span>{p.icon}</span>
                                    <span>{p.label}</span>
                                  </button>
                                )
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Telegram code modal */}
        {telegramCode && (
          <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setTelegramCode(null)}>
            <div className="bg-white rounded-xl p-6 w-full max-w-xs shadow-xl text-center" onClick={e => e.stopPropagation()}>
              <p className="text-[13px] text-[#9a9a95] mb-2">Telegram-код (15 минут)</p>
              <p className="text-4xl font-mono font-bold text-[#111110] tracking-widest mb-4">{telegramCode.code}</p>
              <p className="text-[11px] text-[#9a9a95] mb-4">Отправь этот код боту MGlass в Telegram</p>
              <button onClick={() => setTelegramCode(null)} className="w-full bg-[#f0f0ec] text-[#6b6b66] text-[13px] font-medium rounded-lg py-2">Закрыть</button>
            </div>
          </div>
        )}

        {/* Invite modal */}
        {showInvite && (
          <div
            className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4 overflow-y-auto"
            onClick={e => { if (e.target === e.currentTarget) closeInvite() }}>
            <div className="bg-white rounded-xl border border-[#e4e4e0] p-6 w-full max-w-sm shadow-xl">
              {inviteLink ? (
                <>
                  <h2 className="text-[15px] font-semibold text-[#111110] mb-2">Ссылка для входа</h2>
                  <p className="text-[12px] text-[#6b6b66] mb-3">Отправьте её человеку (Telegram/WhatsApp). Он откроет и задаст <b>свой</b> пароль — вы его не вводите и не видите. Ссылка одноразовая, действует 7 дней.</p>
                  <div className="flex gap-2 mb-3">
                    <input readOnly value={inviteLink} onFocus={e => e.currentTarget.select()}
                      className="flex-1 border border-[#e4e4e0] rounded-lg px-3 py-2 text-[11px] font-mono text-[#6b6b66] outline-none" />
                    <button type="button" onClick={copyInviteLink}
                      className="px-3 bg-[#111110] text-white text-[12px] font-medium rounded-lg hover:bg-[#2a2a28] whitespace-nowrap">
                      {linkCopied ? 'Скопировано' : 'Копировать'}
                    </button>
                  </div>
                  <button type="button" onClick={closeInvite}
                    className="w-full bg-[#f0f0ec] text-[#6b6b66] text-[13px] font-medium rounded-lg py-2 hover:bg-[#e8e8e4]">
                    Готово
                  </button>
                </>
              ) : (
                <>
                  <h2 className="text-[15px] font-semibold text-[#111110] mb-1">Новый пользователь</h2>
                  <p className="text-[12px] text-[#8a8a85] mb-4">Лучше «Пригласить ссылкой»: человек задаёт свой пароль сам, вы его не вводите и не видите.</p>
                  <form onSubmit={handleInvite} className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1">Имя</label>
                      <input value={inviteName} onChange={e => setInviteName(e.target.value)}
                        placeholder="Александра"
                        className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[#111110]" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1">Email</label>
                      <input type="email" required value={inviteEmail} onChange={e => setInviteEmail(e.target.value)}
                        placeholder="manager@mglass.ru"
                        className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[#111110]" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1">Роль</label>
                      <select value={inviteRole} onChange={e => setInviteRole(e.target.value as typeof inviteRole)}
                        className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[#111110]">
                        <optgroup label="Разделы">
                          <option value="partner">Клиент B2B</option>
                          <option value="manager">Менеджер M-Glass</option>
                          <option value="production">Работник производства</option>
                          <option value="office">Офис-менеджер</option>
                          <option value="logist">Логистика</option>
                          <option value="buyer">Склад</option>
                        </optgroup>
                        <optgroup label="Прочие">
                          <option value="measurer">Замерщик</option>
                          <option value="installer">Монтажник</option>
                          <option value="admin">Администратор</option>
                        </optgroup>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1">Пароль <span className="normal-case text-[#c4c4be]">(необязательно)</span></label>
                      <input type="text" minLength={6} value={invitePassword} onChange={e => setInvitePassword(e.target.value)}
                        placeholder="только если задаёте вручную"
                        className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] font-mono outline-none focus:border-[#111110]" />
                    </div>
                    {error && <p className="text-[12px] text-red-600 bg-red-50 px-3 py-2 rounded-lg">{error}</p>}
                    <button type="button" onClick={inviteByLink} disabled={saving || !inviteEmail}
                      className="w-full bg-[#111110] text-white text-[13px] font-medium rounded-lg py-2 hover:bg-[#2a2a28] disabled:opacity-40">
                      {saving ? 'Создание...' : '🔗 Пригласить ссылкой'}
                    </button>
                    <div className="flex gap-2">
                      <button type="submit" disabled={saving || !invitePassword}
                        className="flex-1 bg-white border border-[#e4e4e0] text-[#6b6b66] text-[12px] font-medium rounded-lg py-2 hover:bg-[#f6f6f4] disabled:opacity-40">
                        Создать с паролем
                      </button>
                      <button type="button" onClick={closeInvite}
                        className="flex-1 bg-[#f0f0ec] text-[#6b6b66] text-[12px] font-medium rounded-lg py-2 hover:bg-[#e8e8e4]">
                        Отмена
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
