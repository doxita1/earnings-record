import { getRecentDaysRange, getTodayDateString, shiftDateString } from '../domain/dateUtils'
import { addCents } from '../domain/moneyUtils'
import { readBackup } from '../domain/exportImport'
import { mergeLedgerSnapshots, type IncomingChanges } from '../domain/syncMerge'
import { valid, withGoal, withExpectedPayDate } from '../../server/validation.mjs'
import type { AppSettings, LedgerEntity, LedgerSnapshot, OrderInput, OrderRecord, OrderStatus, OrderTemplate, OrderType, RunawayInput, RunawayRecord, SettingsPatch, TemplateInput, TypeInput } from '../domain/types'

const databaseName = 'miku-ledger'
const fallbackKey = 'miku-ledger.local.v1'
const settingsId = 'preferences'
const goalMarkerId = 'goal-initialized'
const storeNames = ['orderTypes', 'orders', 'templates', 'runaways', 'settings'] as const

function timestamps(id: string, previous?: LedgerEntity): LedgerEntity {
  const now = previous ? Math.max(Date.now(), Date.parse(previous.updatedAt) + 1) : Date.now()
  const time = new Date(now).toISOString()
  return { id, createdAt: previous?.createdAt ?? time, updatedAt: time, deletedAt: previous?.deletedAt ?? null }
}

function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}

function initialLedger(): LedgerSnapshot {
  const seed = (id: string) => ({ id, createdAt: '1970-01-01T00:00:00.000Z', updatedAt: '1970-01-01T00:00:00.000Z', deletedAt: null })
  const defaults = [
    { id: 'type-ppt', name: 'PPT单', icon: 'presentation', color: '#39C5BB' },
    { id: 'type-miniapp', name: '小程序单', icon: 'code', color: '#E83E8C' },
    { id: 'type-design', name: '设计单', icon: 'palette', color: '#3B82F6' },
  ]
  return {
    orderTypes: defaults.map((type, sortOrder) => ({ ...seed(type.id), ...type, sortOrder })),
    orders: [],
    templates: [],
    runaways: [],
    settings: { ...seed(settingsId), theme: 'miku-light', recentDays: 30, goalCents: 0, goalScope: 'recent' },
  }
}

function localStore(): Storage | undefined {
  try { return globalThis.localStorage } catch { return undefined }
}

let backend: Promise<IDBDatabase | null> | undefined

function openDatabase(): Promise<IDBDatabase | null> {
  // Keep a previously created fallback ledger authoritative when a browser changes its storage permissions.
  const fallback = localStore()
  try { if (fallback && fallback.getItem(fallbackKey) !== null) return Promise.resolve(null) } catch { /* IDB may still be available. */ }
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest
    let upgrading = false, blocked = false
    try {
      if (!globalThis.indexedDB) { resolve(null); return }
      request = globalThis.indexedDB.open(databaseName, 3)
    } catch { resolve(null); return }
    request.onupgradeneeded = event => {
      upgrading = true
      const db = request.result
      if (event.oldVersion === 0) {
        const initial = initialLedger()
        const types = db.createObjectStore('orderTypes', { keyPath: 'id' })
        initial.orderTypes.forEach(type => types.add(type))
        db.createObjectStore('orders', { keyPath: 'id' })
        db.createObjectStore('settings', { keyPath: 'id' }).add(initial.settings)
      } else if (event.oldVersion === 1) {
        const store = request.transaction!.objectStore('settings')
        const settings = store.get(settingsId)
        settings.onsuccess = () => { if (settings.result) store.put(withGoal(settings.result)) }
      }
      if (event.oldVersion < 2) db.createObjectStore('templates', { keyPath: 'id' })
      if (event.oldVersion < 3) db.createObjectStore('runaways', { keyPath: 'id' })
    }
    request.onerror = () => {
      if (request.error?.name === 'VersionError') reject(new Error('本地账本来自更新版本，请更新应用后打开'))
      else if (upgrading) reject(new Error('本地账本升级未完成，请重新打开'))
      else resolve(null)
    }
    request.onblocked = () => { blocked = true; reject(new Error('请先关闭其他账本窗口，再重新打开')) }
    request.onsuccess = () => {
      const db = request.result
      if (blocked) { db.close(); return }
      db.onversionchange = () => { db.close(); backend = undefined }
      db.onclose = () => { backend = undefined }
      resolve(db)
    }
  })
}

function readRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('读取本地账本失败'))
  })
}

interface Changes {
  orderTypes?: OrderType[]
  orders?: OrderRecord[]
  templates?: OrderTemplate[]
  runaways?: RunawayRecord[]
  settings?: AppSettings
  hasGoal?: boolean
}
type Mutation = (ledger: LedgerSnapshot, hasGoal: boolean) => Changes
interface LocalState { snapshot: LedgerSnapshot; hasGoal: boolean }

function mergeRecords<T extends LedgerEntity>(current: T[], updates?: T[]): T[] {
  if (!updates?.length) return current
  const records = new Map(current.map(item => [item.id, item]))
  for (const item of updates) records.set(item.id, item)
  return [...records.values()]
}

function ensureSorted(ledger: LedgerSnapshot): LedgerSnapshot {
  for (const records of [ledger.orderTypes, ledger.templates]) {
    records.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  }
  return ledger
}

// A localStorage write is atomic only for one key. Store each mutation under a unique
// key so a second tab with a stale read cannot replace unrelated changes.
type FieldPatch = { id: string; values: Record<string, unknown> }
type LocalChange = { orderTypes: FieldPatch[]; orders: FieldPatch[]; templates?: FieldPatch[]; runaways?: FieldPatch[]; settings: FieldPatch[]; hasGoal?: boolean }
const changePrefix = fallbackKey + '.change.'

function changedFields<T extends LedgerEntity>(current: T[], updates: T[] = []): FieldPatch[] {
  const previous = new Map(current.map(item => [item.id, item]))
  return updates.map(item => {
    const before = previous.get(item.id)
    const values: Record<string, unknown> = {}
    for (const field of Object.keys(item) as (keyof T & string)[]) {
      if (field !== 'id' && (!before || item[field] !== before[field])) values[field] = item[field]
    }
    return { id: item.id, values }
  }).filter(patch => Object.keys(patch.values).length > 0)
}

function applyChange(ledger: LedgerSnapshot, change: LocalChange) {
  for (const group of storeNames) {
    const records: LedgerEntity[] = group === 'settings' ? [ledger.settings] : ledger[group]
    const byId = new Map(records.map(item => [item.id, item]))
    for (const patch of change[group] ?? []) {
      const record = byId.get(patch.id)
      if (record) Object.assign(record, patch.values)
      else {
        const { createdAt, updatedAt, deletedAt } = patch.values
        if (typeof createdAt !== 'string' || typeof updatedAt !== 'string' || !(deletedAt === null || typeof deletedAt === 'string')) {
          throw new Error('本地记录缺少创建信息，无法读取')
        }
        records.push({ ...patch.values, id: patch.id, createdAt, updatedAt, deletedAt })
      }
    }
  }
}

function supersedes(newer: LocalChange, older: LocalChange): boolean {
  if (older.hasGoal && !newer.hasGoal) return false
  return storeNames.every(group => (older[group] ?? []).every(prior => {
    const next = newer[group]?.find(patch => patch.id === prior.id)
    return next && Object.keys(prior.values).every(key => Object.hasOwn(next.values, key))
  }))
}

