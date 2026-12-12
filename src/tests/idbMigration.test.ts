import { IDBFactory } from 'fake-indexeddb'
import { afterEach, expect, it, vi } from 'vitest'
import { loadLedger, saveOrder, saveSettings } from '../storage/db'

afterEach(() => vi.unstubAllGlobals())

it('原 v1.1 数据库直接读取，编辑预计收款日期后写入 IndexedDB 并经重新打开读回', async () => {
  const factory = new IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  vi.stubGlobal('localStorage', undefined)
  vi.resetModules()
  const first = await import('../storage/db')
  const ledger = await first.saveOrder({typeId:'type-ppt', date:'2024-02-29', status:'pending',
    title:'周结', client:'甲方', note:'原备注', amountCents:66000})
  const {expectedPayDate, ...legacy} = ledger.orders[0]
  await new Promise<void>((resolve, reject) => {
    const open = factory.open('miku-ledger')
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('orders','readwrite')
      tx.objectStore('orders').put(legacy)
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onabort = () => reject(tx.error)
    }
    open.onerror = () => reject(open.error)
  })
  const loaded = (await first.loadLedger()).orders[0]
  expect(loaded).toEqual({...legacy, expectedPayDate:null})
  const edited = (await first.saveOrder({...loaded, expectedPayDate:'2024-03-07'},loaded.id)).orders[0]
  vi.resetModules()
  const reopened = await import('../storage/db')
  expect((await reopened.loadLedger()).orders).toEqual([edited])
  expect(edited).toMatchObject({...legacy, updatedAt:edited.updatedAt, expectedPayDate:'2024-03-07'})
})

it('IndexedDB 从 v1 原地升级至 v3，保留自定义类型、软删除、记录与全部旧偏好', async () => {
  const factory = new IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  vi.stubGlobal('localStorage', undefined)
  const stamps = { createdAt:'2024-02-01T00:00:00.000Z', updatedAt:'2026-01-01T00:00:00.000Z', deletedAt:null }
  const first = { ...stamps, id:'custom', name:'定制', icon:'code', color:'#111111', sortOrder:0 }
  const archived = { ...first, id:'archived', name:'归档', sortOrder:1, deletedAt:stamps.updatedAt }
  const settings = { ...stamps, id:'preferences', theme:'minimal', recentDays:47 }
  const order = { ...stamps, id:'retained', date:'2025-12-31', typeId:'archived', amountCents:30050, title:'旧年报', client:'甲方', note:'保留', status:'paid' }
  await new Promise<void>((resolve, reject) => {
    const open = factory.open('miku-ledger', 1)
    open.onupgradeneeded = () => {
      const types = open.result.createObjectStore('orderTypes',{keyPath:'id'})
      types.add(first)
      types.add(archived)
      open.result.createObjectStore('settings',{keyPath:'id'}).add(settings)
      open.result.createObjectStore('orders',{keyPath:'id'}).add(order)
    }
    open.onsuccess = () => { open.result.close(); resolve() }
    open.onerror = () => reject(open.error)
  })
  expect(await loadLedger()).toEqual({orderTypes:[first, archived], orders:[{...order, expectedPayDate:null}], templates:[], runaways:[], settings:{...settings, goalScope:'recent', goalCents:0}})
  expect(await factory.databases()).toContainEqual({name:'miku-ledger',version:3})
  const saved = await saveOrder({...order,status:'paid',typeId:first.id}, undefined, '定制报价')
  expect(saved.orders).toHaveLength(2)
  expect(saved.templates).toHaveLength(1)
  await saveSettings({goalCents:700000, goalScope:'month'})
  const reloaded = await loadLedger()
  expect(reloaded.orders.find(item => item.id === order.id)).toEqual({...order, expectedPayDate:null})
  expect(reloaded.templates[0]).toEqual(saved.templates[0])
  expect(reloaded.settings).toMatchObject({theme:'minimal',recentDays:47,goalCents:700000,goalScope:'month'})
})

it('从 v2 升级到 v3 保留四个旧集合及目标标记，转换和撤销均经重启读回', async () => {
  const factory = new IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  vi.stubGlobal('localStorage', undefined)
  const stamps = { createdAt:'2024-02-01T00:00:00.000Z', updatedAt:'2025-01-01T00:00:00.000Z', deletedAt:null }
  const type = { ...stamps, id:'archived', name:'归档类型', icon:'code', color:'#111111', sortOrder:0, deletedAt:stamps.updatedAt }
  const settings = { ...stamps, id:'preferences', theme:'minimal', recentDays:9, goalCents:321, goalScope:'month' }
  const fields = { ...stamps, typeId:type.id, amountCents:1050, title:'交付', status:'pending', client:'客户', note:'原备注' }
  const order = { ...fields, id:'order', date:'2025-01-02', expectedPayDate:'2025-02-02' }
  const template = { ...fields, id:'template', name:'模板', sortOrder:1 }
  await new Promise<void>((resolve, reject) => {
    const open = factory.open('miku-ledger', 2)
    open.onupgradeneeded = () => {
      const db = open.result
      db.createObjectStore('orderTypes',{keyPath:'id'}).add(type)
      db.createObjectStore('orders',{keyPath:'id'}).add(order)
      db.createObjectStore('templates',{keyPath:'id'}).add(template)
      const prefs = db.createObjectStore('settings',{keyPath:'id'})
      prefs.add(settings)
      prefs.add({id:'goal-initialized'})
    }
    open.onsuccess = () => { open.result.close(); resolve() }
    open.onerror = () => reject(open.error)
  })
  vi.resetModules()
  const db = await import('../storage/db')
  const initial = { orderTypes:[type], orders:[order], templates:[template], settings, runaways:[] }
  expect(await db.loadLedgerForSync()).toEqual({ snapshot:initial, hasGoal:true })
  expect(await factory.databases()).toContainEqual({name:'miku-ledger',version:3})
  await expect(db.convertOrderToRunaway(order.id, '2025-02-30')).rejects.toThrow()
  expect(await db.loadLedger()).toEqual(initial)
  const { ledger, runaway } = await db.convertOrderToRunaway(order.id, '2025-02-03')
  expect(ledger.orders[0].deletedAt).toBeTruthy()
  expect(runaway).toMatchObject({ typeId:type.id, amountCents:1050, date:'2025-02-03', client:'客户', note:'交付\n原备注' })
  vi.resetModules()
  const reopened = await import('../storage/db')
  expect(await reopened.loadLedger()).toEqual(ledger)
  const restored = await reopened.undoConvertOrderToRunaway(order.id, runaway.id)
  expect(restored.orders).toEqual([{ ...order, updatedAt:restored.orders[0].updatedAt }])
  expect(restored.runaways[0].deletedAt).toBeTruthy()
  vi.resetModules()
  expect(await (await import('../storage/db')).loadLedger()).toEqual(restored)
})
