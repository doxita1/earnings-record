import { it,expect } from 'vitest'
import { exportCsv, exportBackup, exportRunawaysToCsv, parseBackup } from '../domain/exportImport'
import { mergeLedgerSnapshots } from '../domain/syncMerge'
import type { LedgerSnapshot } from '../domain/types'
const stamps={createdAt:'2024-02-01T00:00:00.000Z',updatedAt:'2024-02-02T00:00:00.000Z',deletedAt:null}
const ledger:LedgerSnapshot={
  orderTypes:[{...stamps,id:'type-ppt',name:'演示',icon:'x',color:'#abcdef',sortOrder:0}],
  orders:[{...stamps,id:'record',typeId:'type-ppt',title:'逗,引"号\n换行',note:'',client:'',amountCents:301,date:'2024-02-29',expectedPayDate:'2024-03-07',status:'pending'}],
  templates:[{...stamps,id:'tpl',name:'精修',typeId:'type-ppt',title:'提案',note:'',client:'设计社',amountCents:50000,status:'paid',sortOrder:0}],
  runaways:[{...stamps,id:'loss',typeId:null,client:'跑单客户',note:'失联',amountCents:129,date:'2024-02-02'}],
  settings:{...stamps,id:'preferences',theme:'minimal',recentDays:30,goalScope:'month',goalCents:600000},
}
it('完整备份往返保留实体与偏好',()=>expect(parseBackup(exportBackup(ledger))).toEqual(ledger))
it.each([1, 2])('兼容未包含跑单的 schemaVersion %i 备份，合并保留已有损失', schemaVersion => {
  const old = JSON.parse(exportBackup(ledger))
  old.schemaVersion = schemaVersion
  delete old.runaways
  const snapshot = parseBackup(JSON.stringify(old))
  expect(snapshot.runaways).toEqual([])
  expect(mergeLedgerSnapshots(ledger, snapshot).runaways).toEqual(ledger.runaways)
})

it('跑单 CSV 按日期降序输出整数分、历史类型、BOM，并转义公式与引号', () => {
  const base = ledger.runaways[0]
  const types = [{ ...ledger.orderTypes[0], name:'=旧类型', deletedAt:stamps.updatedAt }]
  const csv = exportRunawaysToCsv([
    base,
    { ...base, id:'deleted', note:'已删除的损失', deletedAt:stamps.updatedAt },
    { ...base, id:'new', date:'2024-02-29', client:' @SUM(1)', note:'=引"号', typeId:types[0].id, amountCents:100001 },
  ], types)
  expect(csv.split('\r\n')).toEqual([
    '\uFEFF"被跑单日期","跑单金额(元)","跑单客户","接单类型","备注","更新时间"',
    `"2024-02-29","1000.01","' @SUM(1)","'=旧类型","'=引""号","${stamps.updatedAt}"`,
    `"2024-02-02","1.29","跑单客户","不指定","失联","${stamps.updatedAt}"`,
  ])
  expect(exportCsv(ledger)).not.toContain('跑单客户')
})

it.each([{ amountCents:0 }, { amountCents:0.5 }, { typeId:'missing' }, { typeId:'' }, { date:'2024-02-31' }, { note:2 }])(
  '拒绝无效跑单记录 %o', patch => {
    const json = JSON.parse(exportBackup(ledger))
    Object.assign(json.runaways[0], patch)
    expect(() => parseBackup(JSON.stringify(json))).toThrow(/跑单/)
  })
