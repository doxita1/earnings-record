import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatDateLabel, getRecentDaysRange, getTodayDateString, isDateInRange, shiftDateString } from '../domain/dateUtils'

afterEach(() => vi.useRealTimers())

describe('本地自然日', () => {
  it('在本地凌晨以本地日历定义今天', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2025, 0, 1, 0, 3))
    expect(getTodayDateString()).toBe('2025-01-01')
    expect(getRecentDaysRange(2)).toEqual({ days: 2, startDate: '2024-12-31', endDate: '2025-01-01' })
  })

  it.each([
    [1, '2024-03-01'], [7, '2024-02-24'], [30, '2024-02-01'], [45, '2024-01-17'], [365, '2023-03-03'],
  ])('最近 %i 天包括首尾两天', (days, startDate) => {
    expect(getRecentDaysRange(days, '2024-03-01')).toEqual({ days, startDate, endDate: '2024-03-01' })
  })

  it('跨年、闰年与非闰世纪均按日历移动', () => {
    expect(shiftDateString('2024-01-01', -1)).toBe('2023-12-31')
    expect(shiftDateString('2024-03-01', -1)).toBe('2024-02-29')
    expect(shiftDateString('2100-03-01', -1)).toBe('2100-02-28')
    expect(shiftDateString('2000-02-28', 2)).toBe('2000-03-01')
    expect(shiftDateString('0099-12-31', 1)).toBe('0100-01-01')
  })

  it.each(['2025-02-29', '2024-02-30', '2024-2-01', '2024-13-01', 'not-a-date'])('拒绝无效日期 %s', date => {
    expect(() => shiftDateString(date, 0)).toThrow()
  })

  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])('拒绝无效或不可表示的天数 %s', days => {
    expect(() => getRecentDaysRange(days, '2024-03-01')).toThrow()
  })

  it('日期筛选包含首日和末日，排除过去与未来的区间外日期', () => {
    const range = getRecentDaysRange(7, '2024-01-02')
    expect(isDateInRange('2023-12-26', range)).toBe(false)
    expect(isDateInRange('2023-12-27', range)).toBe(true)
    expect(isDateInRange('2024-01-02', range.startDate, range.endDate)).toBe(true)
    expect(isDateInRange('2024-01-03', range)).toBe(false)
  })

  it('按浏览日显示今天、昨天和中文星期', () => {
    expect(formatDateLabel('2024-01-01', '2024-01-01')).toBe('今天')
    expect(formatDateLabel('2023-12-31', '2024-01-01')).toBe('昨天')
    expect(formatDateLabel('2023-12-30', '2024-01-01')).toBe('12月30日 周六')
  })
})
