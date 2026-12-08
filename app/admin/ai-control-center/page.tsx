import { permanentRedirect } from 'next/navigation'

// AI Control Center слит с экраном «ИИ-агенты» (08.12.2026): рекомендации — в карточке
// агента «Рекомендации», проверка справочников и «Всё ли работает» — в /admin/health-check.
// Адрес оставлен ради старых ссылок и закладок.
export default function AIControlCenterMoved() {
  permanentRedirect('/admin/agents/recommendations')
}
