import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrderInput } from '../domain/types'
import { computeRecentWindowStats } from '../domain/stats'
import { copyOrderForToday } from '../domain/orderDraft'
import { getTodayDateString } from '../domain/dateUtils'
import * as db from '../storage/db'

class TestStorage implements Storage {
  private entries = new Map<string, string>()
  get length() { return this.entries.size }
  clear() { this.entries.clear() }
  getItem(key: string) { return this.entries.get(key) ?? null }
  key(index: number) { return [...this.entries.keys()][index] ?? null }
  removeItem(key: string) { this.entries.delete(key) }
  setItem(key: string, value: string) { this.entries.set(key, value) }
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', undefined)
  vi.stubGlobal('localStorage', new TestStorage())
})
afterEach(() => vi.unstubAllGlobals())

const input: OrderInput = { typeId: 'type-ppt', date: '2024-02-29', amountCents: 1999, title: '封面', client: '', note: '', status: 'paid' }

describe('本地降级存储', () => {
  it('旧服务元信息迁移仅重置账号与游标，保留账目、待收款日、模板、主题和目标', async () => {
    await db.saveOrder({ ...input, status:'pending', expectedPayDate:'2024-03-12' }, undefined, '模板')
    const ledger = await db.saveSettings({ theme:'miku-dark',goalCents:120000,goalScope:'month' })
    localStorage.setItem(db.syncKey, JSON.stringify({ serverUrl:'http://old.example.test',token:'e'.repeat(64),
      syncVersion:3,lastServerSeq:22,user:{ id:'old', username:'old',displayName:'旧账本' } }))
    expect(db.loadSyncState()).toEqual(db.emptySync)
    expect(localStorage.getItem(db.syncKey)).toBeNull()
    expect(await db.loadLedger()).toEqual(ledger)
  })
  it('服从云端已裁决的相同时间戳冲突，仍保留本机较新的编辑', async () => {
    const local = (await db.saveOrder({ ...input, title:'Z' })).orders[0]
    const remote = { ...local, title:'A' }
    const changes = { orders:[remote],orderTypes:[],settings:[] }
    expect((await db.applyRemoteChanges(changes)).orders[0]).toEqual(remote)
    const edited = await db.saveOrder({ ...input, title:'最新编辑' },local.id)
    expect(await db.applyRemoteChanges(changes)).toEqual(edited)
  })
  it('保存、修改、清除预计收款日，输入非法日期时整笔回滚', async () => {
    const scheduled = await db.saveOrder({...input, status:'pending', expectedPayDate:'2024-03-07'})
    const order = scheduled.orders[0]
    expect((await db.loadLedger()).orders[0].expectedPayDate).toBe('2024-03-07')
    await expect(db.saveOrder({...input, expectedPayDate:'2024-02-30'}, order.id)).rejects.toThrow()
    await expect(db.applyRemoteChanges({orders:[{...order, expectedPayDate:''}],settings:[],orderTypes:[]})).rejects.toThrow()
    expect(await db.loadLedger()).toEqual(scheduled)
    const { expectedPayDate, ...legacy } = order
    const backup = {...scheduled, schemaVersion:2, exportedAt:order.createdAt, orders:[{...legacy,updatedAt:'2099-01-01T00:00:00.000Z', title:'旧备份更新'}]}
    const merged = await db.importBackupSnapshot(JSON.stringify(backup))
    expect(merged.orders[0]).toMatchObject({title:'旧备份更新', expectedPayDate})
    expect((await db.saveOrder({...input, expectedPayDate:null}, order.id)).orders[0].expectedPayDate).toBeNull()
  })
  it('重放旧版 localStorage 日志，原账目、偏好与模板原子写入均可持久化', async () => {
    const seed = await db.loadLedger()
    const { templates, runaways, ...old } = seed
    const { goalScope, goalCents, ...settings } = old.settings
    const key = 'miku-ledger.local.v1'
    localStorage.setItem(key, JSON.stringify({ ...old, settings }))
    localStorage.setItem(key + '.change.0000000000000001.test', JSON.stringify({
      orders: [], orderTypes: [], settings: [{id: settings.id, values: {theme:'miku-dark'}}],
    }))
    expect(await db.loadLedger()).toEqual({...seed, settings: {...seed.settings, theme:'miku-dark'}})
    const saved = await db.saveOrder(input, undefined, '')
    const template = saved.templates[0]
    expect(template).toMatchObject({ name: input.title, amountCents: input.amountCents, sortOrder: 0 })
    expect(template).not.toHaveProperty('date')
    const edited = await db.saveTemplate({...template, name:'精修', client:'工作室', status:'pending'},template.id)
    expect(edited.templates).toHaveLength(1)
    expect(edited.templates[0]).toMatchObject({createdAt:template.createdAt, name:'精修', status:'pending'})
    expect((await db.deleteTemplate(template.id)).templates[0].deletedAt).toBeTruthy()
    await expect(db.saveTemplate(template, template.id)).rejects.toThrow()
    const restored = await db.restoreTemplate(template.id)
    expect(restored.templates[0]).toMatchObject({deletedAt:null, client:'工作室'})
    await expect(db.saveOrder(input, undefined, 'a'.repeat(65))).rejects.toThrow()
    expect(await db.loadLedger()).toEqual(restored)
  })
  it('合并旧备份保留已有模板与阶段目标，同时恢复更新的偏好和记录', async () => {
    await db.saveOrder(input, undefined, '报价')
    const current = await db.saveSettings({goalScope:'month', goalCents:500000})
    const old = { schemaVersion:1, exportedAt:current.settings.updatedAt, orderTypes:current.orderTypes, orders:[{...current.orders[0],id:'from-backup'}],
      settings:{id:'preferences', createdAt:current.settings.createdAt, updatedAt:'2099-01-01T00:00:00.000Z', deletedAt:null, theme:'minimal', recentDays:10} }
    const merged = await db.importBackupSnapshot(JSON.stringify(old))
    expect(merged.templates).toEqual(current.templates)
    expect(merged.orders).toHaveLength(2)
    expect(merged.settings).toMatchObject({...old.settings, goalCents:500000, goalScope:'month'})
    expect(await db.importBackupSnapshot(JSON.stringify(old))).toEqual(merged)
  })
  it('导入旧备份不覆盖较新记录，重复导入不增加单数', async () => {
    const snapshot = await db.saveOrder(input)
    const order = snapshot.orders[0]
    const backup = { ...snapshot, orders: [{ ...order, title: '旧记录', updatedAt: order.createdAt }] }
    const edited = await db.saveOrder({ ...input, title: '最新记录' }, order.id)
    backup.orders[0].updatedAt = '2000-01-01T00:00:00.000Z'
    await db.importBackupSnapshot(backup)
    expect(await db.importBackupSnapshot(backup)).toEqual(edited)
  })
  it('备份单独合法但合并总额溢出时，本地账本不变', async () => {
    const snapshot = await db.saveOrder(input)
    const backup = { ...snapshot, orders: [{ ...snapshot.orders[0], id: 'other', amountCents: Number.MAX_SAFE_INTEGER }] }
    await expect(db.importBackupSnapshot(backup)).rejects.toThrow()
    expect(await db.loadLedger()).toEqual(snapshot)
  })
  it('真实种子的基线、远端定制以及登录前账本在退出后均保留', async () => {
    const seed = await db.loadLedger()
    expect([...seed.orderTypes, seed.settings].map(item => item.updatedAt)).toEqual(Array(4).fill('1970-01-01T00:00:00.000Z'))
    const local = await db.saveOrder(input)
    const remote = { ...seed.settings, updatedAt: '2026-01-01T00:00:00.000Z', theme: 'minimal' as const }
    await db.applyRemoteChanges({ orders: [], orderTypes: [], settings: [remote] })
    db.saveSyncState({ ...db.emptySync, user: { id: 'test-id', email: 'test@example.test', displayName: '本地' }, lastServerSeq: 42 })
    db.saveSyncState({ ...db.emptySync })
    expect(db.loadSyncState().lastServerSeq).toBe(0)
    expect(await db.loadLedger()).toEqual({ ...local, settings: remote })
  })
  it('首次仅预置可编辑的类型，编辑、删除、恢复对刷新均生效', async () => {
    const first = await db.loadLedger()
    expect(first.orders).toEqual([])
    expect(first.orderTypes.map(t => [t.name, t.color])).toEqual([
      ['PPT单', '#39C5BB'], ['小程序单', '#E83E8C'], ['设计单', '#3B82F6'],
    ])
    const type = first.orderTypes[0]
    await db.saveOrderType({ ...type, name: '演示文稿' }, type.id)
    await db.deleteOrderType(type.id)
    let saved = (await db.loadLedger()).orderTypes[0]
    expect(saved.deletedAt).toBeTruthy()
    expect(saved.name).toBe('演示文稿')
    expect(saved.createdAt).toBe(type.createdAt)
    expect(saved.updatedAt > type.updatedAt).toBe(true)
    saved = (await db.restoreOrderType(type.id)).orderTypes[0]
    expect(saved.deletedAt).toBeNull()
  })

  it('订单支持编辑、切换、删除和恢复，归档类型保留历史金额', async () => {
    const saved = (await db.saveOrder(input)).orders[0]
    const edited = { ...input, title: '版式精修', amountCents: 55000 }
    await db.saveOrder(edited, saved.id)
    await db.setOrderStatus(saved.id, 'pending')
    const archived = await db.deleteOrderType(input.typeId)
    expect(computeRecentWindowStats(archived.orders, archived.orderTypes, 1, input.typeId, input.date).pendingCents).toBe(55000)
    await expect(db.saveOrder(input)).rejects.toThrow()
    await db.deleteOrder(saved.id)
    expect((await db.loadLedger()).orders[0].deletedAt).toBeTruthy()
    const restored = (await db.restoreOrder(saved.id)).orders[0]
    expect(restored).toMatchObject({ ...edited, id: saved.id, status: 'pending', deletedAt: null, createdAt: saved.createdAt })
  })

  it('跑单可仅填日期金额，支持编辑与软删除恢复，拒绝无效输入', async () => {
    const loss = { date:input.date, amountCents:1, typeId:null, client:'', note:'' }
    for (const amountCents of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(db.saveRunaway({...loss, amountCents})).rejects.toThrow()
    }
    await expect(db.saveRunaway({...loss, date:'2024-02-30'})).rejects.toThrow()
    await expect(db.saveRunaway({...loss, typeId:'missing'})).rejects.toThrow()
    const [original] = (await db.saveRunaway(loss)).runaways
    const updated = { ...loss, typeId:input.typeId, client:'顾客', note:'交稿后失联', amountCents:30050 }
    const edited = (await db.saveRunaway(updated,original.id)).runaways[0]
    expect(edited).toMatchObject({...updated, id:original.id, createdAt:original.createdAt})
    expect((await db.deleteRunaway(original.id)).runaways[0].deletedAt).toBeTruthy()
    await expect(db.saveRunaway(loss,original.id)).rejects.toThrow()
    expect((await db.restoreRunaway(original.id)).runaways[0]).toMatchObject({...updated, deletedAt:null})
    expect((await db.loadLedger()).orders).toEqual([])
  })

  it('同一待收订单重复转换只记一次，归档类型与原预计收款日可无损撤回', async () => {
    const [original] = (await db.saveOrder({...input, status:'pending', expectedPayDate:'2024-03-10', note:'最终稿', client:'星星'})).orders
    await db.deleteOrderType(input.typeId)
    const date = '2024-03-11'
    const [first, repeated] = await Promise.all([db.convertOrderToRunaway(original.id,date), db.convertOrderToRunaway(original.id,date)])
    expect(first).toEqual(repeated)
    expect(first.ledger.runaways).toEqual([first.runaway])
    expect(first.runaway).toMatchObject({ date, amountCents:original.amountCents, typeId:input.typeId, client:'星星', note:'封面\n最终稿' })
    expect(first.ledger.orders[0].deletedAt).toBeTruthy()
    expect(computeRecentWindowStats(first.ledger.orders,first.ledger.orderTypes,1,null,input.date).allTypesTotalCents).toBe(0)
    const restored = await db.undoConvertOrderToRunaway(original.id,first.runaway.id)
    expect(restored.orders).toEqual([{...original, updatedAt:restored.orders[0].updatedAt}])
    expect(restored.runaways[0].deletedAt).toBeTruthy()
    expect(await db.undoConvertOrderToRunaway(original.id,first.runaway.id)).toEqual(restored)
    expect(await db.loadLedger()).toEqual(restored)
  })

  it('操作校验、损失合计或撤销订单合计失败时，两条记录一起回滚', async () => {
    const [order] = (await db.saveOrder({...input, amountCents:1})).orders
    await expect(db.convertOrderToRunaway(order.id,input.date)).rejects.toThrow()
    await db.setOrderStatus(order.id,'pending')
    const maxLoss = { date:input.date, amountCents:Number.MAX_SAFE_INTEGER, typeId:null, client:'', note:'' }
    const full = await db.saveRunaway(maxLoss)
    await expect(db.convertOrderToRunaway(order.id,input.date)).rejects.toThrow()
    expect(await db.loadLedger()).toEqual(full)
    await db.deleteRunaway(full.runaways[0].id)
    const { runaway } = await db.convertOrderToRunaway(order.id,input.date)
    const fullIncome = await db.saveOrder({...input, amountCents:Number.MAX_SAFE_INTEGER})
    await expect(db.undoConvertOrderToRunaway(order.id,runaway.id)).rejects.toThrow()
    expect(await db.loadLedger()).toEqual(fullIncome)
  })

  it('复制为今日新单生成可修改的已收款草稿，保存后两笔订单各自独立', async () => {
    const [original] = (await db.saveOrder({ ...input, status: 'pending', expectedPayDate:'2024-03-07', client: '晴空', note: '交付源文件' })).orders
    const draft = copyOrderForToday(original)
    expect(draft).toEqual({ ...input, date: getTodayDateString(), status: 'paid', expectedPayDate:null, client: original.client, note: original.note })
    expect((await db.loadLedger()).orders).toEqual([original])
    await db.saveOrder({ ...draft, amountCents: 2500 })
    const { orders } = await db.loadLedger()
    expect(orders).toHaveLength(2)
    expect(orders.find(order => order.id === original.id)).toEqual(original)
    expect(orders.find(order => order.id !== original.id)).toMatchObject({ ...draft, amountCents: 2500 })
  })

  it('新建插入与编辑移动均在一次写入中重排有效类型', async () => {
    const { orderTypes: original } = await db.loadLedger()
    const insert = await db.saveOrderType({ name: '插画', icon: 'palette', color: '#123456', sortOrder: 1 })
    expect(insert.orderTypes.map(type => type.name)).toEqual(['PPT单', '插画', '小程序单', '设计单'])
    expect(insert.orderTypes.map(type => type.sortOrder)).toEqual([0, 1, 2, 3])
    expect(insert.orderTypes[2].updatedAt > original[1].updatedAt).toBe(true)
    const last = insert.orderTypes[3]
    await db.saveOrderType({ ...last, sortOrder: 0 }, last.id)
    expect((await db.loadLedger()).orderTypes.map(type => type.name)).toEqual(['设计单', 'PPT单', '插画', '小程序单'])
  })

  it('用户主动加载且空账本才写入演示记录，重复点击不会重复入账', async () => {
    await Promise.all([db.seedDemoOrders(), db.seedDemoOrders()])
    const { orders } = await db.loadLedger()
    expect(orders.length).toBeGreaterThan(1)
    expect(new Set(orders.map(order => order.id)).size).toBe(orders.length)
    expect(new Set(orders.map(order => order.status))).toEqual(new Set(['paid', 'pending']))
  })

  it('设置带有稳定身份和时间戳，支持局部更新、软删除与恢复', async () => {
    const { settings } = await db.loadLedger()
    await Promise.all([db.saveSettings({ theme: 'miku-dark' }), db.saveSettings({ recentDays: 45 })])
    expect((await db.loadLedger()).settings).toMatchObject({ id: settings.id, createdAt: settings.createdAt, theme: 'miku-dark', recentDays: 45 })
    await db.deleteSettings()
    expect((await db.loadLedger()).settings.deletedAt).toBeTruthy()
    expect((await db.restoreSettings()).settings.deletedAt).toBeNull()
  })

  it('两个标签的存储缓存短暂不同步也不会覆盖对方的记录', async () => {
    await db.loadLedger()
    const first = globalThis.localStorage
    const second = new TestStorage()
    const copyWrites = (source: Storage, target: Storage) => {
      for (let i = 0; i < source.length; i++) {
        const key = source.key(i)!
        target.setItem(key, source.getItem(key)!)
      }
    }
    copyWrites(first, second)
    await db.saveOrder(input)
    vi.stubGlobal('localStorage', second)
    await db.saveSettings({ theme: 'minimal' })
    copyWrites(second, first)
    vi.stubGlobal('localStorage', first)
    const ledger = await db.loadLedger()
    expect(ledger.orders).toHaveLength(1)
    expect(ledger.settings.theme).toBe('minimal')
  })

  it('验证失败不会写入一半的数据或使账本合计超出整数精度', async () => {
    await db.saveOrder({ ...input, amountCents: Number.MAX_SAFE_INTEGER })
    await expect(db.saveOrder({ ...input, amountCents: 1 })).rejects.toThrow()
    await expect(db.saveOrder({ ...input, amountCents: -1 })).rejects.toThrow()
    await expect(db.saveOrder({ ...input, date: '2024-02-30' })).rejects.toThrow()
    expect((await db.loadLedger()).orders).toHaveLength(1)
    await expect(db.saveSettings({ recentDays: -1 })).rejects.toThrow()
    expect((await db.loadLedger()).settings.recentDays).toBe(30)
  })
})
