import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteTemplate, loadLedger, loadSyncState, restoreTemplate, saveOrder, saveSettings, saveTemplate, syncKey } from '../storage/db'
import { clearSyncSession, loginAccount, performSync } from '../sync/syncClient'
import { deviceStorage, resetCloud, rpc } from './mockSupabase'

vi.mock('../sync/supabaseClient', () => import('./mockSupabase'))
let a: Storage, b: Storage
const login = () => loginAccount('studio@example.test', 'password')
function device(storage: Storage) { vi.stubGlobal('localStorage', storage) }
beforeEach(() => {
  a = deviceStorage()
  b = deviceStorage()
  device(a)
  vi.stubGlobal('indexedDB', undefined)
  clearSyncSession()
  resetCloud()
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('旧设备保留离线编辑，直接登录后重新拉取已越过游标的预计日，并可明确清空', async () => {
  await login()
  const ledger = await saveOrder({ typeId:'type-ppt', title:'定期结算', client:'', note:'',
    amountCents:68000, status:'pending', date:'2024-02-29', expectedPayDate:'2024-03-07' })
  await performSync()
  const cursor = loadSyncState().lastServerSeq
  device(b)
  const { expectedPayDate, ...oldOrder } = ledger.orders[0]
  const offlineEdit = { ...oldOrder, title:'旧版离线编辑', updatedAt:new Date(Date.parse(oldOrder.updatedAt)+1000).toISOString() }
  b.setItem('miku-ledger.local.v1', JSON.stringify({ ...ledger, orders:[offlineEdit] }))
  b.setItem(syncKey, JSON.stringify({ serverUrl:'http://old.example.test', token:'a'.repeat(64), syncVersion:3, lastServerSeq:cursor }))
  expect(loadSyncState()).toMatchObject({ user:null, lastServerSeq:0 })
  expect((await loadLedger()).orders[0].expectedPayDate).toBeNull()
  await performSync()
  expect(rpc).toHaveBeenCalledTimes(1)
  await login()
  await performSync()
  const upgraded = (await loadLedger()).orders[0]
  expect(upgraded).toEqual({ ...offlineEdit, expectedPayDate })
  device(a)
  await performSync()
  expect((await loadLedger()).orders[0]).toEqual(upgraded)
  await saveOrder({ ...upgraded, expectedPayDate:null }, upgraded.id)
  await performSync()
  device(b)
  await performSync()
  expect((await loadLedger()).orders[0].expectedPayDate).toBeNull()
})

it.each([
  { clockOffset:1000, clear:false },
  { clockOffset:0, clear:false },
  { clockOffset:1000, clear:true },
])('升级后离线主题与云目标合并：时差 $clockOffset，明确清除目标 $clear', async ({ clockOffset, clear }) => {
  await login()
  const cloud = await saveSettings({ goalCents:500000, goalScope:'month' })
  await performSync()
  device(b)
  const { goalCents, goalScope, ...oldSettings } = cloud.settings
  const updatedAt = new Date(Date.parse(oldSettings.updatedAt) + clockOffset).toISOString()
  b.setItem('miku-ledger.local.v1', JSON.stringify({ orderTypes:cloud.orderTypes, orders:[], settings:{...oldSettings, updatedAt, theme:'minimal'} }))
  expect((await loadLedger()).settings.goalCents).toBe(0)
  if (clear) await saveSettings({ goalCents:0, goalScope:'recent' })
  await login()
  await performSync()
  const expected = { goalCents:clear ? 0 : goalCents, goalScope:clear ? 'recent' : goalScope }
  expect((await loadLedger()).settings).toMatchObject(expected)
  device(a)
  await performSync()
  expect((await loadLedger()).settings).toMatchObject(expected)
  if (clockOffset) expect((await loadLedger()).settings.theme).toBe('minimal')
})

it('双端通过 sync_ledger 增量同步模板新增、修改、软删除、恢复和目标', async () => {
  await login()
  const local = await saveOrder({ typeId:'type-ppt', date:'2026-01-01', title:'演示精修', note:'说明', client:'甲方', status:'pending', amountCents:35000 }, undefined, '精修')
  const original = local.templates[0]
  const { settings } = await saveSettings({ goalCents:500000, goalScope:'month' })
  await performSync()
  const seq = loadSyncState().lastServerSeq
  await performSync()
  expect(rpc.mock.calls.at(-1)).toEqual(['sync_ledger', { p_since_seq:seq, p_changes:{ orderTypes:[], orders:[], templates:[], runaways:[], settings:[] } }])
  device(b)
  await login()
  await performSync()
  const pulled = await loadLedger()
  expect(pulled.templates).toEqual([original])
  expect(pulled.settings).toEqual(settings)
  await saveTemplate({ ...original, amountCents:90000, client:'新客户' }, original.id)
  await performSync()
  device(a)
  await performSync()
  expect((await loadLedger()).templates[0]).toMatchObject({ id:original.id, amountCents:90000, client:'新客户' })
  await deleteTemplate(original.id)
  await performSync()
  device(b)
  await performSync()
  expect((await loadLedger()).templates[0].deletedAt).toBeTruthy()
  const restored = (await restoreTemplate(original.id)).templates[0]
  await saveSettings({ goalCents:0 })
  await performSync()
  device(a)
  await performSync()
  expect((await loadLedger()).templates).toEqual([restored])
  expect((await loadLedger()).settings.goalCents).toBe(0)
})

it('云端自动补齐的默认零目标不算本机设置目标：离线只改主题保留另一端的新目标', async () => {
  vi.useFakeTimers({ toFake:['Date'] })
  vi.setSystemTime(new Date('2026-01-01T09:00:00Z'))
  await login()
  await performSync()
  device(b)
  await login()
  await performSync()
  await performSync()
  expect(rpc.mock.calls.at(-1)?.[1].p_changes.settings).toEqual([])
  device(a)
  await saveSettings({ goalCents:350000,goalScope:'month' })
  await performSync()
  device(b)
  vi.setSystemTime(new Date('2026-01-01T10:00:00Z'))
  await saveSettings({ theme:'minimal' })
  await performSync()
  expect(rpc.mock.calls.at(-1)?.[1].p_changes.settings[0]).not.toHaveProperty('goalCents')
  expect((await loadLedger()).settings).toMatchObject({ goalCents:350000, goalScope:'month', theme:'minimal' })
  await saveSettings({ goalCents:0, goalScope:'recent' })
  await performSync()
  expect(rpc.mock.calls.at(-1)?.[1].p_changes.settings[0]).toMatchObject({ goalCents:0,goalScope:'recent' })
  device(a)
  await performSync()
  expect((await loadLedger()).settings).toMatchObject({ goalCents:0,goalScope:'recent',theme:'minimal' })
})