async function accessFallback(change?: Mutation): Promise<LocalState> {
  const storage = localStore()
  if (!storage) throw new Error('浏览器无法保存本地账本，请开启网站存储权限')
  const execute = () => {
    const raw = storage.getItem(fallbackKey)
    const ledger: LedgerSnapshot = raw === null ? initialLedger() : JSON.parse(raw)
    if (ledger.templates === undefined) ledger.templates = []
    if (ledger.runaways === undefined) ledger.runaways = []
    if (!Array.isArray(ledger.orderTypes) || !Array.isArray(ledger.orders) || !Array.isArray(ledger.templates) || !Array.isArray(ledger.runaways) || !ledger.settings) {
      throw new Error('本地账本格式异常，无法读取')
    }
    ledger.settings = withGoal(ledger.settings)
    if (raw === null) storage.setItem(fallbackKey, JSON.stringify(ledger))
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(changePrefix)) keys.push(key)
    }
    keys.sort()
    const commits = new Map<string, LocalChange>()
    let hasGoal = false
    for (const key of keys) {
      const value = storage.getItem(key)
      if (value !== null) {
        const commit: LocalChange = JSON.parse(value)
        if (commit.hasGoal) hasGoal = true
        commits.set(key, commit)
        applyChange(ledger, commit)
      }
    }
    if (change) {
      const updates = change(ledger, hasGoal)
      const commit = {
        orderTypes: changedFields(ledger.orderTypes, updates.orderTypes),
        orders: changedFields(ledger.orders, updates.orders),
        templates: changedFields(ledger.templates, updates.templates),
        runaways: changedFields(ledger.runaways, updates.runaways),
        settings: changedFields([ledger.settings], updates.settings ? [updates.settings] : []),
        hasGoal: updates.hasGoal || undefined,
      }
      if ((commit.hasGoal && !hasGoal) || storeNames.some(group => commit[group].length > 0)) {
        const previous = keys.at(-1)?.slice(changePrefix.length, changePrefix.length + 16)
        const sequence = String(Math.max(Date.now(), Number(previous ?? 0) + 1)).padStart(16, '0')
        storage.setItem(changePrefix + sequence + '.' + newId(), JSON.stringify(commit))
        // Prune only changes fully covered by the durable new entry.
        for (const [key, earlier] of commits) if (supersedes(commit, earlier)) storage.removeItem(key)
        applyChange(ledger, commit)
        if (commit.hasGoal) hasGoal = true
      }
    }
    return { snapshot: ensureSorted(ledger), hasGoal }
  }
  const locks = globalThis.navigator?.locks
  return locks ? locks.request(fallbackKey, async () => execute()) : execute()
}

async function accessState(change?: Mutation): Promise<LocalState> {
  const db = await (backend ??= openDatabase().catch((error: unknown) => { backend = undefined; throw error }))
  if (!db) return accessFallback(change)
  const tx = db.transaction([...storeNames], change ? 'readwrite' : 'readonly')
  const completed = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('本地账本操作已取消'))
  })
  try {
    const [orderTypes, orders, templates, runaways, settings, goalMarker] = await Promise.all([
      readRequest<OrderType[]>(tx.objectStore('orderTypes').getAll()),
      readRequest<OrderRecord[]>(tx.objectStore('orders').getAll()),
      readRequest<OrderTemplate[]>(tx.objectStore('templates').getAll()),
      readRequest<RunawayRecord[]>(tx.objectStore('runaways').getAll()),
      readRequest<AppSettings | undefined>(tx.objectStore('settings').get(settingsId)),
      readRequest<IDBValidKey | undefined>(tx.objectStore('settings').getKey(goalMarkerId)),
    ])
    if (!settings) throw new Error('找不到账本设置')
    const ledger = { orderTypes, orders, templates, runaways, settings }
    let hasGoal = goalMarker !== undefined
    if (change) {
      const updates = change(ledger, hasGoal)
      if (updates.hasGoal && !hasGoal) {
        tx.objectStore('settings').put({id:goalMarkerId})
        hasGoal = true
      }
      for (const item of updates.orderTypes ?? []) tx.objectStore('orderTypes').put(item)
      for (const item of updates.orders ?? []) tx.objectStore('orders').put(item)
      for (const item of updates.templates ?? []) tx.objectStore('templates').put(item)
      for (const item of updates.runaways ?? []) tx.objectStore('runaways').put(item)
      if (updates.settings) tx.objectStore('settings').put(updates.settings)
      ledger.orderTypes = mergeRecords(orderTypes, updates.orderTypes)
      ledger.orders = mergeRecords(orders, updates.orders)
      ledger.templates = mergeRecords(templates, updates.templates)
      ledger.runaways = mergeRecords(runaways, updates.runaways)
      ledger.settings = updates.settings ?? settings
    }
    await completed
    return { snapshot: ensureSorted(ledger), hasGoal }
  } catch (error) {
    try { tx.abort() } catch { /* A failed request can already have aborted the transaction. */ }
    await completed.catch(() => undefined)
    throw error
  }
}

