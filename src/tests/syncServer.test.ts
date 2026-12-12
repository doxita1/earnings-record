import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { mergeEntityLists } from '../domain/syncMerge'
import type { OrderRecord } from '../domain/types'

const serverModule = '../../server/syncServer.mjs'
const root = fileURLToPath(new URL('../../', import.meta.url))

it('SQLite 同步支持可选跑单集合，旧客户端访问保留云端记录', async () => {
  const hub = await (await import(serverModule)).createSyncServer({ dbPath:':memory:', port:0 })
  const post = (route:string, data:unknown, token = '') => fetch(hub.localUrl + '/api/' + route, {
    method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + token }, body:JSON.stringify(data),
  })
  try {
    const { token } = await (await post('auth/register', { username:'loss-log', password:'password' })).json()
    const changes = { orders:[], orderTypes:[], templates:[], settings:[] }
    const sync = (runaways?: unknown) => post('sync', { sinceSeq:0, changes:runaways === undefined ? changes : { ...changes, runaways } }, token)
    const stamp = '2026-12-12T10:00:00.000Z'
    const loss = { id:'unpaid', date:'2026-12-12', amountCents:1, typeId:null, client:'', note:'', createdAt:stamp, updatedAt:stamp, deletedAt:null }
    expect((await (await sync([loss])).json()).changes.runaways).toEqual([loss])
    expect((await (await sync()).json()).changes).toEqual(changes)
    expect((await sync([{ ...loss, amountCents:0 }])).status).toBe(400)
    expect((await sync(null)).status).toBe(400)
    expect((await (await sync([])).json()).changes.runaways).toEqual([loss])
  } finally { await hub.close() }
})

it('两个设备读写预计日并兼容 v1.1 客户端，缺失与显式清空分别处理', async () => {
  const hub = await (await import(serverModule)).createSyncServer({dbPath:':memory:',port:0})
  const post = async (route:string, body:unknown, token = '') => {
    const res = await fetch(hub.localUrl + '/api/' + route, {method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)})
    return {status:res.status, data:await res.json()}
  }
  const credentials = {username:'weekly',password:'password'}
  const sync = (token:string, orders:unknown[], legacy = false, sinceSeq = 0) => post('sync', {
    ...(legacy ? {} : {syncVersion:3}), sinceSeq, changes:{orders,settings:[],templates:[],orderTypes:[]},
  },token)
  const time = (day:number) => new Date(Date.UTC(2024,1,day)).toISOString()
  const old = {id:'week', date:'2024-02-29', status:'pending',typeId:'type-ppt',amountCents:55000,
    title:'精修',note:'',client:'',createdAt:time(1),updatedAt:time(1),deletedAt:null}
  try {
    const a = (await post('auth/register',credentials)).data.token
    const b = (await post('auth/login',credentials)).data.token
    await sync(b,[old],true)
    const seeded = (await sync(a,[])).data.changes.orders[0]
    expect(seeded).toEqual({...old,expectedPayDate:null})
    const scheduled = {...seeded,updatedAt:time(2),expectedPayDate:'2024-03-07'}
    const seq = (await sync(a,[scheduled])).data.serverSeq
    const legacyView = (await sync(b,[],true)).data.changes.orders[0]
    expect(legacyView).not.toHaveProperty('expectedPayDate')
    await sync(b,[{...legacyView,updatedAt:time(3),title:'新标题'}],true,seq)
    const received = (await sync(a,[],false,seq)).data.changes.orders[0]
    expect(received).toEqual({...scheduled,updatedAt:time(3),title:'新标题'})
    expect((await sync(b,[{...received,expectedPayDate:'2024-02-30'}])).status).toBe(400)
    await sync(b,[{...received,expectedPayDate:null,updatedAt:time(4)}])
    expect((await sync(a,[])).data.changes.orders[0].expectedPayDate).toBeNull()
  } finally { await hub.close() }
})

it('静态文件、健康检查、预检和编码错误响应都包含安全头', async () => {
  const hub = await (await import(serverModule)).createSyncServer({dbPath:':memory:', port:0, staticDir:path.join(root, 'public')})
  try {
    for (const [method, route, status] of [
      ['GET', '/api/health', 200], ['GET', '/icon.svg', 200], ['OPTIONS', '/api/sync', 204],
      ['GET', '/%E0%A4%A', 400],
    ] as const) {
      const res = await fetch(hub.localUrl + route, {method})
      expect(res.status).toBe(status)
      expect(res.headers.get('X-Frame-Options')).toBe('DENY')
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
      if (route === '/api/health') expect(await res.json()).toMatchObject({ok:true, version:'1.2.0'})
      else if (status === 400) expect(await res.json()).toEqual({error:'请求地址编码无效'})
      else await res.arrayBuffer()
    }
  } finally { await hub.close() }
})

