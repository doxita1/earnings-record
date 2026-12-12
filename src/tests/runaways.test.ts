import { IDBFactory } from 'fake-indexeddb'
import { afterEach, expect, it, vi } from 'vitest'
import { computeGoalProgress } from '../domain/goal'
import { parseYuanToCents } from '../domain/moneyUtils'
import { computeReceivablesSummary } from '../domain/receivables'
import { computeRunawaysSummary } from '../domain/runaways'
import { computeRecentWindowStats } from '../domain/stats'
import type { LedgerSnapshot, RunawayRecord } from '../domain/types'
import { saveOrder, saveRunaway, saveSettings } from '../storage/db'

const today = '2024-03-01'
function record(id: string, date: string, amountCents: number): RunawayRecord {
  const time = date + 'T12:00:00.000Z'
  return { id, date, amountCents, createdAt:time, updatedAt:time, deletedAt:null, typeId:null, client:'', note:'' }
}
afterEach(() => vi.unstubAllGlobals())

it('按日期倒序返回有效记录，跨闰日准确统计含首尾的最近窗口', () => {
  const losses = [
    record('old','2024-02-27',321), record('start','2024-02-28',100), record('future','2024-03-02',500),
    record('end',today,300), record('leap','2024-02-29',210),
    { ...record('deleted','2024-03-09',99000), deletedAt:'2024-03-10T00:00:00.000Z' },
  ]
  const summary = computeRunawaysSummary(losses,3,today)
  expect(summary).toMatchObject({ count:5, totalLossCents:1431, recentCount:3, recentLossCents:610, maxLossCents:500, latestDate:'2024-03-02' })
  expect(summary.records.map(item => item.id)).toEqual(['future','end','leap','start','old'])
  expect(losses[0].id).toBe('old')
  expect(computeRunawaysSummary([losses[5]],1,today)).toEqual({
    count:0, totalLossCents:0, recentCount:0, recentLossCents:0, maxLossCents:0, latestDate:null, records:[],
  })
})

it('以整数分精确累计小额损失并拒绝溢出', () => {
  const losses = [record('a',today,parseYuanToCents('0.10')), record('b',today,parseYuanToCents('0.20'))]
  expect(computeRunawaysSummary(losses,1,today).recentLossCents).toBe(30)
  expect(() => computeRunawaysSummary([...losses,record('large',today,Number.MAX_SAFE_INTEGER)],1,today)).toThrow()
})

it('直接录入跑单后，收入、待收、两种目标与趋势均保持原值', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('localStorage', undefined)
  const input = { typeId:'type-ppt', date:today, amountCents:123, title:'', note:'', client:'' }
  await saveOrder({...input, status:'paid'})
  await saveOrder({...input, status:'pending'})
  const before = await saveSettings({goalCents:1000})
  const after = await saveRunaway({...input, amountCents:98765, typeId:null})
  const finances = (ledger: LedgerSnapshot) => {
    const stats = computeRecentWindowStats(ledger.orders,ledger.orderTypes,3,null,today)
    return {
      totals:[stats.allTypesTotalCents,stats.paidCents,stats.pendingCents], receivables:computeReceivablesSummary(ledger.orders,today),
      recentGoal:computeGoalProgress(ledger.settings,stats,ledger.orders),
      monthGoal:computeGoalProgress({...ledger.settings, goalScope:'month'},stats,ledger.orders),
      trend:stats.dailySeries,
    }
  }
  expect(computeRunawaysSummary(after.runaways,3,today).totalLossCents).toBe(98765)
  expect(finances(after)).toEqual(finances(before))
  expect(finances(after).totals).toEqual([246,123,123])
})
