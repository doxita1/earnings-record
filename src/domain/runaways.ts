import { getRecentDaysRange, isDateInRange } from './dateUtils'
import { addCents } from './moneyUtils'
import type { RunawayRecord } from './types'

export function computeRunawaysSummary(runaways: readonly RunawayRecord[], recentDays: number, anchorDate?: string) {
  const range = getRecentDaysRange(recentDays, anchorDate)
  const records = runaways.filter(record => record.deletedAt === null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
  let totalLossCents = 0, recentLossCents = 0, recentCount = 0, maxLossCents = 0
  for (const record of records) {
    totalLossCents = addCents(totalLossCents, record.amountCents)
    maxLossCents = Math.max(maxLossCents, record.amountCents)
    if (isDateInRange(record.date, range)) {
      recentLossCents += record.amountCents
      recentCount++
    }
  }
  return { records, count: records.length, totalLossCents, recentLossCents, recentCount, maxLossCents, latestDate: records[0]?.date ?? null }
}