it('备份恢复保留跑单墓碑并拒绝重复 ID 或损坏的集合', () => {
  const deleted = { ...ledger.runaways[0], deletedAt:stamps.updatedAt }
  expect(parseBackup(exportBackup({ ...ledger, runaways:[deleted] })).runaways).toEqual([deleted])
  const json = JSON.parse(exportBackup(ledger))
  for (const runaways of [null, {}, [deleted, deleted]]) {
    expect(() => parseBackup(JSON.stringify({ ...json, runaways }))).toThrow(/跑单/)
  }
})
it('CSV 含预计收款日，旧版 JSON 行补全 null', () => {
  const csv = exportCsv(ledger)
  expect(csv.split('\r\n')[0]).toContain('"预计收款日期"')
  expect(csv).toContain('"2024-03-07"')
  const old = JSON.parse(exportBackup(ledger))
  delete old.orders[0].expectedPayDate
  expect(parseBackup(JSON.stringify(old)).orders).toEqual([{...ledger.orders[0], expectedPayDate:null}])
})
it.each(['2023-02-29', '2024-2-29', '0000-12-12', '', 42])('拒绝无效备份预计日 %j', value => {
  const backup = JSON.parse(exportBackup(ledger))
  backup.orders[0].expectedPayDate = value
  expect(() => parseBackup(JSON.stringify(backup))).toThrow()
})
it('v0.3.0 的 schemaVersion 1 备份可补全模板与目标', () => {
  const old = JSON.parse(exportBackup(ledger))
  old.schemaVersion = 1
  delete old.templates
  delete old.settings.goalCents
  delete old.settings.goalScope
  expect(parseBackup(JSON.stringify(old))).toEqual({...ledger, templates: [], settings: {...ledger.settings, goalCents: 0, goalScope: 'recent'}})
})
it.each([{name:' '},{amountCents:0},{typeId:'missing'},{status:'none'},{sortOrder:-1}])('验证模板及其类型引用 %o', patch => {
  const data = JSON.parse(exportBackup(ledger))
  Object.assign(data.templates[0], patch)
  expect(()=>parseBackup(JSON.stringify(data))).toThrow()
})
it.each([{goalCents:-1},{goalCents:3.8},{goalScope:'year'}])('拒绝无效的目标 %o', patch => {
  const data = JSON.parse(exportBackup(ledger))
  Object.assign(data.settings, patch)
  expect(()=>parseBackup(JSON.stringify(data))).toThrow()
})
it.each(['=','+','-','@','\t','\r'])('CSV 防注入 %j',prefix=>{const csv=exportCsv({...ledger,orders:[{...ledger.orders[0],client:prefix+'abc'}]});expect(csv).toContain("\"'"+prefix+'abc"')})
it('CSV BOM、引号、逗号、换行和周期范围',()=>{const csv=exportCsv(ledger);expect(csv.charCodeAt(0)).toBe(0xfeff);expect(csv).toContain('"逗,引""号\n换行"');expect(exportCsv(ledger,{days:1,startDate:'2024-03-01',endDate:'2024-03-01'})).not.toContain('3.01')})
it.each([{amountCents:0.5},{amountCents:-2},{date:'2024-02-30'},{status:'other'},{id:'white space'},{typeId:'missing'},{updatedAt:'yesterday'}])('拒绝非法记录 %o',patch=>{const data=JSON.parse(exportBackup(ledger));Object.assign(data.orders[0],patch);expect(()=>parseBackup(JSON.stringify(data))).toThrow(/[一-龥]/)})
it('拒绝损坏 JSON、格式版本及重复 ID',()=>{for(const text of ['{','null','{}',exportBackup({...ledger,orders:[...ledger.orders,...ledger.orders]})])expect(()=>parseBackup(text)).toThrow()})

it('CSV 按类型 ID 和日期交集筛选，保留历史类型并跳过已删除订单', () => {
  const type = ledger.orderTypes[0]
  const otherType = { ...type, id: 'other' }
  const record = ledger.orders[0]
  const snapshot = {
    ...ledger,
    orderTypes: [{ ...type, deletedAt: stamps.updatedAt }, otherType],
    orders: [
      { ...record, title: '当日明细' },
      { ...record, id: 'older', date: '2024-02-28', title: '早期明细' },
      { ...record, id: 'other', typeId: otherType.id, title: '同名新类型' },
      { ...record, id: 'deleted', deletedAt: stamps.updatedAt, title: '已删除订单' },
    ],
  }
  const range = { startDate: record.date, endDate: record.date, days: 1 }
  const filtered = exportCsv(snapshot, range, type.id)
  expect(filtered).toContain('"当日明细"')
  expect(filtered).not.toMatch(/早期明细|同名新类型|已删除订单/)
  const historical = exportCsv(snapshot, undefined, type.id)
  expect(historical).toContain('"早期明细"')
  expect(historical).not.toMatch(/同名新类型|已删除订单/)
  expect(exportCsv(snapshot, range)).toContain('"同名新类型"')
  expect(exportCsv(snapshot, range, 'unused')).toEqual(exportCsv({ ...snapshot, orders: [] }))
})
