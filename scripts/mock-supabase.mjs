import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { wins } from '../server/winner.mjs'
import { withExpectedPayDate, withGoal } from '../server/validation.mjs'

// Only the local app origin can leave the interceptor. HTTP, WebSocket and email
// operations for the SDK are served from memory, including when Vite config is overridden.
export function mockSupabase({ now = () => new Date(), requireConfirmation = () => false } = {}) {
  const accounts = new Map()
  const sessions = new Map()
  const sockets = new Map()
  const calls = []
  const errors = []
  const stores = ['orderTypes', 'orders', 'templates', 'settings', 'runaways']

  function issue(account) {
    const issued = Math.floor(now().getTime() / 1000)
    const claims = { sub: account.user.id, role: 'authenticated', aud: 'authenticated',
      session_id: randomUUID(), iat: issued, exp: issued + 3600 }
    const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url')
    const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode(claims), 'ZmFrZQ'].join('.')
    const session = { access_token: token, token_type: 'bearer', expires_in: 3600,
      expires_at: claims.exp, refresh_token: randomUUID(), user: account.user }
    sessions.set(token, { session, account, revoked: false })
    return session
  }

  function exchange(account, { p_since_seq: cursor, p_changes: changes }) {
    assert.ok(Number.isSafeInteger(cursor) && cursor >= 0)
    const before = account.seq
    for (const store of stores) {
      for (const entity of changes[store] ?? []) {
        const key = store + '/' + entity.id
        const previous = account.entities.get(key)
        const current = previous?.payload
        let payload = entity
        if (store === 'settings') payload = withGoal(entity, current)
        if (store === 'orders') payload = withExpectedPayDate(entity, current)
        if (!wins(payload, current)) continue
        const seq = ++account.seq
        account.entities.set(key, { seq, store, payload })
        for (const [socket, channel] of sockets) {
          if (channel.userId !== account.user.id) continue
          socket.send(JSON.stringify([channel.joinRef, null, channel.topic, 'postgres_changes', {
            ids: [1], data: { schema: 'public', table: 'ledger_entities', type: current ? 'UPDATE' : 'INSERT',
              commit_timestamp: now().toISOString(), columns: [], errors: null,
              record: { user_id: account.user.id, store_name: store, entity_id: entity.id, server_seq: seq, payload }, old_record: {} },
          }]))
        }
      }
    }
    const updates = [...account.entities.values()].filter(row => row.seq > (cursor > account.seq ? 0 : cursor))
      .sort((a, b) => a.seq - b.seq)
    return { serverSeq: account.seq, acceptedCount: account.seq - before, serverTime: now().toISOString(),
      changes: Object.fromEntries(stores.map(store => [store, updates.filter(row => row.store === store).map(row => row.payload)])) }
  }

  async function install(context, appUrl) {
    let offline = false
    const app = new URL(appUrl)
    assert.ok(app.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(app.hostname))
    await context.route('**/*', async route => {
      const request = route.request()
      const { pathname, searchParams, origin: target, protocol } = new URL(request.url())
      const auth = pathname.startsWith('/auth/v1/')
      const rpc = pathname === '/rest/v1/rpc/sync_ledger'
      if (!auth && !rpc) {
        if (protocol === app.protocol && target === app.origin) return route.continue()
        errors.push('Unexpected external HTTP path: ' + pathname)
        return route.abort('blockedbyclient')
      }
      if (offline) return route.abort('internetdisconnected')
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, GET, PUT, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' }
      const send = (status, data) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(data) })
      const fail = (status, code, message) => send(status, { code, message })
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      const body = request.postDataJSON() ?? {}
      const grant = searchParams.get('grant_type')
      const scope = searchParams.get('scope')
      const token = request.headers().authorization?.replace(/^Bearer /i, '')
      const current = sessions.get(token)
      const account = accounts.get(body.email)
      calls.push({ pathname, grant, scope, email: body.email ?? current?.account.user.email })
      if (pathname === '/auth/v1/signup') {
        if (account) return fail(422, 'user_already_exists', 'User already registered')
        const user = { id: randomUUID(), email: body.email, aud: 'authenticated', role: 'authenticated',
          created_at: now().toISOString(), app_metadata: { provider: 'email', providers: ['email'] },
          user_metadata: body.data ?? {} }
        const entry = { user, password: body.password, confirmed: !requireConfirmation(body.email), seq: 0, entities: new Map() }
        accounts.set(user.email, entry)
        return send(200, entry.confirmed ? issue(entry) : user)
      }
      if (pathname === '/auth/v1/resend') {
        assert.equal(body.type, 'signup')
        assert.ok(account)
        return send(200, {})
      }
      if (pathname === '/auth/v1/token' && grant === 'password') {
        if (!account || account.password !== body.password) return fail(400, 'invalid_credentials', 'Invalid login credentials')
        if (!account.confirmed) return fail(400, 'email_not_confirmed', 'Email not confirmed')
        return send(200, issue(account))
      }
      if (pathname === '/auth/v1/token' && grant === 'refresh_token') {
        const old = [...sessions.values()].find(entry => entry.session.refresh_token === body.refresh_token)
        if (!old || old.revoked) return fail(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found')
        old.revoked = true
        return send(200, issue(old.account))
      }
      if (!current) return fail(401, 'PGRST301', 'Invalid JWT')
      if (rpc) return send(200, exchange(current.account, body))
      if (pathname === '/auth/v1/user') {
        if (request.method() === 'PUT') current.account.password = body.password
        return send(200, current.account.user)
      }
      if (pathname === '/auth/v1/logout') {
        assert.ok(['local', 'others'].includes(scope))
        for (const entry of sessions.values()) {
          if (entry.account === current.account && (scope === 'local' ? entry === current : entry !== current)) entry.revoked = true
        }
        return send(200, {})
      }
      errors.push('Unexpected Auth request: ' + pathname)
      return fail(404, 'not_found', 'Unknown test endpoint')
    })
    await context.routeWebSocket('**/*', socket => {
      const target = new URL(socket.url())
      if (target.pathname !== '/realtime/v1/websocket') {
        // Vite's development client can request a local HMR socket.
        if (target.protocol === 'ws:' && target.pathname === '/' &&
          ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) return socket.close()
        errors.push('Unexpected WebSocket path: ' + new URL(socket.url()).pathname)
        return socket.close()
      }
      socket.onClose(() => sockets.delete(socket))
      socket.onMessage(raw => {
        const [joinRef, ref, topic, event, payload] = JSON.parse(raw.toString())
        let response = {}
        if (event === 'phx_join') {
          const session = sessions.get(payload.access_token)
          assert.ok(session, 'Realtime must use the signed-in access token')
          const userId = session.account.user.id
          assert.equal(topic, 'realtime:miku-ledger-' + userId)
          const filters = payload.config.postgres_changes
          assert.deepEqual(filters, [{ event: '*', schema: 'public', table: 'ledger_entities', filter: 'user_id=eq.' + userId }])
          sockets.set(socket, { userId, joinRef, topic })
          response = { postgres_changes: [{ ...filters[0], id: 1 }] }
        } else if (event === 'phx_leave') sockets.delete(socket)
        socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]))
      })
    })
    return async value => { offline = value; await context.setOffline(value) }
  }
  return { install, calls, errors, confirm(email) { accounts.get(email).confirmed = true },
    subscriptions(email) { return [...sockets.values()].filter(channel => channel.userId === accounts.get(email)?.user.id).length } }
}
