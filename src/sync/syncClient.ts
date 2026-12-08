import { applyRemoteChanges, emptySync, loadLedgerForSync, loadSyncState, saveSyncState, type SyncState } from '../storage/db'
import type { IncomingChanges, SyncChanges } from '../domain/syncMerge'

export interface Hub {enabled:boolean; running:boolean; port:number|null; localUrl:string; lanUrls:string[]; error:string}
declare global {interface Window {mikuDesktop?: {getSyncHubInfo():Promise<Hub>;setSyncHubEnabled(enabled:boolean):Promise<Hub>}}}
export function normalizeUrl(value:string) {
  let url:URL
  try {url=new URL(value.trim())} catch {throw new Error('请输入完整的服务器地址，以 http:// 或 https:// 开头。')}
  if (!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash) throw new Error('请填写 HTTP 或 HTTPS 服务器地址，移除其中的账号、密码、查询参数和片段。')
  return url.href.replace(/\/$/,'')
}
const wrongService = '此地址不是账本同步服务，请检查服务器地址和端口。'
export class SessionExpiredError extends Error {}

async function request<T>(server:string, route:string, data?:unknown, token?:string):Promise<T> {
  const url = normalizeUrl(server) + '/api/' + route
  let res: Response, result
  try {
    res = await fetch(url, {
      method: data === undefined ? 'GET' : 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? {Authorization: 'Bearer ' + token} : {}) },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
    if (res.status < 500) result = await res.json()
  } catch (cause) {
    if (cause instanceof SyntaxError) throw new Error(wrongService)
    throw new Error('无法连接同步服务器，请检查网络、服务器地址及端口。本地记账可继续使用。')
  }
  if (res.status >= 500) throw new Error('同步服务暂时不可用，请稍后重试。本地记账可继续使用。')
  if (result === null || typeof result !== 'object' || Array.isArray(result)) throw new Error(wrongService)
  if (!res.ok) {
    if (res.status === 401) {
      if (route === 'auth/login') throw new Error('用户名或密码错误')
      if (route === 'auth/password' && result.error === '原密码不正确') throw new Error('原密码不正确')
      if (result.error === '登录已失效，请重新登录') throw new SessionExpiredError('登录已失效，请重新登录')
      throw new Error('同步服务拒绝了请求，请检查服务器地址及登录信息。')
    }
    if (res.status === 409 && route === 'auth/register') throw new Error('用户名已被使用')
    if (res.status === 429) throw new Error('尝试过于频繁，请稍后重试')
    if (res.status === 400 && route === 'auth/password') throw new Error('新密码须为 6 至 1024 个字符')
    if (res.status === 400 && ['auth/login', 'auth/register'].includes(route)) throw new Error('请检查用户名和密码格式，密码至少 6 位。')
    if (res.status === 404 && route === 'auth/password') throw new Error('请将同步服务升级至 v1.1.0 或更新版本后修改密码。')
    throw new Error('同步请求失败，请检查服务器地址及服务状态。本地记账可继续使用。')
  }
  return result as T
}
export async function checkServerHealth(server:string) {const result=await request<{ok:boolean;service:string}>(server,'health');if (!result.ok||result.service!=='miku-ledger-sync') throw new Error(wrongService);return result}
export async function defaultServer() {
  const hub=await window.mikuDesktop?.getSyncHubInfo();if(hub?.running)return hub.localUrl
  if (/^https?:$/.test(location.protocol)) {try {await checkServerHealth(location.origin);return location.origin}catch {}}
  return ''
}
type Auth = {user:NonNullable<SyncState['user']>;token:string}
async function authenticate(server:string, route:string, credentials:object) {
  const auth = await request<Auth>(server, route, credentials)
  if (typeof auth.token !== 'string' || !/^[0-9a-f]{64}$/.test(auth.token) ||
      typeof auth.user?.id !== 'string' || typeof auth.user.username !== 'string' || typeof auth.user.displayName !== 'string') {
    throw new Error(wrongService)
  }
  return auth
}
export const registerAccount=(server:string,username:string,password:string,displayName:string)=>authenticate(server,'auth/register',{username,password,displayName})
export const loginAccount=(server:string,username:string,password:string)=>authenticate(server,'auth/login',{username,password})
export async function changeAccountPassword(state:SyncState, currentPassword:string, newPassword:string) {
  const result = await request<{ok:boolean}>(state.serverUrl, 'auth/password', {currentPassword, newPassword}, state.token)
  if (result.ok !== true) throw new Error(wrongService)
}
export const fetchCurrentUser=(state:SyncState)=>request<{user:Auth['user']}>(state.serverUrl,'auth/me',undefined,state.token)
export async function logoutAccount(){const state=loadSyncState();saveSyncState({...emptySync,serverUrl:state.serverUrl});if(state.token) await request(state.serverUrl,'auth/logout',{},state.token).catch(()=>{})}
let previousToken='', known=new Map<string,string>()
export async function performSync() {
  const state=loadSyncState();if(!state.token)return
  const {snapshot:local, hasGoal}=await loadLedgerForSync()
  if(previousToken!==state.token || !state.lastServerSeq){known=new Map();previousToken=state.token}
  const cache=known
  const empty = (): SyncChanges => ({ orders: [], orderTypes: [], templates: [], settings: [] })
  let changes = empty(), bytes = 0, cursor = state.lastServerSeq
  const encoder = new TextEncoder()
  async function exchange(final: boolean) {
    if(loadSyncState().token!==state.token)return false
    const result=await request<{serverSeq:number;changes:IncomingChanges;serverTime:string}>(state.serverUrl,'sync',{sinceSeq:cursor,changes,syncVersion:state.syncVersion},state.token)
    if(loadSyncState().token!==state.token)return false
    if (result.changes.templates === undefined && (hasGoal || local.templates.length)) {
      throw new Error('请将同步服务升级至 v1.0.0 后同步模板与目标')
    }
    await applyRemoteChanges(result.changes)
    if(loadSyncState().token!==state.token)return false
    for(const group of [changes,result.changes]) for(const store of ['orders','orderTypes','templates','settings'] as const) for(const entity of group[store] ?? []) cache.set(store+':'+entity.id,JSON.stringify(entity))
    cursor=result.serverSeq
    saveSyncState({...loadSyncState(),lastServerSeq:cursor,lastSyncedAt:result.serverTime,pendingSince:final?null:state.pendingSince||result.serverTime})
    changes=empty();bytes=0;return true
  }
  async function collect<Key extends keyof SyncChanges>(store:Key, entities:SyncChanges[Key]) {
    for(const entity of entities){
      const serialized=JSON.stringify(entity)
      if(cache.get(store+':'+entity.id)===serialized)continue
      const size=encoder.encode(serialized).length+1
      if(bytes+size>3*1024*1024 && !(await exchange(false)))return false
      ;(changes[store] as Array<SyncChanges[Key][number]>).push(entity)
      bytes+=size
    }
    return true
  }
  // Do not turn a migrated/default zero into an explicit remote clear.
  const {goalCents, goalScope, ...legacySettings} = local.settings
  if(await collect('orderTypes',local.orderTypes) && await collect('orders',local.orders) && await collect('templates',local.templates) && await collect('settings',[hasGoal ? local.settings : legacySettings]))await exchange(true)
}
