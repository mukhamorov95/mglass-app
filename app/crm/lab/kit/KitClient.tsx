'use client'

import { useState } from 'react'
import Link from 'next/link'
import { TOKENS, TYPE, RADIUS, type Theme } from '@/lib/design/tokens'
import {
  MgRoot, Tile, Button, IconButton, AiButton, AiOrb, Badge, Chip, Dot, Avatar, Switch, Card, Panel, Kpi, PageHeader, SectionLabel, NavItem, Sidebar,
  Segmented, Drawer, Timeline, Skeleton, LoadFail, Empty, Proto, Spark,
  IconInbox, IconSun, IconCal, IconBoard, IconUser, IconHome, IconSearch, IconX, IconCopy, IconPhone, IconMoon, IconShield, IconCheck, IconAlert, IconFlag, IconClock, IconRub, IconTag,
} from '@/components/mg'

// Витрина дизайн-системы M-Glass OS (вариант C «Интеллект»): всё, из чего собираются экраны, в обеих темах.
// Данных нет — только образцы; кнопки ничего не пишут.

const GROUPS: { title: string; keys: string[] }[] = [
  { title: 'Поверхности', keys: ['bg', 'surface', 'surface2', 'elevated'] },
  { title: 'Текст и линии', keys: ['label', 'label2', 'label3', 'separator', 'fill', 'fill2'] },
  { title: 'Состояния', keys: ['red', 'orange', 'green', 'blue'] },
  { title: 'ИИ', keys: ['ai1', 'ai2', 'ai3', 'ai4'] },
]
const ICONS = { IconInbox, IconSun, IconCal, IconBoard, IconUser, IconHome, IconSearch, IconX, IconCopy, IconPhone, IconMoon, IconShield, IconCheck, IconAlert, IconFlag, IconClock, IconRub, IconTag }