async function access(change?: Mutation) {
  const { snapshot } = await accessState(change)
  return { ...snapshot, orders: snapshot.orders.map(order => withExpectedPayDate(order)) }
}

export function loadLedger(): Promise<LedgerSnapshot> { return access() }
// Keep missing legacy fields absent on the wire. Only an explicit null clears a remote due date.
export function loadLedgerForSync() { return accessState() }

export function importBackupSnapshot(snapshot: LedgerSnapshot | string) {
  return mergeChanges(snapshot)
}

export function applyRemoteChanges(changes: IncomingChanges, isCurrent = () => true) {
  return mergeChanges(changes, isCurrent)
}

function mergeChanges(changes: IncomingChanges | LedgerSnapshot | string, isCurrent?: () => boolean) {
  return access((local, hasGoal) => {
    // Check inside the write transaction as logout can race a queued database operation.
    if (isCurrent && !isCurrent()) return {}
    const source = typeof changes === 'string' ? readBackup(changes, local.settings, local.orders) : {snapshot:changes, hasGoal:undefined}
    const incoming = source.snapshot
    const settings = Array.isArray(incoming.settings) ? incoming.settings : [incoming.settings]
    const incomingHasGoal = source.hasGoal ?? settings.some(item => item.goalCents !== undefined || item.goalScope !== undefined)
    // sync_ledger fills omitted goal fields with 0/recent. That round trip does not
    // turn an untouched goal into an instruction to clear another device's goal.
    const initializeGoal = isCurrent
      ? settings.some(item => (item.goalCents ?? 0) > 0 || item.goalScope === 'month')
      : incomingHasGoal
    const merged = mergeLedgerSnapshots(local, incoming, hasGoal || !incomingHasGoal, !!isCurrent)
    merged.orders.reduce((total,order)=>order.deletedAt ? total : addCents(total,order.amountCents),0)
    merged.runaways.reduce((total,item)=>item.deletedAt ? total : addCents(total,item.amountCents),0)
    const orders = new Set(local.orders), types = new Set(local.orderTypes), templates = new Set(local.templates)
    const runaways = new Set(local.runaways)
    return {
      orders: merged.orders.filter(item => !orders.has(item)),
      orderTypes: merged.orderTypes.filter(item => !types.has(item)),
      templates: merged.templates.filter(item => !templates.has(item)),
      runaways: merged.runaways.filter(item => !runaways.has(item)),
      settings: merged.settings === local.settings ? undefined : merged.settings,
      hasGoal: initializeGoal,
    }
  })
}
export interface SyncState {
  provider: 'supabase'
  user: SyncUser | null
  lastServerSeq: number
  hasRunawaysCursor: boolean
  lastSyncedAt: string | null
  pendingSince: string | null
}
export interface SyncUser { id: string; email: string; displayName: string }
export const emptySync: SyncState = { provider: 'supabase', user: null, lastServerSeq: 0, hasRunawaysCursor: false, lastSyncedAt: null, pendingSince: null }
export const syncKey = 'miku-ledger.sync.v2'
export function loadSyncState(): SyncState {
  try {
    const storage = localStore()
    const saved = JSON.parse(storage?.getItem(syncKey) ?? 'null')
    if (saved?.provider !== 'supabase') {
      if (saved) storage?.removeItem(syncKey)
      return { ...emptySync }
    }
    const { user, lastServerSeq, lastSyncedAt, pendingSince } = saved
    if (!user || typeof user.id !== 'string' || typeof user.email !== 'string' || typeof user.displayName !== 'string') return { ...emptySync }
    return {
      provider: 'supabase', user: { id: user.id, email: user.email, displayName: user.displayName },
      lastServerSeq: Number.isSafeInteger(lastServerSeq) && lastServerSeq >= 0 ? lastServerSeq : 0,
      hasRunawaysCursor: saved.hasRunawaysCursor === true,
      lastSyncedAt: typeof lastSyncedAt === 'string' && Number.isFinite(Date.parse(lastSyncedAt)) ? lastSyncedAt : null,
      pendingSince: typeof pendingSince === 'string' && Number.isFinite(Date.parse(pendingSince)) ? pendingSince : null,
    }
  } catch { return { ...emptySync } }
}
export function saveSyncState(state: SyncState) { localStore()?.setItem(syncKey, JSON.stringify(state)) }

