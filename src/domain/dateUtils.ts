export interface RecentDaysRange {
  startDate: string
  endDate: string
  days: number
}

function localDateString(date: Date): string {
  const year = date.getFullYear()
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    throw new RangeError('日期超出支持范围（0001 至 9999 年）')
  }
  return [String(year).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}

/** Local noon avoids UTC conversion and midnight offset changes at DST boundaries. */
export function parseLocalDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) throw new RangeError('日期格式应为 YYYY-MM-DD')
  const date = new Date(2000, 0, 1, 12)
  date.setFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (localDateString(date) !== value) throw new RangeError('请选择有效日期')
  return date
}

export function getTodayDateString(): string {
  return localDateString(new Date())
}

export function shiftDateString(value: string, offset: number): string {
  if (!Number.isSafeInteger(offset)) throw new RangeError('天数偏移必须是整数')
  const date = parseLocalDate(value)
  date.setDate(date.getDate() + offset)
  return localDateString(date)
}

export function getRecentDaysRange(days: number, anchorDate = getTodayDateString()): RecentDaysRange {
  if (!Number.isSafeInteger(days) || days < 1) throw new RangeError('最近天数必须是正整数')
  return { startDate: shiftDateString(anchorDate, 1 - days), endDate: anchorDate, days }
}

export function isDateInRange(date: string, range: Pick<RecentDaysRange, 'startDate' | 'endDate'>): boolean
export function isDateInRange(date: string, startDate: string, endDate: string): boolean
export function isDateInRange(date: string, range: Pick<RecentDaysRange, 'startDate' | 'endDate'> | string, end?: string): boolean {
  if (typeof range === 'string') return date >= range && end !== undefined && date <= end
  return date >= range.startDate && date <= range.endDate
}

export function* datesInRange(range: RecentDaysRange): Generator<string> {
  const date = parseLocalDate(range.startDate)
  while (true) {
    const label = localDateString(date)
    yield label
    if (label === range.endDate) return
    date.setDate(date.getDate() + 1)
  }
}

export function formatDateLabel(value: string, anchorDate = getTodayDateString()): string {
  const date = parseLocalDate(value)
  if (value === anchorDate) return '今天'
  if (value < anchorDate && value === shiftDateString(anchorDate, -1)) return '昨天'
  return value.slice(5, 7) + '月' + value.slice(8) + '日 周' + '日一二三四五六'[date.getDay()]
}