it('四个账号操作清理过期会话，改密换盐、保留当前会话并仅注销自己的其他设备', async () => {
  const scratch = path.join(root, 'test-results')
  mkdirSync(scratch, {recursive:true})
  const dbPath = path.join(scratch, 'auth-' + randomUUID() + '.sqlite')
  const hub = await (await import(serverModule)).createSyncServer({dbPath, port:0})
  const inspection = new DatabaseSync(dbPath)
  const seedExpired = inspection.prepare("INSERT INTO sessions VALUES('expired', ?, '', '2000-01-01T00:00:00.000Z', '2000-02-01T00:00:00.000Z')")
  const findExpired = inspection.prepare("SELECT 1 FROM sessions WHERE token_hash='expired'")
  const post = (route:string, data:unknown, token?:string) => fetch(hub.localUrl + '/api/auth/' + route, {
    method:'POST', headers:{'Content-Type':'application/json', ...(token ? {Authorization:'Bearer ' + token} : {})},
    body:JSON.stringify(data),
  })
  const me = (token:string) => fetch(hub.localUrl + '/api/auth/me', {headers:{Authorization:'Bearer ' + token}})
  const credentials = {username:'two-devices', password:'original'}
  const update = {currentPassword:credentials.password, newPassword:'new-password'}
  try {
    const other = await (await post('register', {username:'other-user', password:'other-secret'})).json()
    seedExpired.run(other.user.id)
    const current = await (await post('register', credentials)).json()
    expect(findExpired.get()).toBeUndefined()
    seedExpired.run(other.user.id)
    const second = await (await post('login', credentials)).json()
    const third = await (await post('login', credentials)).json()
    expect(findExpired.get()).toBeUndefined()

    const passwordRow = inspection.prepare('SELECT password_hash, password_salt FROM users WHERE id=?')
    const previous = passwordRow.get(current.user.id)!
    expect((await post('password', update)).status).toBe(401)
    expect((await post('password', {...update, newPassword:'short'}, current.token)).status).toBe(400)
    const wrong = await post('password', {...update, currentPassword:'incorrect'}, current.token)
    expect(wrong.status).toBe(401)
    expect(await wrong.json()).toEqual({error:'原密码不正确'})
    expect(passwordRow.get(current.user.id)).toEqual(previous)
    expect((await me(second.token)).status).toBe(200)

    seedExpired.run(other.user.id)
    expect((await post('password', update, current.token)).status).toBe(200)
    expect(findExpired.get()).toBeUndefined()
    const changed = passwordRow.get(current.user.id)!
    expect(changed.password_salt).not.toBe(previous.password_salt)
    expect(changed.password_hash).not.toBe(previous.password_hash)
    expect((await me(current.token)).status).toBe(200)
    expect((await me(other.token)).status).toBe(200)
    expect((await me(second.token)).status).toBe(401)
    expect((await me(third.token)).status).toBe(401)
    expect((await post('login', credentials)).status).toBe(401)
    expect((await post('login', {...credentials, password:update.newPassword})).status).toBe(200)

    seedExpired.run(other.user.id)
    expect((await post('logout', {}, current.token)).status).toBe(200)
    expect(findExpired.get()).toBeUndefined()
  } finally {
    inspection.close()
    await hub.close()
    rmSync(dbPath, {force:true})
  }
})

it('真实 SQLite 服务：认证、事务回滚、两台离线设备的增删改和增量收敛', async () => {
  const hub = await (await import(serverModule)).createSyncServer({ dbPath: ':memory:', port: 0 })
  const request = async (route: string, body?: unknown, token?: string) => {
    const response = await fetch(hub.localUrl + '/api/' + route, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
    return { status: response.status, data: await response.json() }
  }
  const credentials = { username: '设备_1', password: 'secret1' }
  const time = (day: number) => new Date(day * 86400000).toISOString()
  const record = (id: string, day: number): OrderRecord => ({ id, amountCents: 123, date: '2026-01-01', expectedPayDate: null, typeId: 'type-ppt', title: id, note: '', client: '', status: 'paid', createdAt: time(1), updatedAt: time(day), deletedAt: null })
  const sync = (token: string, sinceSeq: number, orders: OrderRecord[]) => request('sync', { syncVersion:3,sinceSeq, changes: { orders, settings: [], orderTypes: [] } }, token)
  try {
    const first = await request('auth/register', credentials)
    expect(first.status).toBe(200)
    const tokenA = first.data.token
    expect((await request('auth/login', { ...credentials, password: 'wrong123' })).status).toBe(401)
    const tokenB = (await request('auth/login', credentials)).data.token
    expect(tokenA).not.toBe(tokenB)
    expect((await request('auth/me', undefined, tokenB)).data.user).toEqual(first.data.user)
    const initial = (await sync(tokenA, 0, [record('edit', 1), record('delete', 1)])).data
    expect((await sync(tokenB, 0, [])).data.changes).toEqual(initial.changes)
    expect((await sync(tokenA, initial.serverSeq, [record('partial', 2), { ...record('bad', 2), amountCents: -1 }])).status).toBe(400)
    expect((await sync(tokenA, initial.serverSeq, [])).data.serverSeq).toBe(initial.serverSeq)
    const editedA = [record('added-a', 3), record('edit', 4), { ...record('delete', 4), deletedAt: time(4) }]
    const editedB = [record('added-b', 2), record('edit', 2), record('delete', 2)]
    const responseA = (await sync(tokenA, initial.serverSeq, editedA)).data
    const responseB = (await sync(tokenB, initial.serverSeq, editedB)).data
    expect(responseB.acceptedCount).toBe(1)
    const finalA = mergeEntityLists(editedA, (await sync(tokenA, responseA.serverSeq, [])).data.changes.orders)
    const finalB = mergeEntityLists(editedB, responseB.changes.orders)
    expect(finalA).toEqual(finalB)
    expect(finalA.find(item => item.id === 'delete')?.deletedAt).toBe(time(4))
    expect(finalA).toHaveLength(4)
    expect((await sync(tokenA, responseB.serverSeq, [])).data.changes.orders).toEqual([])
    expect((await request('auth/logout', {}, tokenB)).status).toBe(200)
    expect((await sync(tokenB, 0, [])).status).toBe(401)
    expect((await request('auth/me', undefined, tokenA)).status).toBe(200)
  } finally { await hub.close() }
})