export default function KitClient() {
  const [theme, setTheme] = useState<Theme>('light')
  const [seg, setSeg] = useState<'board' | 'table'>('board')
  const [sw, setSw] = useState(true)
  const [drawer, setDrawer] = useState(false)
  const [tile, setTile] = useState<string | null>('late')
  const t = TOKENS[theme]

  return (
    <MgRoot theme={theme} className="fixed inset-0 z-[60] flex">
      <Sidebar>
        <div className="flex items-center gap-2 px-2 py-1.5"><span className="grid h-6 w-6 place-items-center rounded-[7px] bg-[var(--mg-tint)] text-[11px] font-bold text-[var(--mg-onTint)]">M</span><span className="text-[14px] font-semibold">Дизайн-система</span></div>
        <SectionLabel>Основа</SectionLabel>
        {['Цвет', 'Типографика', 'Значки'].map(x => <NavItem key={x} label={x} dot="plain" onClick={() => document.getElementById(x)?.scrollIntoView({ behavior: 'smooth' })} />)}
        <SectionLabel>Компоненты</SectionLabel>
        {['Плитки', 'Стекло', 'Кнопки', 'Состояния', 'Поверхности', 'Меню', 'ИИ', 'Шторка', 'Загрузка'].map(x => <NavItem key={x} label={x} dot="plain" onClick={() => document.getElementById(x)?.scrollIntoView({ behavior: 'smooth' })} />)}
        <SectionLabel>Правила</SectionLabel>
        <NavItem label="Честность ИИ" dot="ai" onClick={() => document.getElementById('Правила')?.scrollIntoView({ behavior: 'smooth' })} />
        <div className="flex-1" />
        <Link href="/crm/lab" className="mb-2 px-2 text-[12px] text-[var(--mg-blue)]">← Прототипы</Link>
        <Segmented value={theme} onChange={setTheme} items={[{ id: 'light', label: <><IconSun s={13} />Светлая</> }, { id: 'dark', label: <><IconMoon s={13} />Тёмная</> }]} />
      </Sidebar>

      <main className="mg-scroll relative min-w-0 flex-1 overflow-y-auto px-8 py-6">
        <PageHeader title="M-Glass OS · B+C «Стекло + Интеллект»" sub="Выбрано 08.12.2026: стекло и плитки-фильтры от B, слой ИИ от C. Apple — основа, Attio — порядок записей, Linear — плотность. Все цвета — токены lib/design/tokens.ts."
          right={<Badge tone="green">утверждено</Badge>} />

        <Block id="Цвет" title="Цвет" note="Цвет есть только у состояний и ИИ. Всё остальное — графит и нейтральные поверхности.">
          <div className="grid grid-cols-4 gap-3">
            {GROUPS.map(g => (
              <Card key={g.title} className="p-3">
                <div className="mb-2 text-[11px] font-medium text-[var(--mg-label2)]">{g.title}</div>
                {g.keys.map(k => (
                  <div key={k} className="flex items-center gap-2 py-1"><span className="h-6 w-6 shrink-0 rounded-[6px] border border-[var(--mg-separator)]" style={{ background: `var(--mg-${k})` }} /><span className="text-[12px] font-medium">{k}</span><span className="ml-auto font-mono text-[10px] text-[var(--mg-label3)]">{t[k]}</span></div>
                ))}
              </Card>
            ))}
          </div>
        </Block>

        <Block id="Типографика" title="Типографика" note="SF Pro на Apple-устройствах, иначе системный шрифт. Цифры — tabular-nums.">
          <Card className="divide-y divide-[var(--mg-separator)]">
            {Object.entries(TYPE).map(([k, cls]) => <div key={k} className="flex items-baseline gap-4 px-4 py-2"><span className="w-24 shrink-0 text-[11px] text-[var(--mg-label3)]">{k}</span><span className={cls}>Душевая 900 × 1900, 48 500 ₽</span></div>)}
          </Card>
          <p className="mt-2 text-[11px] text-[var(--mg-label3)]">Радиусы: {Object.entries(RADIUS).map(([k, v]) => `${k} ${v}`).join(' · ')}. Отступы — шаг 4 px.</p>
        </Block>

        <Block id="Значки" title="Значки" note="Линия 1.8, цвет от текста. Свой цвет — только у знака ИИ.">
          <Card className="flex flex-wrap gap-2 p-3">
            {Object.entries(ICONS).map(([n, C]) => <span key={n} title={n} className="grid h-10 w-10 place-items-center rounded-[8px] bg-[var(--mg-fill2)] text-[var(--mg-label)]"><C s={18} /></span>)}
            <span title="Spark" className="grid h-10 w-10 place-items-center rounded-[8px] bg-[var(--mg-fill2)]"><Spark s={18} /></span>
          </Card>
        </Block>

        <Block id="Плитки" title="Плитки-фильтры (от B)" note="Как в «Напоминаниях»: цветной круг, число, подпись. Нажатая плитка заливается цветом и фильтрует список.">
          <div className="grid grid-cols-4 gap-3">
            <Tile label="Просрочено" count={149} icon={<IconAlert s={16} />} tone="red" active={tile === 'late'} onClick={() => setTile(tile === 'late' ? null : 'late')} />
            <Tile label="Сегодня" count={27} icon={<IconCal s={16} />} tone="blue" active={tile === 'today'} onClick={() => setTile(tile === 'today' ? null : 'today')} />
            <Tile label="Без шага" count={85} icon={<IconFlag s={16} />} tone="orange" active={tile === 'none'} onClick={() => setTile(tile === 'none' ? null : 'none')} />
            <Tile label="Без движения" count={124} icon={<IconClock s={16} />} active={tile === 'stuck'} onClick={() => setTile(tile === 'stuck' ? null : 'stuck')} />
          </div>
        </Block>

        <Block id="Стекло" title="Стекло (от B)" note="Хром, плавающие панели и острова — полупрозрачные с размытием; данные под ними не теряются.">
          <div className="relative overflow-hidden rounded-[18px] p-6" style={{ background: 'linear-gradient(135deg,var(--mg-ai1),var(--mg-ai4) 55%,var(--mg-ai3))' }}>
            <div className="grid grid-cols-3 gap-3">
              <Card glass className="p-4"><div className="text-[11px] text-[var(--mg-label2)]">Карточка-остров</div><div className="mt-1 text-[20px] font-semibold tabular-nums">48 500 ₽</div><div className="text-[11px] text-[var(--mg-label3)]">душевая 900 × 1900</div></Card>
              <Card glass className="flex items-center gap-2 p-4"><Spark s={18} /><span className="text-[13px] font-medium">Слой ИИ поверх стекла</span><Proto /></Card>
              <div className="flex items-center justify-center"><Segmented value={seg} onChange={setSeg} items={[{ id: 'board', label: 'Доска' }, { id: 'table', label: 'Таблица' }]} /></div>
            </div>
          </div>
        </Block>

        <Block id="Кнопки" title="Кнопки" note="Одна главная кнопка на экран. Опасное действие — красной рамкой, с подтверждением на экране.">
          <Card className="flex flex-wrap items-center gap-2 p-4">
            <Button kind="primary">Создать сделку</Button><Button>Отложить</Button><Button kind="ghost">Отмена</Button><Button kind="danger">Стоп-кран</Button>
            <Button kind="primary" disabled>Недоступно</Button>
            <span className="mx-2 h-6 w-px bg-[var(--mg-separator)]" />
            <Button size="s" kind="primary">Малая</Button><Button size="s">Малая</Button>
            <IconButton label="Копировать"><IconCopy s={16} /></IconButton><IconButton label="Закрыть"><IconX /></IconButton>
            <span className="mx-2 h-6 w-px bg-[var(--mg-separator)]" />
            <Segmented value={seg} onChange={setSeg} items={[{ id: 'board', label: <><IconBoard s={13} />Доска</> }, { id: 'table', label: 'Таблица' }]} />
            <Switch on={sw} onChange={setSw} label="Переключатель" />
          </Card>
        </Block>

        <Block id="Состояния" title="Состояния" note="Точка + слово: цвет никогда не единственный носитель смысла.">
          <Card className="flex flex-wrap items-center gap-2 p-4">
            <Badge tone="red">Просрочено</Badge><Badge tone="orange">Без шага</Badge><Badge tone="blue">Сегодня</Badge><Badge tone="green">Оплачено</Badge><Badge>Выключен</Badge><Badge tone="ai">ИИ предлагает</Badge>
            <span className="mx-2 h-6 w-px bg-[var(--mg-separator)]" />
            <Chip>душевая</Chip><Chip tone="green">можно сам</Chip><Chip tone="red">только с вашего «да»</Chip>
            <span className="mx-2 h-6 w-px bg-[var(--mg-separator)]" />
            <Dot tone="red" /><Dot tone="orange" /><Dot tone="blue" /><Dot tone="green" /><Dot />
            <span className="mx-2 h-6 w-px bg-[var(--mg-separator)]" />
            <Avatar name="Яна Петрова" /><Avatar name="Алина" size={28} /><Avatar name="Аналитик" size={28} strong />
          </Card>
        </Block>

        <Block id="Поверхности" title="Поверхности" note="Плитка KPI всегда говорит, откуда число. Панель — заголовок, счётчик, действие справа.">
          <div className="grid grid-cols-4 gap-3">
            <Kpi label="Сделок в работе" value="365" sub="воронка «Продажи», amo" />
            <Kpi label="Просрочено" value="149" sub="задачи с прошедшим сроком" tone="red" />
            <Kpi label="Автоматизаций в норме" value="17 из 19" sub="cron_runs" tone="orange" />
            <Kpi label="Ждут согласования" value="—" sub="очереди ещё нет" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Panel title="Панель со списком" count={3} right={<Button size="s" kind="ghost">Все</Button>}>
              {['Позвонить по замеру', 'Отправить КП', 'Напомнить об оплате'].map((x, i) => <div key={x} className="flex items-center gap-2 border-t border-[var(--mg-separator)] px-4 py-2.5 first:border-0"><Dot tone={i === 0 ? 'red' : i === 1 ? 'blue' : 'plain'} />{x}<span className="ml-auto text-[11px] text-[var(--mg-label3)]">{['вчера', 'сегодня, 15:00', 'завтра'][i]}</span></div>)}
            </Panel>
            <Panel title="Пустое состояние"><div className="p-4"><Empty title="Здесь пока пусто" sub="Сделки появятся после первой заявки" /></div></Panel>
          </div>
        </Block>

        <Block id="Меню" title="Боковое меню" note="Стекло поверх фона. Пункт, который ещё не открывается, выключен с подсказкой.">
          <div className="flex h-[300px] overflow-hidden rounded-[14px] border border-[var(--mg-separator)]">
            <Sidebar>
              <NavItem icon={<IconInbox s={15} />} label="Входящие" count={4} onClick={() => {}} />
              <NavItem icon={<IconSun s={15} />} label="Сегодня" active />
              <NavItem icon={<IconCal s={15} />} label="Задачи" />
              <SectionLabel>Виды</SectionLabel>
              <NavItem dot="red" label="Просрочено" count={149} onClick={() => {}} />
              <NavItem dot="orange" label="Без шага" count={85} onClick={() => {}} />
              <div className="flex-1" />
              <AiButton note="прототип">Спросить ИИ</AiButton>
            </Sidebar>
            <div className="flex-1 bg-[var(--mg-bg)]" />
          </div>
        </Block>

        <Block id="ИИ" title="ИИ" note="Градиент — подпись ИИ. Он ведёт только к настоящему ИИ или к панели с меткой «прототип».">
          <Card className="flex items-center gap-6 p-4">
            <AiOrb /><AiButton note="прототип" className="w-[240px]">Спросить ИИ</AiButton>
            <div className="rounded-[12px] border border-[var(--mg-separator)] px-3 py-2"><div className="flex items-center gap-1.5 text-[11px] font-medium"><Spark s={12} />Совет ИИ <Proto /></div><div className="mt-0.5 text-[12px] text-[var(--mg-label2)]">Клиент ждёт ответа 2 дня — напомнить о себе</div></div>
          </Card>
        </Block>

        <Block id="Шторка" title="Шторка" note="Запись, агент, ИИ-панель открываются справа; экран под ней не теряется.">
          <Button kind="primary" onClick={() => setDrawer(true)}>Открыть шторку</Button>
        </Block>

        <Block id="Загрузка" title="Загрузка и ошибка" note="Скелетон той же формы, что данные. Ошибка — одной строкой с «Повторить».">
          <div className="grid grid-cols-2 gap-3">
            <Card className="space-y-2 p-4" ><Skeleton w="40%" h={14} /><Skeleton w="80%" /><Skeleton w="65%" /><Skeleton h={60} r={10} /></Card>
            <div className="space-y-3"><LoadFail reason="сервер не ответил за 20 секунд" onRetry={() => {}} /><Timeline items={[{ id: 1, tone: 'red', text: 'Крон упал: нет GCAL_ICS_URL', when: '2 ч назад' }, { id: 2, text: 'Сводка отправлена', when: 'вчера' }]} /></div>
          </div>
        </Block>

        <Block id="Правила" title="Правила честности" note="Не имитировать работающий ИИ, которого нет.">
          <Card className="grid grid-cols-2 gap-x-6 gap-y-2 p-4 text-[12px]">
            {[
              ['Подключено и работает', 'обычный вид, без меток'],
              ['Нарисовано, но не подключено', 'метка «прототип», кнопка выключена'],
              ['Запланировано', 'метка «план · не подключены», пустая шкала доверия'],
              ['Число без источника', 'не показывается — «—» и подпись почему'],
              ['Действие наружу (клиенту, партнёру)', 'только после «да» владельца, чип красный'],
              ['ИИ советует', 'знак Spark и подпись, решение за человеком'],
            ].map(([a, b]) => <div key={a} className="contents"><span className="font-medium">{a}</span><span className="text-[var(--mg-label2)]">{b}</span></div>)}
          </Card>
        </Block>
        <div className="h-10" />

      </main>
      {drawer && (
          <Drawer title="Аналитик" sub="Аналитик B2B" lead={<Avatar name="Аналитик" size={28} strong />} right={<Badge tone="green">Включён</Badge>} onClose={() => setDrawer(false)}
            footer={<><Button disabled className="flex-1">Выключить</Button><Button disabled className="flex-1">Запустить</Button><Proto /></>}>
            <p className="text-[12px] text-[var(--mg-label2)]">Образец шторки. Содержимое — любое: поля записи, журнал, разговор с ИИ.</p>
          </Drawer>
        )}
    </MgRoot>
  )
}

function Block({ id, title, note, children }: { id: string; title: string; note: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-8 scroll-mt-6">
      <h2 className="text-[17px] font-semibold tracking-[-.2px]">{title}</h2>
      <p className="mb-3 text-[12px] text-[var(--mg-label2)]">{note}</p>
      {children}
    </section>
  )
}
