import { describe, expect, it } from 'vitest'
import { mergeEntityLists, mergeLedgerSnapshots } from '../domain/syncMerge'
import type { LedgerSnapshot, OrderRecord } from '../domain/types'

const epoch = '1970-01-01T00:00:00.000Z'
const later = '2026-01-01T00:00:00.000Z'
const base = { id: 'local', createdAt: epoch, updatedAt: epoch, deletedAt: null }
const order: OrderRecord = { ...base, typeId: 'type-ppt', title: '', note: '', client: '', status: 'paid', date: '2026-01-01', amountCents: 100, expectedPayDate: null }
describe('账本合并', () => {
  it('较新编辑胜出，相同时间的冲突不依赖设备顺序', () => {
    const edited = { ...order, title: '编辑', updatedAt: later }
    expect(mergeEntityLists([edited], [order])).toEqual([edited])
    const other = { ...edited, title: '另一项编辑' }
    expect(mergeEntityLists([edited], [other])).toEqual(mergeEntityLists([other], [edited]))
  })
  it('相同时间优先墓碑，旧记录不会复活；较新的显式恢复有效', () => {
    const deleted = { ...order, deletedAt: later, updatedAt: later }
    expect(mergeEntityLists([deleted], [order, { ...order, updatedAt: later }])).toEqual([deleted])
    const restored = { ...order, updatedAt: '2026-02-01T00:00:00.000Z' }
    expect(mergeEntityLists([deleted], [restored])).toEqual([restored])
  })
  it('首次登录保留本地订单，但默认类型和设置不覆盖云端定制', () => {
    const local: LedgerSnapshot = { orders: [order], templates: [], runaways: [], orderTypes: [{ ...base, id: 'type-ppt', name: '默认', sortOrder: 0, icon: 'star', color: '#39C5BB' }], settings: { ...base, id: 'preferences', theme: 'minimal', recentDays: 7, goalScope: 'recent', goalCents: 0 } }
    const remote = { orders: [{ ...order, id: 'cloud' }], orderTypes: [{ ...local.orderTypes[0]!, updatedAt: later, name: '定制' }], settings: [{ ...local.settings, updatedAt: later, recentDays: 30 }] }
    expect(mergeLedgerSnapshots(local, remote)).toEqual({ ...remote, orders: [...remote.orders, order], templates: [], runaways: [], settings: remote.settings[0] })
  })
})
