import { datesInRange, getRecentDaysRange, isDateInRange } from './dateUtils'
import { addCents } from './moneyUtils'
import type { OrderRecord, OrderType } from './types'

interface Totals {
  totalCents: number
  orderCount: number
}

export interface TypeStats extends Totals {
  typeId: string
  averageCents: number
  sharePercent: number
}

export interface DailyPoint {
  date: string
  allTypesTotalCents: number
  selectedTypeTotalCents: number
}

function averageCents({ totalCents, orderCount }: Totals): number {
  if (orderCount === 0) return 0
  // Round half a cent up, including at the upper end of the safe integer range.
  const count = BigInt(orderCount)
  return Number((BigInt(totalCents) * 2n + count) / (count * 2n))
}

export function computeRecentWindowStats(
  orders: readonly OrderRecord[],
  orderTypes: readonly OrderType[],
  recentDays: number,
  selectedTypeId: string | null = null,
  anchorDate?: string,
) {
  const range = getRecentDaysRange(recentDays, anchorDate)
  const all = { totalCents: 0, orderCount: 0 }
  const byType = new Map<string, Totals>()
  const byDate = new Map<string, DailyPoint>()
  const counts = new Map<string,{all:number;selected:number}>()
  let paidCents = 0
  let pendingCents = 0
  for (const type of orderTypes) {
    if (type.deletedAt === null) byType.set(type.id, { totalCents: 0, orderCount: 0 })
  }

  for (const order of orders) {
    if (order.deletedAt !== null || !isDateInRange(order.date, range)) continue
    all.totalCents = addCents(all.totalCents, order.amountCents)
    all.orderCount++
    if (order.status === 'paid') paidCents += order.amountCents
    else pendingCents += order.amountCents

    // A retired type still owns its historical income.
    const type = byType.get(order.typeId) ?? { totalCents: 0, orderCount: 0 }
    type.totalCents += order.amountCents
    type.orderCount++
    byType.set(order.typeId, type)

    const count=counts.get(order.date) ?? {all:0,selected:0}
    count.all++; if(selectedTypeId===null || selectedTypeId===order.typeId) count.selected++
    counts.set(order.date,count)
    const day = byDate.get(order.date) ?? { date: order.date, allTypesTotalCents: 0, selectedTypeTotalCents: 0 }
    day.allTypesTotalCents += order.amountCents
    if (selectedTypeId === null || order.typeId === selectedTypeId) day.selectedTypeTotalCents += order.amountCents
    byDate.set(order.date, day)
  }

  const share = (totalCents: number) => all.totalCents ? (totalCents / all.totalCents) * 100 : 0
  const typeStats: TypeStats[] = Array.from(byType, ([typeId, totals]) => ({
    typeId, ...totals, averageCents: averageCents(totals), sharePercent: share(totals.totalCents),
  }))
  const selected = selectedTypeId === null ? all : byType.get(selectedTypeId) ?? { totalCents: 0, orderCount: 0 }
  const getDailyPoint = (date: string): DailyPoint => byDate.get(date) ?? {
    date, allTypesTotalCents: 0, selectedTypeTotalCents: 0,
  }
  let dailySeries: DailyPoint[] | undefined
  return {
    range, allTypesTotalCents: all.totalCents, allTypesOrderCount: all.orderCount,
    allTypesDailyAverageCents: averageCents({ totalCents: all.totalCents, orderCount: range.days }), paidCents, pendingCents,
    typeStats, selectedTypeTotalCents: selected.totalCents, selectedTypeOrderCount: selected.orderCount,
    selectedTypeAverageCents: averageCents(selected), selectedTypeSharePercent: share(selected.totalCents),
    activeDays: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    counts, getDailyPoint,
    get dailySeries(): DailyPoint[] {
      return dailySeries ??= Array.from(datesInRange(range), getDailyPoint)
    },
  }
}
