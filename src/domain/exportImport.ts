import { valid, iso } from '../../server/validation.mjs'
import { getRecentDaysRange, isDateInRange, type RecentDaysRange } from './dateUtils'
import { formatCents, addCents } from './moneyUtils'
import type { LedgerSnapshot } from './types'

export function exportCsv(snapshot: LedgerSnapshot, range?: RecentDaysRange) {
  const names = new Map(snapshot.orderTypes.map(type => [type.id, type.name]))
  const rows = [['日期','接单类型','标题','客户','金额(元)','收款状态','备注','更新时间'], ...snapshot.orders.filter(order => !order.deletedAt && (!range || isDateInRange(order.date,range))).sort((left,right)=>right.date.localeCompare(left.date)).map(order => [order.date,names.get(order.typeId) ?? '历史类型',order.title,order.client,formatCents(order.amountCents).replaceAll(',',''),order.status === 'paid' ? '已收款' : '待结算',order.note,order.updatedAt])]
  return '\uFEFF' + rows.map(row => row.map(value => '"' + (/^[=+@\-\t\r]/.test(value) ? "'" : '') + value.replaceAll('"','""') + '"').join(',')).join('\r\n')
}

export function exportBackup({orderTypes, orders, settings}: LedgerSnapshot) {
  return JSON.stringify({schemaVersion:1, exportedAt:new Date().toISOString(), orderTypes, orders, settings},null,2)
}

export function parseBackup(text: string): LedgerSnapshot {
  let data
  try { data = JSON.parse(text) } catch { throw new Error('文件不是有效的 JSON') }
  if (data?.schemaVersion !== 1 || !iso(data.exportedAt) || !Array.isArray(data.orders) || !Array.isArray(data.orderTypes)) throw new Error('备份版本或账本结构不正确')
  for (const store of ['orderTypes','orders'] as const) {
    const ids = new Set<string>()
    for (const [index,item] of data[store].entries()) {
      if (!valid(store,item) || ids.has(item.id)) throw new Error((store === 'orders' ? '记录' : '类型') + '第 ' + (index+1) + ' 项字段无效或 ID 重复')
      ids.add(item.id)
    }
  }
  if (!valid('settings',data.settings)) throw new Error('备份偏好设置无效')
  getRecentDaysRange(data.settings.recentDays)
  const snapshot: LedgerSnapshot = {orders:data.orders,orderTypes:data.orderTypes,settings:data.settings}
  const types = new Set(snapshot.orderTypes.map(type=>type.id))
  if (snapshot.orders.some(order=>!types.has(order.typeId))) throw new Error('记录引用了不存在的类型')
  snapshot.orders.reduce((total,order)=>order.deletedAt ? total : addCents(total,order.amountCents),0)
  return snapshot
}
