import { addCents } from './moneyUtils'
import type { computeRecentWindowStats } from './stats'
import type { AppSettings, OrderRecord } from './types'

export type GoalSettings = Pick<AppSettings, 'goalCents' | 'goalScope'>
type WindowTotals = Pick<ReturnType<typeof computeRecentWindowStats>, 'range' | 'allTypesTotalCents'>

export function computeGoalProgress(settings: GoalSettings, stats: WindowTotals, orders: readonly OrderRecord[]) {
  const { goalCents, goalScope } = settings
  if (goalCents === 0) return null

  let incomeCents = stats.allTypesTotalCents
  if (goalScope === 'month') {
    const month = stats.range.endDate.slice(0, 7)
    incomeCents = 0
    for (const order of orders) {
      if (order.deletedAt === null && order.date.startsWith(month + '-')) {
        incomeCents = addCents(incomeCents, order.amountCents)
      }
    }
  }

  const reached = incomeCents >= goalCents
  const roundedPercent = Math.round((incomeCents / goalCents) * 1000) / 10
  return {
    incomeCents, reached, remainingCents: Math.max(0, goalCents - incomeCents),
    // One cent below target must still read as in progress at display precision.
    percent: reached ? roundedPercent : Math.min(99.9, roundedPercent),
  }
}