function existing<T extends LedgerEntity>(records: T[], id: string): T {
  const record = records.find(item => item.id === id)
  if (!record) throw new Error('找不到这条记录')
  return record
}

function requireActive(record: LedgerEntity | undefined): void {
  if (record?.deletedAt) throw new Error('这条记录已删除，请先恢复')
}

function changeDeletion<T extends LedgerEntity>(item: T, deleted: boolean): T {
  if ((item.deletedAt !== null) === deleted) return item
  const values = timestamps(item.id, item)
  return { ...item, ...values, deletedAt: deleted ? values.updatedAt : null }
}

type AmountRecord = Pick<OrderRecord, 'id' | 'amountCents' | 'deletedAt'>
function checkTotal(records: AmountRecord[], replacement: AmountRecord) {
  let total = replacement.amountCents
  for (const record of records) {
    if (record.id !== replacement.id && record.deletedAt === null) total = addCents(total, record.amountCents)
  }
}

function buildTemplate({ templates, orderTypes }: LedgerSnapshot, input: TemplateInput, id?: string): OrderTemplate {
  const previous = id ? existing(templates, id) : undefined
  requireActive(previous)
  const type = existing(orderTypes, input.typeId)
  if (previous?.typeId !== type.id) requireActive(type)
  const { typeId, amountCents, title, client, note, status } = input
  const name = input.name.trim()
  if (!name || name.length > 64) throw new RangeError('模板名须为 1 至 64 个字符')
  const sortOrder = input.sortOrder ?? previous?.sortOrder ?? templates.reduce((next, item) => Math.max(next, item.sortOrder + 1), 0)
  const template = { ...timestamps(previous?.id ?? newId(), previous), name, typeId, amountCents, title, client, note, status, sortOrder }
  if (!valid('templates', template)) throw new RangeError('模板字段无效，请检查金额与接单信息')
  return template
}

export function saveTemplate(input: TemplateInput, id?: string) {
  return access(ledger => ({ templates: [buildTemplate(ledger, input, id)] }))
}

export function deleteTemplate(id: string) {
  return access(({ templates }) => ({ templates: [changeDeletion(existing(templates, id), true)] }))
}

export function restoreTemplate(id: string) {
  return access(({ templates }) => ({ templates: [changeDeletion(existing(templates, id), false)] }))
}

export function saveOrder(input: OrderInput, id?: string, templateName?: string): Promise<LedgerSnapshot> {
  return access(ledger => {
    const { orders, orderTypes } = ledger
    const previous = id ? existing(orders, id) : undefined
    requireActive(previous)
    const type = existing(orderTypes, input.typeId)
    if (previous?.typeId !== type.id) requireActive(type)
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new RangeError('收入金额必须大于零且精确到分')
    shiftDateString(input.date, 0)
    if (input.status !== 'paid' && input.status !== 'pending') throw new RangeError('请选择有效的收款状态')
    const order = withExpectedPayDate({ ...input, ...timestamps(previous?.id ?? newId(), previous) }, previous)
    checkTotal(orders, order)
    if (templateName !== undefined) {
      const name = templateName.trim() || (input.title.trim() || type.name).slice(0, 64)
      return { orders: [order], templates: [buildTemplate(ledger, { ...input, name })] }
    }
    return { orders: [order] }
  })
}

export function setOrderStatus(id: string, status: OrderStatus): Promise<LedgerSnapshot> {
  return access(({ orders }) => {
    const order = existing(orders, id)
    requireActive(order)
    return { orders: [{ ...order, ...timestamps(id, order), status }] }
  })
}

export function deleteOrder(id: string): Promise<LedgerSnapshot> {
  return access(({ orders }) => ({ orders: [changeDeletion(existing(orders, id), true)] }))
}

export function restoreOrder(id: string): Promise<LedgerSnapshot> {
  return access(({ orders }) => {
    const order = changeDeletion(existing(orders, id), false)
    checkTotal(orders, order)
    return { orders: [order] }
  })
}

