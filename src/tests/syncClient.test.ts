import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { convertOrderToRunaway, deleteRunaway, emptySync, loadLedger, loadSyncState, restoreRunaway, saveOrder, saveRunaway, saveSyncState } from '../storage/db'
import { changeAccountPassword, clearSyncSession, loginAccount, logoutAccount, offlineMessage, performSync, registerAccount, resendConfirmationEmail } from '../sync/syncClient'
import { subscribeToLedger } from '../sync/useSync'
import { auth, deviceStorage, resetCloud, rpc, supabase } from './mockSupabase'

vi.mock('../sync/supabaseClient', () => import('./mockSupabase'))
beforeEach(() => {
  vi.stubGlobal('localStorage', deviceStorage())
  vi.stubGlobal('indexedDB', undefined)
  clearSyncSession()
  resetCloud()
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

const loss = { date:'2026-12-09', amountCents:9876, typeId:null, client:'失联客户', note:'交稿后失联' }
const login = () => loginAccount('studio@example.test', 'password')

it('双端增量同步跑单的创建、修改、软删除和恢复', async () => {
  const a = localStorage, b = deviceStorage()
  await login()
  const [created] = (await saveRunaway(loss)).runaways
  await performSync()
  vi.stubGlobal('localStorage', b)
  await login()
  await performSync()
  expect((await loadLedger()).runaways).toEqual([created])
  const [edited] = (await saveRunaway({ ...loss, amountCents:23, note:'补记', typeId:'type-ppt' }, created.id)).runaways
  await performSync()
  vi.stubGlobal('localStorage', a)
  await performSync()
  expect((await loadLedger()).runaways).toEqual([edited])
  const [deleted] = (await deleteRunaway(created.id)).runaways
  await performSync()
  vi.stubGlobal('localStorage', b)
  await performSync()
  expect((await loadLedger()).runaways).toEqual([deleted])
  const [restored] = (await restoreRunaway(created.id)).runaways
  await performSync()
  vi.stubGlobal('localStorage', a)
  await performSync()
  expect((await loadLedger()).runaways).toEqual([restored])
  expect((await loadLedger()).orders).toEqual([])
})

it('保留旧服务端忽略的本地跑单，其他数据可同步，服务端升级后再次上传', async () => {
  await login()
  const [order] = (await saveOrder({ ...loss, typeId:'type-ppt', status:'pending', title:'交付' })).orders
  const { runaway:created } = await convertOrderToRunaway(order.id, loss.date)
  const normal = rpc.getMockImplementation()!
  rpc.mockImplementationOnce((name, args) => ({
    setHeader: (key, value) => ({ abortSignal: async signal => {
      const legacy = { ...args, p_changes:{ ...args.p_changes, runaways:[] } }
      const reply = await normal(name, legacy).setHeader(key, value).abortSignal(signal)
      Reflect.deleteProperty(reply.data.changes, 'runaways')
      return reply
    } }),
  }))
  await performSync()
  expect((await loadLedger()).runaways).toEqual([created])
  expect((await loadLedger()).orders[0].deletedAt).toBeTruthy()
  expect(loadSyncState().lastServerSeq).toBeGreaterThan(0)
  expect(loadSyncState().pendingSince).toBeTruthy()
  expect(loadSyncState().hasRunawaysCursor).toBe(false)
  rpc.mockClear()
  await performSync()
  expect(rpc.mock.calls[0][1].p_changes.runaways).toEqual([created])
  expect(loadSyncState()).toMatchObject({ pendingSince:null, hasRunawaysCursor:true })
  vi.stubGlobal('localStorage', deviceStorage())
  await login()
  await performSync()
  const pulled = await loadLedger()
  expect(pulled.runaways).toEqual([created])
  expect(pulled.orders[0].deletedAt).toBeTruthy()
})

it('升级客户端可以补拉旧游标已越过的云端跑单', async () => {
  await login()
  const [created] = (await saveRunaway(loss)).runaways
  await performSync()
  const state = loadSyncState()
  vi.stubGlobal('localStorage', deviceStorage())
  await login()
  saveSyncState({ ...state, hasRunawaysCursor:false })
  expect((await loadLedger()).runaways).toEqual([])
  rpc.mockClear()
  await performSync()
  expect(rpc.mock.calls.map(([,args]) => args.p_since_seq)).toEqual([state.lastServerSeq, 0])
  expect((await loadLedger()).runaways).toEqual([created])
  await performSync()
  expect(rpc.mock.calls.at(-1)?.[1].p_since_seq).toBe(state.lastServerSeq)
})

it.each([
  ['Invalid login credentials', '邮箱或密码错误'],
  ['Email not confirmed', '该邮箱尚未验证，请先到邮箱点击确认链接后再登录'],
  ['User already registered', '该邮箱已注册，请直接切换到登录'],
  ['Email rate limit exceeded', '操作过于频繁，请稍后再试'],
  ['Too many requests', '操作过于频繁，请稍后再试'],
  ['Password should be at least 6 characters', '密码至少需要 6 个字符'],
  ['TypeError: Failed to fetch', offlineMessage],
  ['request timed out', offlineMessage],
])('Supabase %s 返回中文操作提示', async (message, expected) => {
  auth.signInWithPassword.mockResolvedValueOnce({ data:{ user:null, session:null }, error:{ message } })
  await expect(loginAccount('studio@example.test','password')).rejects.toThrow(expected)
})

it('注册有 session 立即登录，无 session 等待验证，可重发邮件，昵称可选', async () => {
  auth.signUp.mockResolvedValueOnce({ data:{ session:null, user:null }, error:null })
  const email = 'check@example.test'
  expect(await registerAccount(' ' + email, 'password', '  ')).toEqual({ status:'needs_confirmation',email })
  expect(auth.signUp).toHaveBeenCalledWith({ email,password:'password', options:{ data:{ display_name:'check' } } })
  expect(loadSyncState().user).toBeNull()
  await resendConfirmationEmail(email)
  expect(auth.resend).toHaveBeenCalledWith({ type:'signup', email })
  expect(await registerAccount(email, 'password', ' 工作室 ')).toMatchObject({ status:'signed_in',user:{ displayName:'工作室' } })
  expect(auth.signUp).toHaveBeenLastCalledWith({ email,password:'password',options:{ data:{ display_name:'工作室' } } })
})

it('检查原密码后才更新并注销其他设备，本机可继续同步；主动退出保留账本', async () => {
  const email = 'studio@example.test'
  await loginAccount(email,'password')
  auth.signInWithPassword.mockResolvedValueOnce({ data:{ user:null, session:null }, error:{ message:'Invalid login credentials' } })
  await expect(changeAccountPassword(email,'wrong','new-secret')).rejects.toThrow('原密码不正确')
  expect(auth.updateUser).not.toHaveBeenCalled()
  await changeAccountPassword(email,'password','new-secret')
  expect(auth.signInWithPassword).toHaveBeenLastCalledWith({ email,password:'password' })
  expect(auth.updateUser).toHaveBeenCalledWith({ password:'new-secret' })
  expect(auth.signOut).toHaveBeenCalledWith({ scope:'others' })
  const ledger = await saveOrder({ typeId:'type-ppt',client:'',note:'',title:'报告',amountCents:1500,date:'2026-12-09',status:'pending' })
  await performSync()
  expect(loadSyncState()).toMatchObject({ lastServerSeq:5, pendingSince:null })
  await logoutAccount()
  expect(auth.signOut).toHaveBeenLastCalledWith({ scope:'local' })
  await performSync()
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(loadSyncState()).toMatchObject({ user:null, lastServerSeq:0 })
  expect(await loadLedger()).toEqual(ledger)
})

it('Realtime 按账号过滤，同一批消息防抖一次，取消订阅清除尚未执行的拉取', () => {
  vi.useFakeTimers()
  const subscribed = { subscribe: vi.fn().mockReturnThis() }
  const channel = { on: vi.fn(() => subscribed) }
  supabase.channel.mockReturnValue(channel)
  const sync = vi.fn()
  const stop = subscribeToLedger('account-id', sync)
  expect(supabase.channel).toHaveBeenCalledWith('miku-ledger-account-id')
  expect(channel.on).toHaveBeenCalledWith('postgres_changes', {
    event:'*', schema:'public', table:'ledger_entities', filter:'user_id=eq.account-id',
  }, expect.any(Function))
  const notify = vi.mocked(channel.on).mock.calls[0] as unknown as [string,object,() => void]
  subscribed.subscribe.mock.calls[0][0]('SUBSCRIBED')
  notify[2]()
  vi.advanceTimersByTime(400)
  notify[2]()
  vi.advanceTimersByTime(599)
  expect(sync).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(sync).toHaveBeenCalledTimes(1)
  notify[2]()
  stop()
  vi.advanceTimersByTime(600)
  expect(sync).toHaveBeenCalledTimes(1)
  expect(supabase.removeChannel).toHaveBeenCalledWith(subscribed)
})

it('批次保持大小上限，断点重试后清除待同步标志', async () => {
  await loginAccount('studio@example.test','password')
  const base = await saveOrder({ typeId:'type-ppt',client:'',note:'',title:'项目',amountCents:1000,date:'2026-12-09',status:'paid' })
  const storage = deviceStorage()
  storage.setItem('miku-ledger.local.v1',JSON.stringify({ ...base,orders:Array.from({ length:501 },(_,i) => ({ ...base.orders[0], id:'bulk-'+i })) }))
  vi.stubGlobal('localStorage',storage)
  await loginAccount('studio@example.test','password')
  const normal = rpc.getMockImplementation()!
  rpc.mockImplementationOnce(normal).mockImplementationOnce(() => ({
    setHeader: () => ({ abortSignal: () => Promise.reject(new Error('Failed to fetch')) }),
  }))
  await expect(performSync()).rejects.toThrow(offlineMessage)
  expect(loadSyncState().lastServerSeq).toBe(500)
  expect(loadSyncState().pendingSince).toBeTruthy()
  await performSync()
  const sizes = rpc.mock.calls.map(([,args]) => Object.values(args.p_changes).reduce((count,list) => count+list.length,0))
  expect(sizes).toEqual([500,5,5])
  expect(rpc.mock.calls[2][1].p_since_seq).toBe(500)
  expect(loadSyncState().pendingSince).toBeNull()
})

it('本地身份缓存仍在但 SDK 会话为空时不调用 RPC', async () => {
  saveSyncState({ ...emptySync, user:{ id:'old',email:'offline@example.test',displayName:'旧设备' }, lastServerSeq:18 })
  await performSync()
  expect(auth.getSession).toHaveBeenCalledOnce()
  expect(rpc).not.toHaveBeenCalled()
})

it('旧 JWT 返回 401 时不注销已刷新会话，下一次同步继续合并', async () => {
  await loginAccount('studio@example.test', 'password')
  const { data:{ session } } = await auth.getSession()
  auth.getSession.mockResolvedValueOnce({ data:{ session }, error:null })
    .mockResolvedValueOnce({ data:{ session:{ ...session!, access_token:'refreshed-test-token' } }, error:null })
  rpc.mockImplementationOnce(() => ({ setHeader: () => ({
    abortSignal: () => Promise.reject({ message:'JWT expired',status:401 }),
  }) }))
  await performSync()
  expect(loadSyncState().user?.id).toBe('cloud-user')
  expect(auth.signOut).not.toHaveBeenCalled()
  await performSync()
  expect(loadSyncState().lastServerSeq).toBeGreaterThan(0)
})

it('退出期间迟到的 RPC 回包不会写入账本或推进新游标', async () => {
  await loginAccount('studio@example.test','password')
  const local = await loadLedger()
  let resume!: () => void, arrived!: () => void
  const waiting = new Promise<void>(resolve => { resume = resolve })
  const started = new Promise<void>(resolve => { arrived = resolve })
  const normal = rpc.getMockImplementation()!
  rpc.mockImplementationOnce((name,args) => ({ setHeader: (key,value) => ({
    abortSignal: async signal => {
      const result = await normal(name,args).setHeader(key,value).abortSignal(signal)
      result.data.changes.orderTypes = [{ ...local.orderTypes[0], name:'迟到的云记录', updatedAt:new Date().toISOString() }]
      arrived()
      await waiting
      return result
    },
  }) }))
  const inFlight = performSync()
  await started
  await logoutAccount()
  resume()
  await inFlight
  expect(loadSyncState()).toEqual(emptySync)
  expect(await loadLedger()).toEqual(local)
})
