import MeClient from './MeClient'

// CRM «Мои цифры» (20.11): личный экран менеджера. Доступ — оболочка (sales)/layout.tsx;
// данные — только свои (воронка и задачи фильтруются на сервере, скорость — /api/crm/me/speed).
export default function MePage() {
  return <MeClient />
}
