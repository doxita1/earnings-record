import { parseLocalDate, shiftDateString } from './dateUtils'
import { addCents } from './moneyUtils'
import type { OrderRecord } from './types'

export function getQuickExpectedDates(today: string) {
  const date = parseLocalDate(today)
  const friday = shiftDateString(today, (5 - date.getDay() + 7) % 7 || 7)
  const end = parseLocalDate(today)
  end.setMonth(end.getMonth() + 1, 0)
  const lastDay = end.getDate() === date.getDate()
  if (lastDay) end.setMonth(end.getMonth() + 2, 0)
  const monthEnd = shiftDateString(today, lastDay ? end.getDate() : end.getDate() - date.getDate())
  return { week: shiftDateString(today, 7), friday, nextFriday: shiftDateString(friday, 7),
    monthEnd, monthEndLabel: lastDay ? '下月底' : '本月底' }
}

export type ExpectedDateLevel = 'overdue' | 'today' | 'soon' | 'upcoming' | 'none'

export function describeExpectedDate(expectedPayDate: string | null, today: string): {label: string; level: ExpectedDateLevel} {
  if (!expectedPayDate) return { level: 'none', label: '未设预计日' }
  // Both operands are calendar dates. UTC midnight makes DST offset changes irrelevant.
  const days = (Date.parse(expectedPayDate + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000
  if (days < 0) return { level: 'overdue', label: '已逾期 ' + -days + ' 天' }
  if (days === 0) return { level: 'today', label: '今天预计到账' }
  if (days <= 7) return { level: 'soon', label: days + ' 天后预计' }
  return { level: 'upcoming', label: Number(expectedPayDate.slice(5,7)) + '月' + Number(expectedPayDate.slice(8)) + '日预计' }
}

export function computeReceivablesSummary(orders: readonly OrderRecord[], today: string, typeId?: string | null) {
  const summary = {
    totalPendingCents: 0, pendingCount: 0, totalPaidAllTimeCents: 0, totalIncomeAllTimeCents: 0,
    overdueCents: 0, overdueCount: 0, dueTodayCents: 0, dueTodayCount: 0,
    dueSoonCents: 0, dueSoonCount: 0, unscheduledCents: 0, unscheduledCount: 0,
    pendingOrders: [] as OrderRecord[],
  }
  const horizon = shiftDateString(today, 7)
  for (const order of orders) {
    if (order.deletedAt || (typeId && order.typeId !== typeId)) continue
    summary.totalIncomeAllTimeCents = addCents(summary.totalIncomeAllTimeCents, order.amountCents)
    if (order.status === 'paid') {
      summary.totalPaidAllTimeCents += order.amountCents
      continue
    }
    summary.pendingCount++
    summary.totalPendingCents += order.amountCents
    summary.pendingOrders.push(order)
    const due = order.expectedPayDate
    const bucket = !due ? 'unscheduled' : due < today ? 'overdue' : due === today ? 'dueToday' : due <= horizon ? 'dueSoon' : null
    if (bucket) {
      summary[`${bucket}Count`]++
      summary[`${bucket}Cents`] += order.amountCents
    }
  }
  summary.pendingOrders.sort((a, b) => Number(!a.expectedPayDate) - Number(!b.expectedPayDate)
    || (a.expectedPayDate ?? '').localeCompare(b.expectedPayDate ?? '')
    || a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  return summary
}
