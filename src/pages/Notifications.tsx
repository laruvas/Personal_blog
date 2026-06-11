import { useState, type ComponentType, type SVGProps } from 'react'
import { Button, Tabs, type TabItem } from '../components/UI'
import {
  IconCheck, IconCalendar, IconUser, IconDollar,
  IconStar, IconClose, IconClock,
} from '../components/Icons'
import { notifications as initial, loc } from '../data/mock'
import { useT, useSettings } from '../i18n/SettingsContext'
import EmptyState from '../components/EmptyState'
import type { AppNotification, NotificationKind } from '../types'

const ICONS: Record<NotificationKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  check: IconCheck, calendar: IconCalendar, user: IconUser,
  dollar: IconDollar, star: IconStar, close: IconClose, clock: IconClock,
}

type NotifTab = 'all' | 'unread' | 'mentions'

export default function Notifications() {
  const t = useT()
  const { lang } = useSettings()
  const [items, setItems] = useState<AppNotification[]>(initial)
  const [tab, setTab] = useState<NotifTab>('all')

  const visible = tab === 'unread' ? items.filter(i => i.unread) : items
  const unreadCount = items.filter(i => i.unread).length

  const markAll = () => setItems(items.map(i => ({ ...i, unread: false })))
  const markOne = (id: number) => setItems(items.map(i => i.id === id ? { ...i, unread: false } : i))

  const TABS: TabItem<NotifTab>[] = [
    { value: 'all',     label: t('notif.tab.all'),     count: items.length },
    { value: 'unread',  label: t('notif.tab.unread'),  count: unreadCount },
    { value: 'mentions',label: t('notif.tab.mentions') },
  ]

  return (
    <>
      <div className="flex-between mb-6">
        <div>
          <h1>{t('notif.title')}</h1>
          <p className="subtitle mt-2">{t('notif.subtitle')}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={markAll}>{t('notif.markAllRead')}</Button>
      </div>

      <Tabs items={TABS} value={tab} onChange={setTab} />

      <div className="notif-list">
        {visible.map((n) => {
          const Icon = ICONS[n.kind] || IconCheck
          return (
            <div className="notif-row" key={n.id} onClick={() => markOne(n.id)}>
              <div className={`notif-dot ${!n.unread ? 'read' : ''}`} />
              <div className={`notif-icon ${n.tone === 'accent' ? 'accent' : ''}`}>
                <Icon />
              </div>
              <div className="notif-content">
                <div style={{ fontWeight: 600 }}>{loc(n.title, lang)}</div>
                <div className="text-muted" style={{ fontSize: 13 }}>{loc(n.text, lang)}</div>
              </div>
              <div className="notif-time">{loc(n.time, lang)}</div>
            </div>
          )
        })}
        {visible.length === 0 && (
          <EmptyState illustration="bell" title={t('notif.empty')} />
        )}
      </div>
    </>
  )
}
