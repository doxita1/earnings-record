import { valid, iso, withGoal, withExpectedPayDate } from '../../server/validation.mjs'
import { getRecentDaysRange, isDateInRange, type RecentDaysRange } from './dateUtils'
import { formatCents, addCents } from './moneyUtils'
import type { LedgerSnapshot, OrderType, RunawayRecord } from './types'

function csvWithBom(rows: string[][]): string {
  return '\uFEFF' + rows.map(row => row.map(value => {
    const prefix = /^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? "'" : ''
    return '"' + prefix + value.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
}

export function exportCsv(snapshot: LedgerSnapshot, range?: RecentDaysRange, typeId?: string) {
  const names = new Map(snapshot.orderTypes.map(type => [type.id, type.name]))
  const orders = snapshot.orders.filter(order => !order.deletedAt &&
    (!typeId || order.typeId === typeId) && (!range || isDateInRange(order.date, range)))
  orders.sort((left, right) => right.date.localeCompare(left.date))
  const rows = [
    ['日期','接单类型','标题','客户','金额(元)','收款状态','备注','更新时间','预计收款日期'],
    ...orders.map(order => [order.date, names.get(order.typeId) ?? '历史类型', order.title, order.client,
      formatCents(order.amountCents).replaceAll(',', ''), order.status === 'paid' ? '已收款' : '待结算', order.note, order.updatedAt, order.expectedPayDate ?? '']),
  ]
  return csvWithBom(rows)
}

export function exportRunawaysToCsv(runaways: readonly RunawayRecord[], orderTypes: readonly OrderType[]): string {
  const names = new Map(orderTypes.map(type => [type.id, type.name]))
  const records = runaways.filter(record => !record.deletedAt).sort((left, right) => right.date.localeCompare(left.date))
  return csvWithBom([
    ['被跑单日期', '跑单金额(元)', '跑单客户', '接单类型', '备注', '更新时间'],
    ...records.map(record => [record.date, formatCents(record.amountCents).replaceAll(',', ''), record.client,
      record.typeId === null ? '不指定' : names.get(record.typeId) ?? '历史类型', record.note, record.updatedAt]),
  ])
}

export function exportBackup({orderTypes, orders, templates, runaways, settings}: LedgerSnapshot) {
  return JSON.stringify({schemaVersion:2, exportedAt:new Date().toISOString(), orderTypes, orders:orders.map(order => withExpectedPayDate(order)), templates, runaways, settings},null,2)
}

export function parseBackup(text: string, currentSettings?: LedgerSnapshot['settings']): LedgerSnapshot {
  return readBackup(text, currentSettings).snapshot
}

export function readBackup(text: string, currentSettings?: LedgerSnapshot['settings'], currentOrders: LedgerSnapshot['orders'] = []) {
  let data
  try { data = JSON.parse(text) } catch { throw new Error('文件不是有效的 JSON') }
  if (![1,2].includes(data?.schemaVersion) || !iso(data.exportedAt) || !Array.isArray(data.orders) || !Array.isArray(data.orderTypes)) throw new Error('备份版本或账本结构不正确')
  if (data.schemaVersion === 1 && data.templates === undefined) data.templates = []
  if (!Array.isArray(data.templates)) throw new Error('备份模板格式不正确')
  if (data.runaways === undefined) data.runaways = []
  if (!Array.isArray(data.runaways)) throw new Error('备份跑单记录格式不正确')
  const names = { orders: '记录', orderTypes: '类型', templates: '模板', runaways: '跑单记录' }
  for (const store of ['orderTypes','orders','templates','runaways'] as const) {
    const ids = new Set<string>()
    for (const [index,item] of data[store].entries()) {
      if (!valid(store,item) || ids.has(item.id)) throw new Error(names[store] + '第 ' + (index+1) + ' 项字段无效或 ID 重复')
      ids.add(item.id)
    }
  }
  if (!valid('settings',data.settings)) throw new Error('备份偏好设置无效')
  getRecentDaysRange(data.settings.recentDays)
  const byId = new Map(currentOrders.map(order => [order.id, order]))
  const orders = (data.orders as LedgerSnapshot['orders']).map(order => withExpectedPayDate(order, byId.get(order.id)))
  const snapshot: LedgerSnapshot = {orders,orderTypes:data.orderTypes,templates:data.templates,runaways:data.runaways,settings:withGoal(data.settings, currentSettings)}
  const types = new Set(snapshot.orderTypes.map(type=>type.id))
  if (snapshot.orders.some(order=>!types.has(order.typeId))) throw new Error('记录引用了不存在的类型')
  if (snapshot.templates.some(template=>!types.has(template.typeId))) throw new Error('模板引用了不存在的类型')
  if (snapshot.runaways.some(record => record.typeId !== null && !types.has(record.typeId))) throw new Error('跑单记录引用了不存在的类型')
  snapshot.orders.reduce((total,order)=>order.deletedAt ? total : addCents(total,order.amountCents),0)
  snapshot.runaways.reduce((total,record)=>record.deletedAt ? total : addCents(total,record.amountCents),0)
  return { snapshot, hasGoal: data.settings.goalCents !== undefined || data.settings.goalScope !== undefined }
}
