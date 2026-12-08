import { expect, it } from 'vitest'
import { mergeEntityLists } from '../domain/syncMerge'
import type { OrderRecord } from '../domain/types'

it('真实 SQLite 服务：认证、事务回滚、两台离线设备的增删改和增量收敛', async () => {
  const serverModule = '../../server/syncServer.mjs'
  const hub = await (await import(serverModule)).createSyncServer({ dbPath: ':memory:', port: 0 })
  const request = async (route: string, body?: unknown, token?: string) => {
    const response = await fetch(hub.localUrl + '/api/' + route, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
    return { status: response.status, data: await response.json() }
  }
  const credentials = { username: '设备_1', password: 'secret1' }
  const time = (day: number) => new Date(day * 86400000).toISOString()
  const record = (id: string, day: number): OrderRecord => ({ id, amountCents: 123, date: '2026-01-01', typeId: 'type-ppt', title: id, note: '', client: '', status: 'paid', createdAt: time(1), updatedAt: time(day), deletedAt: null })
  const sync = (token: string, sinceSeq: number, orders: OrderRecord[]) => request('sync', { sinceSeq, changes: { orders, settings: [], orderTypes: [] } }, token)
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