function checkedRunaway({ date, amountCents, typeId, client, note }: RunawayInput, stamps: LedgerEntity, records: RunawayRecord[]): RunawayRecord {
  const record = { ...stamps, date, amountCents, typeId, client, note }
  if (!valid('runaways', record)) throw new RangeError('跑单记录无效，请检查日期、金额与选填信息')
  checkTotal(records, record)
  return record
}

export function saveRunaway(input: RunawayInput, id?: string): Promise<LedgerSnapshot> {
  return access(({ runaways, orderTypes }) => {
    const previous = id ? existing(runaways, id) : undefined
    requireActive(previous)
    if (input.typeId !== null && input.typeId !== previous?.typeId) requireActive(existing(orderTypes, input.typeId))
    return { runaways: [checkedRunaway(input, timestamps(previous?.id ?? newId(), previous), runaways)] }
  })
}

export function deleteRunaway(id: string): Promise<LedgerSnapshot> {
  return access(({ runaways }) => ({ runaways: [changeDeletion(existing(runaways, id), true)] }))
}

export function restoreRunaway(id: string): Promise<LedgerSnapshot> {
  return access(({ runaways }) => {
    const restored = changeDeletion(existing(runaways, id), false)
    checkTotal(runaways, restored)
    return { runaways: [restored] }
  })
}

export async function convertOrderToRunaway(orderId: string, runawayDate: string) {
  // Each store has its own ID namespace. Reusing the order ID makes concurrent
  // offline conversions converge on one loss when both devices synchronize.
  const ledger = await access(({ orders, runaways }) => {
    const order = existing(orders, orderId)
    const previous = runaways.find(item => item.id === orderId)
    if (order.status !== 'pending') throw new Error('仅待收款订单可标为跑单')
    if (order.deletedAt && previous?.deletedAt === null && order.deletedAt === previous.updatedAt) return {}
    requireActive(order)
    if (previous && !previous.deletedAt) throw new Error('这笔订单已有跑单记录')

    const deleted = changeDeletion(order, true)
    const stamps = timestamps(orderId, previous)
    const updatedAt = deleted.updatedAt > stamps.updatedAt ? deleted.updatedAt : stamps.updatedAt
    const runaway = checkedRunaway({
      date: runawayDate, amountCents: order.amountCents, typeId: order.typeId,
      client: order.client, note: [order.title, order.note].filter(Boolean).join('\n'),
    }, { ...stamps, updatedAt, deletedAt: null }, runaways)
    return { orders: [{ ...deleted, updatedAt, deletedAt: updatedAt }], runaways: [runaway] }
  })
  return { ledger, runaway: existing(ledger.runaways, orderId) }
}

export function undoConvertOrderToRunaway(orderId: string, runawayId: string): Promise<LedgerSnapshot> {
  return access(({ orders, runaways }) => {
    const order = existing(orders, orderId), runaway = existing(runaways, runawayId)
    if (orderId !== runawayId) throw new Error('跑单记录与订单不匹配')
    if (!order.deletedAt && runaway.deletedAt) return {}
    if (order.status !== 'pending' || !order.deletedAt || runaway.deletedAt || order.deletedAt !== runaway.updatedAt) {
      throw new Error('记录已变更，无法撤销此次跑单')
    }
    const restored = changeDeletion(order, false)
    checkTotal(orders, restored)
    return { orders: [restored], runaways: [changeDeletion(runaway, true)] }
  })
}

