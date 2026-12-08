import { IDBFactory } from 'fake-indexeddb'
import { afterEach, expect, it, vi } from 'vitest'
import { loadLedger, saveOrder, saveSettings } from '../storage/db'

afterEach(() => vi.unstubAllGlobals())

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
  expect(await loadLedger()).toEqual({orderTypes:[first, archived], orders:[order], templates:[], settings:{...settings, goalScope:'recent', goalCents:0}})
  expect(await factory.databases()).toContainEqual({name:'miku-ledger',version:2})
  const saved = await saveOrder({...order,status:'paid',typeId:first.id}, undefined, '定制报价')
  expect(saved.orders).toHaveLength(2)
  expect(saved.templates).toHaveLength(1)
  await saveSettings({goalCents:700000, goalScope:'month'})
  const reloaded = await loadLedger()
  expect(reloaded.orders.find(item => item.id === order.id)).toEqual(order)
  expect(reloaded.templates[0]).toEqual(saved.templates[0])
  expect(reloaded.settings).toMatchObject({theme:'minimal',recentDays:47,goalCents:700000,goalScope:'month'})
})
