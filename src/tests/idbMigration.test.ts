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
    const open = factory.open('miku-ledger', 2)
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

it('IndexedDB 从 v1 原地升级至 v2，保留自定义类型、软删除、记录与全部旧偏好', async () => {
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
  expect(await loadLedger()).toEqual({orderTypes:[first, archived], orders:[{...order, expectedPayDate:null}], templates:[], settings:{...settings, goalScope:'recent', goalCents:0}})
  expect(await factory.databases()).toContainEqual({name:'miku-ledger',version:2})
  const saved = await saveOrder({...order,status:'paid',typeId:first.id}, undefined, '定制报价')
  expect(saved.orders).toHaveLength(2)
  expect(saved.templates).toHaveLength(1)
  await saveSettings({goalCents:700000, goalScope:'month'})
  const reloaded = await loadLedger()
  expect(reloaded.orders.find(item => item.id === order.id)).toEqual({...order, expectedPayDate:null})
  expect(reloaded.templates[0]).toEqual(saved.templates[0])
  expect(reloaded.settings).toMatchObject({theme:'minimal',recentDays:47,goalCents:700000,goalScope:'month'})
})
