// Static mock data that doesn't live on the server.
// `services` and `bookings` used to be here too, but they migrated to JSON Server.

import type { AppNotification, Lang, Localized, MaybeLocalized } from '../types'

export const notifications: AppNotification[] = [
  { id: 1, kind: 'check', tone: 'accent',
    title: { en: 'Booking confirmed', ru: 'Запись подтверждена' },
    text:  { en: 'Strategy session with Emily Martinez on Fri, Jun 13 at 11:30.',
             ru: 'Стратегическая сессия с Эмили Мартинес в пятницу, 13 июня в 11:30.' },
    time:  { en: '2m ago', ru: '2 мин назад' }, unread: true },
  { id: 2, kind: 'calendar',
    title: { en: 'Reminder · tomorrow at 10:00', ru: 'Напоминание · завтра в 10:00' },
    text:  { en: 'Strategy session with Maria O. starts in 18 hours.',
             ru: 'Стратегическая сессия с Марией О. начнётся через 18 часов.' },
    time:  { en: '1h ago', ru: '1 ч назад' }, unread: true },
  { id: 3, kind: 'user',
    title: { en: 'New client booking', ru: 'Новая запись клиента' },
    text:  { en: 'Ryan L. booked Premium intensive for Jun 24, 10:00.',
             ru: 'Райан Л. записался на Премиум-интенсив на 24 июня, 10:00.' },
    time:  { en: '3h ago', ru: '3 ч назад' }, unread: true },
  { id: 4, kind: 'dollar',
    title: { en: 'Payment received · $120', ru: 'Платёж получен · $120' },
    text:  { en: 'Strategy session payment from Emily M. cleared.',
             ru: 'Платёж за стратегическую сессию от Эмили М. зачислен.' },
    time:  { en: 'Yesterday', ru: 'Вчера' }, unread: true },
  { id: 5, kind: 'star',
    title: { en: 'New review · 5 stars', ru: 'Новый отзыв · 5 звёзд' },
    text:  { en: '"Incredibly helpful and well-structured." — Sara P.',
             ru: '«Невероятно полезно и хорошо структурировано.» — Сара П.' },
    time:  { en: '2d ago', ru: '2 дн назад' } },
  { id: 6, kind: 'close',
    title: { en: 'Appointment cancelled', ru: 'Запись отменена' },
    text:  { en: 'James D. cancelled Initial consultation for Jun 11.',
             ru: 'Джеймс Д. отменил первичную консультацию на 11 июня.' },
    time:  { en: '3d ago', ru: '3 дн назад' } },
  { id: 7, kind: 'clock',
    title: { en: 'Rescheduled by client', ru: 'Перенос клиентом' },
    text:  { en: 'Noah K. moved Account audit from Jun 28 → Jul 02.',
             ru: 'Ноа К. перенёс аудит аккаунта с 28 июня на 2 июля.' },
    time:  { en: '4d ago', ru: '4 дн назад' } },
]

/**
 * Extract a localized value:
 * - string  → returned as-is (back-compat for legacy data)
 * - Localized → returned in the requested lang, falling back to `en`
 * - null/undefined → empty string
 */
export function loc(field: MaybeLocalized, lang: Lang = 'en'): string {
  if (field == null) return ''
  if (typeof field === 'string') return field
  const obj = field as Localized
  return obj[lang] ?? obj.en ?? ''
}
