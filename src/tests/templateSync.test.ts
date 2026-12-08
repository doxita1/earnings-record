import { afterEach, expect, it, vi } from 'vitest'
import { deleteTemplate, emptySync, loadLedger, loadSyncState, restoreTemplate, saveOrder, saveSettings, saveSyncState, saveTemplate, syncKey } from '../storage/db'
import { loginAccount, performSync, registerAccount } from '../sync/syncClient'

function deviceStorage(): Storage {
  const entries = new Map<string, string>()
  return {
    get length() { return entries.size }, clear: () => entries.clear(),
    key: index => [...entries.keys()][index] ?? null, getItem: key => entries.get(key) ?? null,
    setItem: (key,value) => { entries.set(key,value) }, removeItem: key => { entries.delete(key) },
  }
}

afterEach(() => vi.unstubAllGlobals())

it('v1.1 设备保留离线改动，升级后重新拉取已越过游标的预计日，并可明确清空', async () => {
  const serverModule = '../../server/syncServer.mjs'
  const hub = await (await import(serverModule)).createSyncServer({dbPath:':memory:',port:0})
  const a = deviceStorage(), b = deviceStorage()
  vi.stubGlobal('indexedDB', undefined)
  try {
    vi.stubGlobal('localStorage', a)
    const authA = await registerAccount(hub.localUrl,'weekly','password','')
    saveSyncState({...emptySync,...authA,serverUrl:hub.localUrl})
    const ledger = await saveOrder({typeId:'type-ppt', title:'定期结算', client:'', note:'',
      amountCents:68000, status:'pending', date:'2024-02-29', expectedPayDate:'2024-03-07'})
    await performSync()
    const cursor = loadSyncState().lastServerSeq
    const authB = await loginAccount(hub.localUrl,'weekly','password')
    vi.stubGlobal('localStorage', b)
    const {expectedPayDate, ...oldOrder} = ledger.orders[0]
    const offlineEdit = {...oldOrder, title:'旧版离线编辑', updatedAt:new Date(Date.parse(oldOrder.updatedAt)+1000).toISOString()}
    b.setItem('miku-ledger.local.v1', JSON.stringify({...ledger, orders:[offlineEdit]}))
    b.setItem(syncKey, JSON.stringify({...authB, serverUrl:hub.localUrl, syncVersion:2, lastServerSeq:cursor}))
    expect((await loadLedger()).orders[0].expectedPayDate).toBeNull()
    await performSync()
    const upgraded = (await loadLedger()).orders[0]
    expect(upgraded).toEqual({...offlineEdit, expectedPayDate})
    vi.stubGlobal('localStorage', a)
    await performSync()
    expect((await loadLedger()).orders[0]).toEqual(upgraded)
    await saveOrder({...upgraded, expectedPayDate:null},upgraded.id)
    await performSync()
    vi.stubGlobal('localStorage', b)
    await performSync()
    expect((await loadLedger()).orders[0].expectedPayDate).toBeNull()
  } finally { await hub.close() }
})

