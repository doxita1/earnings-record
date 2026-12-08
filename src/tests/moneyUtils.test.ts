import { describe, expect, it } from 'vitest'
import { addCents, formatCents, formatCentsShort, parseYuanToCents } from '../domain/moneyUtils'

describe('人民币整数分', () => {
  it.each([
    ['19.99', 1999], ['0.1', 10], ['.02', 2], ['0010.5', 1050], [' 42. ', 4200], ['0', 0],
    ['875432198765.09', 87543219876509], ['90071992547409.91', Number.MAX_SAFE_INTEGER],
  ])('将 %s 元精确转换为 %i 分', (value, expected) => {
    expect(parseYuanToCents(value)).toBe(expected)
  })

  it('按整数分相加，0.1 元与 0.2 元精确合计为 0.30 元', () => {
    expect(formatCents(parseYuanToCents('0.1') + parseYuanToCents('0.2'))).toBe('0.30')
  })

  it.each(['', ' ', '.', 'NaN', 'Infinity', '0.1+0.2', '-1', '19.999', '1e2', '1,000', '1 0', '90071992547409.92'])(
    '拒绝无效或超范围金额 "%s"', input => { expect(() => parseYuanToCents(input)).toThrow() },
  )

  it('保留完整金额精度，短格式只省略末尾的零', () => {
    expect(formatCents(0)).toBe('0.00')
    expect(formatCents(Number.MAX_SAFE_INTEGER)).toBe('90,071,992,547,409.91')
    expect(formatCents(-5)).toBe('-0.05')
    expect(formatCentsShort(123000)).toBe('1,230')
    expect(formatCentsShort(10)).toBe('0.1')
    expect(formatCentsShort(1)).toBe('0.01')
  })

  it('拒绝非整数分及不能精确保存的总额', () => {
    expect(() => formatCents(0.5)).toThrow()
    expect(() => addCents(Number.MAX_SAFE_INTEGER, 1)).toThrow()
  })
})
