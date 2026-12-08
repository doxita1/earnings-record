import { describe, expect, it } from 'vitest'
import { computeRecentWindowStats } from '../domain/stats'
import type { OrderRecord, OrderStatus, OrderType } from '../domain/types'

const anchor = '2024-03-01'
const timestamps = { createdAt: '2024-02-01T00:00:00.000Z', updatedAt: '2024-03-01T01:00:00.000Z', deletedAt: null }
function type(id: string, archived = false): OrderType {
  return { ...timestamps, id, name: id, icon: 'code', color: '#39C5BB', sortOrder: 0, deletedAt: archived ? timestamps.updatedAt : null }
}
function order(id: string, typeId: string, amountCents: number, date: string, status: OrderStatus = 'paid'): OrderRecord {
  return { ...timestamps, id, typeId, amountCents, date, status, expectedPayDate: null, title: '', note: '', client: '' }
}
const types = [type('A'), type('B'), type('C'), type('old', true)]
const orders = [
  order('a1', 'A', 15000, anchor), order('a2', 'A', 10000, '2024-02-24', 'pending'),
  order('b1', 'B', 20000, anchor), order('old1', 'old', 5000, '2024-02-29'),
  order('a3', 'A', 13000, '2024-02-23'), order('a4', 'A', 8000, '2024-03-02'),
  { ...order('removed', 'A', 90000, anchor, 'pending'), deletedAt: timestamps.updatedAt },
]

describe('自定义时间窗的双维度统计', () => {
  it('将类型、全类型、收款状态与百分比放在同一范围计算', () => {
    const result = computeRecentWindowStats(orders, types, 7, 'A', anchor)
    expect(result).toMatchObject({
      range: { startDate: '2024-02-24', endDate: anchor, days: 7 }, allTypesTotalCents: 50000,
      paidCents: 40000, pendingCents: 10000, allTypesOrderCount: 4, allTypesDailyAverageCents: 7143,
      selectedTypePaidCents: 15000, selectedTypePendingCents: 10000,
      selectedTypeTotalCents: 25000, selectedTypeOrderCount: 2, selectedTypeAverageCents: 12500, selectedTypeSharePercent: 50,
    })
    expect(result.typeStats).toContainEqual({ typeId: 'B', totalCents: 20000, paidCents:20000, pendingCents:0, averageCents: 20000, orderCount: 1, sharePercent: 40 })
    expect(result.typeStats).toContainEqual({ typeId: 'C', totalCents: 0, paidCents:0, pendingCents:0, averageCents: 0, orderCount: 0, sharePercent: 0 })
    expect(result.typeStats.find(item => item.typeId === 'old')?.sharePercent).toBe(10)
  })

  it('每天按升序对比并补齐零收入日', () => {
    const result = computeRecentWindowStats(orders, types, 7, 'A', anchor)
    expect(result.dailySeries).toHaveLength(7)
    expect(result.dailySeries[0]).toEqual({ date: '2024-02-24', allTypesTotalCents: 10000, selectedTypeTotalCents: 10000 })
    expect(result.dailySeries[1]).toEqual({ date: '2024-02-25', allTypesTotalCents: 0, selectedTypeTotalCents: 0 })
    expect(result.dailySeries[5]).toEqual({ date: '2024-02-29', allTypesTotalCents: 5000, selectedTypeTotalCents: 0 })
    expect(result.dailySeries[6]).toEqual({ date: anchor, allTypesTotalCents: 35000, selectedTypeTotalCents: 15000 })
  })

  it('一天和 45 天窗口都排除墓碑与未来订单', () => {
    const one = computeRecentWindowStats(orders, types, 1, 'A', anchor)
    const extended = computeRecentWindowStats(orders, types, 45, 'A', anchor)
    expect([one.allTypesTotalCents, one.selectedTypeTotalCents]).toEqual([35000, 15000])
    expect([extended.allTypesTotalCents, extended.selectedTypeTotalCents]).toEqual([63000, 38000])
    expect(extended.dailySeries).toHaveLength(45)
    expect(extended.selectedTypeAverageCents).toBe(12667)
  })

  it('空账本和空类型的均价及占比为零', () => {
    const empty = computeRecentWindowStats([], types, 30, 'A', anchor)
    expect([empty.selectedTypeAverageCents, empty.selectedTypeSharePercent, empty.allTypesOrderCount]).toEqual([0, 0, 0])
    const unknown = computeRecentWindowStats(orders, types, 7, 'unknown', anchor)
    expect(unknown.selectedTypeSharePercent).toBe(0)
    expect(unknown.allTypesTotalCents).toBe(50000)
  })

  it('总览可高效处理超长窗口，所选维度为全部类型', () => {
    const result = computeRecentWindowStats(orders, types, 365000, null, anchor)
    expect(result.selectedTypeTotalCents).toBe(result.allTypesTotalCents)
    expect(result.selectedTypeSharePercent).toBe(100)
    expect(result.activeDays.map(day => day.date)).toEqual(['2024-02-23', '2024-02-24', '2024-02-29', anchor])
    expect(result.getDailyPoint('1900-01-01').allTypesTotalCents).toBe(0)
  })
})