it.each([
  { clockOffset:1000, clear:false },
  { clockOffset:0, clear:false },
  { clockOffset:1000, clear:true },
])('旧设备离线改主题后升级：时差 $clockOffset，明确清除目标 $clear', async ({clockOffset, clear}) => {
  const serverModule = '../../server/syncServer.mjs'
  const hub = await (await import(serverModule)).createSyncServer({dbPath:':memory:',port:0})
  const a = deviceStorage(), b = deviceStorage()
  vi.stubGlobal('indexedDB', undefined)
  try {
    vi.stubGlobal('localStorage', a)
    const auth = await registerAccount(hub.localUrl,'upgrade','password','')
    saveSyncState({...emptySync,...auth,serverUrl:hub.localUrl})
    const cloud = await saveSettings({goalCents:500000, goalScope:'month'})
    await performSync()
    const seq = loadSyncState().lastServerSeq
    const authB = await loginAccount(hub.localUrl,'upgrade','password')
    vi.stubGlobal('localStorage', b)
    const { goalCents, goalScope, ...oldSettings } = cloud.settings
    const updatedAt = new Date(Date.parse(oldSettings.updatedAt) + clockOffset).toISOString()
    const legacy = {orderTypes:cloud.orderTypes, orders:[], settings:{...oldSettings, updatedAt, theme:'minimal'}}
    b.setItem(syncKey,JSON.stringify({...authB,serverUrl:hub.localUrl,lastServerSeq:seq}))
    b.setItem('miku-ledger.local.v1',JSON.stringify(legacy))
    expect((await loadLedger()).settings.goalCents).toBe(0)
    if (clear) await saveSettings({goalCents:0, goalScope:'recent'})
    await performSync()
    const expected = {goalCents:clear ? 0 : goalCents, goalScope:clear ? 'recent' : goalScope}
    expect((await loadLedger()).settings).toMatchObject(expected)
    vi.stubGlobal('localStorage', a)
    await performSync()
    expect((await loadLedger()).settings).toMatchObject(expected)
    if (clockOffset) expect((await loadLedger()).settings.theme).toBe('minimal')
  } finally { await hub.close() }
})

it('两台客户端通过 SQLite 双向同步模板新增、修改、软删除、恢复和目标，并接续 v0.3.0 设备的同步游标', async () => {
  const serverModule = '../../server/syncServer.mjs'
  const hub = await (await import(serverModule)).createSyncServer({ dbPath: ':memory:', port: 0 })
  const server = hub.localUrl
  const a = deviceStorage(), b = deviceStorage()
  vi.stubGlobal('indexedDB', undefined)
  try {
    vi.stubGlobal('localStorage', a)
    const authA = await registerAccount(server,'template-test','password','工作室')
    saveSyncState({...emptySync,...authA,serverUrl:server})
    const local = await saveOrder({typeId:'type-ppt',date:'2026-01-01',title:'演示精修',note:'说明',client:'甲方',status:'pending',amountCents:35000},undefined,'精修')
    const original = local.templates[0]
    const { settings } = await saveSettings({goalCents:500000,goalScope:'month'})
    await performSync()
    const seq = loadSyncState().lastServerSeq
    expect(seq).toBeGreaterThan(0)

    const authB = await loginAccount(server,'template-test','password')
    const { goalScope, goalCents, ...legacy } = settings
    const legacySettings = { ...legacy, theme:'minimal', updatedAt:new Date(Date.parse(legacy.updatedAt) + 10).toISOString() }
    const result = await fetch(server + '/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+authB.token},
      body:JSON.stringify({sinceSeq:0, changes:{orderTypes:[],orders:[],settings:[legacySettings]}})})
    expect(result.ok).toBe(true)
    const response = await result.json()
    expect(response.changes.templates).toBeUndefined()
    expect(response.changes.settings).toEqual([legacySettings])
    vi.stubGlobal('localStorage', b)
    b.setItem(syncKey,JSON.stringify({...authB,serverUrl:server,lastServerSeq:response.serverSeq}))
    expect(loadSyncState().lastServerSeq).toBe(0)
    await performSync()
    const pulled = await loadLedger()
    expect(pulled.templates).toEqual([original])
    expect(pulled.settings).toEqual({...legacySettings, goalScope, goalCents})
    await saveTemplate({...original, amountCents:90000, client:'新客户'}, original.id)
    await performSync()

    vi.stubGlobal('localStorage', a)
    await performSync()
    const updated = (await loadLedger()).templates[0]
    expect(updated).toMatchObject({id:original.id,amountCents:90000,client:'新客户'})
    await deleteTemplate(original.id)
    await performSync()
    vi.stubGlobal('localStorage', b)
    await performSync()
    expect((await loadLedger()).templates[0].deletedAt).toBeTruthy()
    const restored = (await restoreTemplate(original.id)).templates[0]
    await saveSettings({goalCents:0})
    await performSync()
    vi.stubGlobal('localStorage', a)
    await performSync()
    expect((await loadLedger()).templates).toEqual([restored])
    expect((await loadLedger()).settings.goalCents).toBe(0)
  } finally { await hub.close() }
})
