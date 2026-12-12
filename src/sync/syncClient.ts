import type { User } from '@supabase/supabase-js'
import { applyRemoteChanges, emptySync, loadLedgerForSync, loadSyncState, saveSyncState, type SyncUser } from '../storage/db'
import type { SyncChanges } from '../domain/syncMerge'
import { valid } from '../../server/validation.mjs'
import { supabase } from './supabaseClient'

export const offlineMessage = '当前无法连接云端，本地记账可继续使用，联网后会自动同步'
export class SessionExpiredError extends Error {
  constructor() { super('登录已失效，请重新登录') }
}

function cloudError(cause: unknown, httpStatus?: number): Error {
  const raw = cause as { message?: string; status?: number; code?: string; name?: string } | null
  const detail = [raw?.code, raw?.name, raw?.message].join(' ')
  const status = raw?.status || httpStatus || 0
  if (/invalid login credentials|invalid_credentials/i.test(detail)) return new Error('邮箱或密码错误')
  if (/email not confirmed|email_not_confirmed/i.test(detail)) return new Error('该邮箱尚未验证，请先到邮箱点击确认链接后再登录')
  if (/user already registered|user_already_exists|email_exists/i.test(detail)) return new Error('该邮箱已注册，请直接切换到登录')
  if (/rate.limit|too many requests/i.test(detail) || status === 429) return new Error('操作过于频繁，请稍后再试')
  if (/password should be at least|weak_password/i.test(detail)) return new Error('密码至少需要 6 个字符')
  if (/same_password|different from the old password/i.test(detail)) return new Error('新密码不能与原密码相同')
  if (/email_address_invalid|invalid email/i.test(detail)) return new Error('请输入有效的邮箱地址')
  if (/session_not_found|session_expired|refresh_token_not_found|invalid refresh token|bad_jwt|jwt expired|PGRST30[13]|未登录/i.test(detail) || status === 401) return new SessionExpiredError()
  if (/network|fetch|timed?.?out|timeout|offline|abort|load failed|连接/i.test(detail) || status >= 500 || globalThis.navigator?.onLine === false) return new Error(offlineMessage)
  return new Error('云端请求失败，请稍后再试')
}

// SDK methods usually return an error object but network adapters may also reject.
async function checked<R extends { data: unknown; error: unknown; status?: number }>(request: PromiseLike<R>): Promise<R['data']> {
  let response
  try { response = await request } catch (cause) { throw cloudError(cause) }
  if (response.error) throw cloudError(response.error, response.status)
  return response.data
}

function accountUser(user: User): SyncUser {
  const email = user.email ?? ''
  const nickname = user.user_metadata?.display_name
  return { id: user.id, email, displayName: typeof nickname === 'string' && nickname.trim() ? nickname.trim() : email.split('@')[0] }
}

const known = new Map<string, string>()
let sessionGeneration = 0
export function clearSyncSession() {
  sessionGeneration++
  known.clear()
  saveSyncState({ ...emptySync })
}

export function rememberAuthUser(authUser: User) {
  const user = accountUser(authUser)
  const previous = loadSyncState()
  if (previous.user?.id !== user.id) {
    sessionGeneration++
    known.clear()
    saveSyncState({ ...emptySync, user, pendingSince: new Date().toISOString() })
  } else if (previous.user.email !== user.email || previous.user.displayName !== user.displayName) {
    saveSyncState({ ...previous, user })
  }
  return user
}

export async function loginAccount(email: string, password: string) {
  const data = await checked(supabase.auth.signInWithPassword({ email: email.trim(), password }))
  if (!data.user || !data.session) throw new Error('登录未完成，请重试')
  return { status: 'signed_in' as const, user: rememberAuthUser(data.user) }
}

export async function registerAccount(email: string, password: string, nickname = '') {
  email = email.trim()
  const data = await checked(supabase.auth.signUp({
    email, password, options: { data: { display_name: nickname.trim() || email.split('@')[0] } },
  }))
  if (!data.session) return { status: 'needs_confirmation' as const, email }
  return { status: 'signed_in' as const, user: rememberAuthUser(data.session.user) }
}

export async function resendConfirmationEmail(email: string) {
  await checked(supabase.auth.resend({ type: 'signup', email: email.trim() }))
}

async function signOut(scope: 'local' | 'others') {
  let response
  try { response = await supabase.auth.signOut({ scope }) } catch (cause) { throw cloudError(cause) }
  if (response.error) throw cloudError(response.error)
}

export async function logoutAccount() {
  clearSyncSession()
  // With local scope the SDK removes persisted credentials even when offline revocation fails.
  try { await signOut('local') } catch (cause) {
    if (!(cause instanceof Error && cause.message === offlineMessage)) throw cause
  }
}

export async function changeAccountPassword(email: string, currentPassword: string, newPassword: string) {
  try {
    await checked(supabase.auth.signInWithPassword({ email, password: currentPassword }))
  } catch (cause) {
    if (cause instanceof Error && cause.message === '邮箱或密码错误') throw new Error('原密码不正确')
    throw cause
  }
  await checked(supabase.auth.updateUser({ password: newPassword }))
  try { await signOut('others') } catch (cause) {
    throw new Error('密码已修改，注销其他设备时遇到问题。' + (cause instanceof Error ? cause.message : '请稍后再试'))
  }
}

const stores = ['orderTypes', 'orders', 'templates', 'settings', 'runaways'] as const
const emptyChanges = (): SyncChanges => ({ orderTypes: [], orders: [], templates: [], settings: [], runaways: [] })
const signature = (entity: object) => JSON.stringify(entity, Object.keys(entity).sort())
function withoutGoal(settings: SyncChanges['settings'][number]) {
  const { goalCents, goalScope, ...preferences } = settings
  return preferences
}
const encoder = new TextEncoder()
const maxBatchBytes = 3 * 1024 * 1024 - 256
const maxBatchCount = 500

