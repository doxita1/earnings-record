/** Convert the original decimal text directly to minor units, before any float conversion. */
export function parseYuanToCents(value: string): number {
  const input = value.trim()
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(input)) {
    throw new RangeError('请输入有效金额，最多保留两位小数')
  }
  const [yuan, fraction = ''] = input.split('.')
  const cents = Number(yuan + fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) throw new RangeError('金额超出可记录范围')
  return cents
}

export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError('金额必须是安全整数分')
  const digits = String(Math.abs(cents)).padStart(3, '0')
  const yuan = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (cents < 0 ? '-' : '') + yuan + '.' + digits.slice(-2)
}

export function formatCentsShort(cents: number): string {
  return formatCents(cents).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')
}

export function addCents(a: number, b: number): number {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) throw new RangeError('金额必须是安全整数分')
  const sum = a + b
  if (!Number.isSafeInteger(sum)) throw new RangeError('合计金额超出可记录范围')
  return sum
}