export function saveOrderType(input: TypeInput, id?: string): Promise<LedgerSnapshot> {
  return access(({ orderTypes }) => {
    const previous = id ? existing(orderTypes, id) : undefined
    requireActive(previous)
    const name = input.name.trim()
    if (!name) throw new RangeError('请输入接单类型名称')
    if (!/^#[0-9a-f]{6}$/i.test(input.color)) throw new RangeError('请选择有效的主题色')
    const sortOrder = input.sortOrder ?? previous?.sortOrder ?? orderTypes.reduce((max, type) => Math.max(max, type.sortOrder + 1), 0)
    if (!Number.isSafeInteger(sortOrder) || sortOrder < 0) throw new RangeError('排序位置必须为非负整数')
    const saved = { ...input, name, sortOrder, ...timestamps(previous?.id ?? newId(), previous) }
    if (input.sortOrder === undefined) return { orderTypes: [saved] }
    const visible = ensureTypeOrder(orderTypes).filter(item => item.id !== saved.id)
    visible.splice(Math.min(sortOrder, visible.length), 0, saved)
    const changed: OrderType[] = []
    visible.forEach((item, position) => {
      if (item.id === saved.id) changed.push({ ...saved, sortOrder: position })
      else if (item.sortOrder !== position) changed.push({ ...item, ...timestamps(item.id, item), sortOrder: position })
    })
    return { orderTypes: changed }
  })
}

export function deleteOrderType(id: string): Promise<LedgerSnapshot> {
  return access(({ orderTypes }) => ({ orderTypes: [changeDeletion(existing(orderTypes, id), true)] }))
}

export function restoreOrderType(id: string): Promise<LedgerSnapshot> {
  return access(({ orderTypes }) => ({ orderTypes: [changeDeletion(existing(orderTypes, id), false)] }))
}

export function saveSettings(patch: SettingsPatch): Promise<LedgerSnapshot> {
  return access(({ settings }) => {
    requireActive(settings)
    if (patch.recentDays !== undefined) getRecentDaysRange(patch.recentDays)
    if (patch.theme !== undefined && !['miku-light', 'miku-dark', 'minimal'].includes(patch.theme)) throw new RangeError('请选择有效主题')
    if (patch.goalCents !== undefined && (!Number.isSafeInteger(patch.goalCents) || patch.goalCents < 0)) throw new RangeError('目标金额必须为非负整数分')
    if (patch.goalScope !== undefined && !['recent', 'month'].includes(patch.goalScope)) throw new RangeError('请选择有效的目标周期')
    return { hasGoal: patch.goalCents !== undefined || patch.goalScope !== undefined,
      settings: { ...timestamps(settings.id, settings), theme: patch.theme ?? settings.theme, recentDays: patch.recentDays ?? settings.recentDays,
      goalCents: patch.goalCents ?? settings.goalCents, goalScope: patch.goalScope ?? settings.goalScope } }
  })
}

export function deleteSettings(): Promise<LedgerSnapshot> {
  return access(({ settings }) => ({ settings: changeDeletion(settings, true) }))
}

export function restoreSettings(): Promise<LedgerSnapshot> {
  return access(({ settings }) => ({ settings: changeDeletion(settings, false) }))
}

export function seedDemoOrders(): Promise<LedgerSnapshot> {
  return access(({ orders, orderTypes }) => {
    if (orders.some(order => order.deletedAt === null)) return {}
    const types = ensureTypeOrder(orderTypes)
    if (!types.length) throw new Error('请先创建一个接单类型')
    const today = getTodayDateString()
    const examples = [
      { type: 0, ago: 0, title: '季度汇报排版', amountCents: 68000, client: '晴空工作室' },
      { type: 1, ago: 1, title: '作品集首页', amountCents: 160000, client: '方格设计' },
      { type: 2, ago: 2, title: '活动主视觉', amountCents: 92000, client: '海岸企划' },
      { type: 0, ago: 4, title: '路演提案精修', amountCents: 45000, client: '晴空工作室' },
      { type: 1, ago: 8, title: '预约页面', amountCents: 125000, client: '南风书店' },
      { type: 2, ago: 12, title: '品牌图标', amountCents: 58000, client: '方格设计' },
    ]
    return { orders: examples.map(({ type, ago, title, amountCents, client }, index) => ({
      ...timestamps(newId()), typeId: types[type % types.length]!.id, date: shiftDateString(today, -ago),
      title, amountCents, client, note: '演示记录', status: index === 1 || index === 5 ? 'pending' : 'paid', expectedPayDate: null,
    })) }
  })
}

function ensureTypeOrder(types: OrderType[]): OrderType[] {
  return types.filter(type => type.deletedAt === null).sort((a, b) => a.sortOrder - b.sortOrder)
}
