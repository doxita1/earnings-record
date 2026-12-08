import { describe, expect, it } from 'vitest'
import { computeGoalProgress, type GoalSettings } from '../domain/goal'
import { computeRecentWindowStats } from '../domain/stats'
import type { OrderRecord } from '../domain/types'

const anchor = '2024-02-20'
const time = '2024-02-01T00:00:00.000Z'
function order(date: string, cents: number, patch: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: date, createdAt: time, updatedAt: time, deletedAt: null, typeId: 'design',
    amountCents: cents, date, expectedPayDate: null, title: '', client: '', note: '', status: 'paid', ...patch,
  }
}

function progress(orders: OrderRecord[], goalCents = 500000, goalScope: GoalSettings['goalScope'] = 'recent') {
  const stats = computeRecentWindowStats(orders, [], 7, null, anchor)
  return computeGoalProgress({ goalCents, goalScope }, stats, orders)
}

describe('阶段收入目标', () => {
  it('区分未设目标和已设目标的零进度', () => {
    expect(progress([order(anchor, 100)], 0)).toBeNull()
    expect(progress([])).toEqual({ incomeCents: 0, reached: false, remainingCents: 500000, percent: 0 })
  })

  it('当前周期与首页所有有效接单的口径相同，跨类型累加已收与待收', () => {
    const orders = [order('2024-02-13', 20000), order('2024-02-14', 300000), order(anchor, 112000, { status: 'pending', typeId: 'ppt' }),
      order(anchor, 20000, { deletedAt: time }), order('2024-02-21', 100)]
    expect(progress(orders)).toEqual({ incomeCents: 412000, reached: false, remainingCents: 88000, percent: 82.4 })
  })

  it('自然月涵盖完整闰月，排除前后月份以及墓碑', () => {
    const orders = [order('2024-01-31', 50000), order('2024-02-01', 100000), order('2024-02-29', 400000, { status: 'pending' }),
      order('2024-03-01', 50000), order('2024-02-12', 50000, { deletedAt: time })]
    expect(progress(orders, 500000, 'month')).toEqual({ incomeCents: 500000, reached: true, remainingCents: 0, percent: 100 })
  })

  it('按分判断达标，未满时不显示 100%，超额时保留实际完成率', () => {
    expect(progress([order(anchor, 499999)])).toMatchObject({ reached: false, remainingCents: 1, percent: 99.9 })
    expect(progress([order(anchor, 500000)])).toMatchObject({ reached: true, remainingCents: 0, percent: 100 })
    expect(progress([order(anchor, 625000)])).toMatchObject({ reached: true, remainingCents: 0, percent: 125 })
  })
})
