import { applyRemoteChanges, emptySync, loadLedgerForSync, loadSyncState, saveSyncState, type SyncState } from '../storage/db'
import type { IncomingChanges, SyncChanges } from '../domain/syncMerge'

export interface Hub {enabled:boolean; running:boolean; port:number|null; localUrl:string; lanUrls:string[]; error:string}
declare global {interface Window {mikuDesktop?: {getSyncHubInfo():Promise<Hub>;setSyncHubEnabled(enabled:boolean):Promise<Hub>}}}
export function normalizeUrl(value:string) {
  let url:URL
  try {url=new URL(value.trim())} catch {throw new Error('请输入完整的 HTTP 或 HTTPS 地址')}
  if (!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash) throw new Error('服务器地址无效')
  return url.href.replace(/\/$/,'')
}
async function request<T>(server:string, route:string, data?:unknown, token?:string):Promise<T> {
  const res=await fetch(normalizeUrl(server)+'/api/'+route,{method:data===undefined?'GET':'POST',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{...(data!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:data===undefined?undefined:JSON.stringify(data)})
  const result=await res.json();if (!res.ok) throw new Error(result.error || '同步服务不可用');return result
}
export async function checkServerHealth(server:string) {const result=await request<{ok:boolean;service:string}>(server,'health');if (!result.ok||result.service!=='miku-ledger-sync') throw new Error('此地址不是账本同步服务');return result}
export async function defaultServer() {
  const hub=await window.mikuDesktop?.getSyncHubInfo();if(hub?.running)return hub.localUrl
  if (/^https?:$/.test(location.protocol)) {try {await checkServerHealth(location.origin);return location.origin}catch {}}
  return ''
}
type Auth = {user:NonNullable<SyncState['user']>;token:string}
export const registerAccount=(server:string,username:string,password:string,displayName:string)=>request<Auth>(server,'auth/register',{username,password,displayName})
export const loginAccount=(server:string,username:string,password:string)=>request<Auth>(server,'auth/login',{username,password})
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
    const result=await request<{serverSeq:number;changes:IncomingChanges;serverTime:string}>(state.serverUrl,'sync',{sinceSeq:cursor,changes},state.token)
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