interface SyncResult { changes: SyncChanges; serverSeq: number; serverTime: string; acceptedCount: number }
function readResult(value: unknown) {
  const result = value as Partial<SyncResult> | null
  const changes = result?.changes
  if (!result || !Number.isSafeInteger(result.serverSeq) || result.serverSeq! < 0 ||
      !Number.isSafeInteger(result.acceptedCount) || result.acceptedCount! < 0 ||
      typeof result.serverTime !== 'string' || !Number.isFinite(Date.parse(result.serverTime)) ||
      !changes || !stores.every(store => (store === 'runaways' && changes[store] === undefined) ||
        (Array.isArray(changes[store]) && changes[store].every(entity => valid(store, entity))))) {
    throw new Error('云端账本数据格式异常，请稍后重试')
  }
  return { ...result as SyncResult, changes: { ...changes, runaways: changes.runaways ?? [] },
    supportsRunaways: changes.runaways !== undefined }
}

export async function performSync() {
  const locks = globalThis.navigator?.locks
  return locks ? locks.request('miku-ledger.cloud-sync', syncLedger) : syncLedger()
}

async function syncLedger() {
  const initialGeneration = sessionGeneration
  const { session } = await checked(supabase.auth.getSession())
  if (sessionGeneration !== initialGeneration) return
  if (!session) return 'no_session' as const
  const accessToken = session.access_token
  rememberAuthUser(session.user)
  const state = loadSyncState()
  const generation = sessionGeneration
  const isCurrent = () => generation === sessionGeneration && loadSyncState().user?.id === session.user.id
  if (globalThis.navigator?.onLine === false) throw new Error(offlineMessage)
  const { snapshot, hasGoal } = await loadLedgerForSync()
  if (!isCurrent()) return
  if (!state.lastServerSeq) known.clear()
  let cursor = state.lastServerSeq, batch = emptyChanges(), bytes = 0, count = 0
  let hasRunawaysCursor = state.hasRunawaysCursor
  let expectedPending = state.pendingSince

  async function rpc(since: number, changes: SyncChanges) {
    // Pin this RPC to the account that owns the snapshot, including during concurrent re-login.
    const request = supabase.rpc('sync_ledger', { p_since_seq: since, p_changes: changes })
      .setHeader('Authorization', 'Bearer ' + accessToken)
      .abortSignal(AbortSignal.timeout(30000))
    return readResult(await checked(request))
  }

  async function exchange(final: boolean) {
    if (!isCurrent()) return false
    let result: ReturnType<typeof readResult>
    try {
      result = await rpc(cursor, batch)
      if (!isCurrent()) return false
      if (cursor > 0) {
        // Old clients could advance the shared cursor past runaway rows they never stored.
        const discoverRunaways = !hasRunawaysCursor && result.supportsRunaways
        // A local edit can lose to a row at or before the cursor, outside this delta.
        const missingWinner = result.acceptedCount < count && stores.some(store => {
          if (store === 'runaways' && !result.supportsRunaways) return false
          const returned = new Set(result.changes[store].map(entity => entity.id))
          return batch[store].some(entity => !returned.has(entity.id) && (known.has(store + ':' + entity.id) || state.pendingSince))
        })
        if (discoverRunaways || missingWinner) result = await rpc(0, emptyChanges())
      }
    } catch (cause) {
      if (!isCurrent()) return false
      if (cause instanceof SessionExpiredError) {
        const latest = await checked(supabase.auth.getSession())
        if (!isCurrent() || (latest.session && latest.session.access_token !== accessToken)) return false
      }
      throw cause
    }
    if (!isCurrent()) return false
    if (stores.some(store => result.changes[store].length)) await applyRemoteChanges(result.changes, isCurrent)
    if (!isCurrent()) return false
    for (const changes of [batch, result.changes]) {
      for (const store of stores) {
        if (store === 'runaways' && !result.supportsRunaways) continue
        for (const entity of changes[store]) known.set(store + ':' + entity.id, signature(entity))
      }
    }
    cursor = result.serverSeq
    hasRunawaysCursor = result.supportsRunaways
    const current = loadSyncState()
    const allStoresSynced = hasRunawaysCursor || snapshot.runaways.length === 0
    const pendingSince = final && allStoresSynced && current.pendingSince === expectedPending ? null : current.pendingSince || result.serverTime
    if (current.pendingSince === expectedPending) expectedPending = pendingSince
    saveSyncState({ ...current, lastServerSeq: cursor, hasRunawaysCursor, lastSyncedAt: result.serverTime, pendingSince })
    batch = emptyChanges()
    bytes = 0
    count = 0
    return true
  }

  // Omitted goal fields preserve a goal created on another device. An explicit zero clears it.
  const local: SyncChanges = { ...snapshot, settings: [hasGoal ? snapshot.settings : withoutGoal(snapshot.settings)] }
  for (const store of stores) {
    for (const entity of local[store]) {
      const serialized = signature(entity)
      const cached = known.get(store + ':' + entity.id)
      if (cached === serialized && (store !== 'runaways' || hasRunawaysCursor)) continue
      if (store === 'settings' && !hasGoal && cached && signature(withoutGoal(JSON.parse(cached))) === serialized) continue
      const size = encoder.encode(serialized).length + 1
      if (size > maxBatchBytes) throw new Error('单条记录过大，请缩短内容后重试同步')
      if ((bytes + size > maxBatchBytes || count >= maxBatchCount) && !await exchange(false)) return
      const entries: Array<SyncChanges[typeof store][number]> = batch[store]
      entries.push(entity)
      bytes += size
      count++
    }
  }
  await exchange(true)
}
