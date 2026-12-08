import { describe, expect, it } from 'vitest'
import { computeReceivablesSummary, describeExpectedDate, getQuickExpectedDates } from '../domain/receivables'
import type { OrderRecord } from '../domain/types'

describe('结款日快捷选项', () => {
  it.each([
    ['2024-02-26', '2024-03-04', '2024-03-01', '2024-03-08', '2024-02-29', '本月底'],
    ['2024-02-29', '2024-03-07', '2024-03-01', '2024-03-08', '2024-03-31', '下月底'],
    ['2023-02-28', '2023-03-07', '2023-03-03', '2023-03-10', '2023-03-31', '下月底'],
    ['2024-05-31', '2024-06-07', '2024-06-07', '2024-06-14', '2024-06-30', '下月底'],
    ['2024-06-01', '2024-06-08', '2024-06-07', '2024-06-14', '2024-06-30', '本月底'],
    ['2024-06-02', '2024-06-09', '2024-06-07', '2024-06-14', '2024-06-30', '本月底'],
    ['2024-12-31', '2025-01-07', '2025-01-03', '2025-01-10', '2025-01-31', '下月底'],
  ])('%s 的一周结、两次周五与月底', (today, week, friday, nextFriday, monthEnd, monthEndLabel) => {
    expect(getQuickExpectedDates(today)).toEqual({week, friday, nextFriday, monthEnd, monthEndLabel})
  })
})

const today = '2024-03-01'
const stamp = '2024-01-01T12:00:00.000Z'
function order(id: string, expectedPayDate: string | null, patch: Partial<OrderRecord> = {}): OrderRecord {
  return { id, typeId:'week', expectedPayDate, date:'2020-01-01', title:id, client:'', note:'',
    createdAt:stamp, updatedAt:stamp, deletedAt:null, status:'pending', amountCents:100, ...patch }
}
const orders = [
  order('unscheduled', null), order('far', '2024-03-09'), order('week', '2024-03-08'),
  order('late', '2024-02-28'), order('today', today), order('tomorrow', '2024-03-02', {typeId:'other'}),
  order('paid', today, {status:'paid', amountCents:300}), order('deleted', null, {deletedAt:stamp}),
]
it('累计口径包含跨期未结订单，按预计日期排序，未排期置底', () => {
  expect(computeReceivablesSummary(orders, today)).toMatchObject({
    totalPendingCents:600, pendingCount:6, totalPaidAllTimeCents:300, totalIncomeAllTimeCents:900,
    overdueCents:100, overdueCount:1, dueTodayCents:100, dueTodayCount:1, dueSoonCents:200, dueSoonCount:2,
    unscheduledCents:100, unscheduledCount:1,
    pendingOrders:['late','today','tomorrow','week','far','unscheduled'].map(id => ({id})),
  })
})
it('类型筛选同时作用于已收、待收与预计到账分组', () => {
  expect(computeReceivablesSummary(orders, today, 'other')).toMatchObject({
    totalPendingCents:100, totalIncomeAllTimeCents:100, totalPaidAllTimeCents:0, dueSoonCount:1, pendingOrders:[{id:'tomorrow'}],
  })
})
it.each([
  [null, 'none', '未设预计日'], ['2024-02-28', 'overdue', '已逾期 2 天'], [today, 'today', '今天预计到账'],
  ['2024-03-04', 'soon', '3 天后预计'], ['2024-03-08', 'soon', '7 天后预计'], ['2024-12-20', 'upcoming', '12月20日预计'],
] as const)('预计日 %s 的倒计时和等级', (date, level, label) => {
  expect(describeExpectedDate(date,today)).toEqual({level,label})
})
