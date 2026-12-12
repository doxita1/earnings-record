import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, statSync, realpathSync, mkdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { wins } from './winner.mjs'
import { text, integer, valid, withGoal, withExpectedPayDate } from './validation.mjs'

const legacyStores = ['orderTypes', 'orders', 'settings']
const now = () => new Date().toISOString()
const digest = value => createHash('sha256').update(value).digest('hex')
const fail = (status, message) => { throw Object.assign(new Error(message), { status }) }
function passwordFields(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') }
}
function matchesPassword(user, password) {
  const candidate = scryptSync(password, user?.password_salt ?? 'unknown', 64)
  return user && timingSafeEqual(candidate, Buffer.from(user.password_hash, 'hex'))
}
async function body(req) {
  const chunks = []; let size = 0
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) fail(415,'需要 JSON 请求')
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    if ((size += chunk.length) > 4*1024*1024) fail(413,'请求过大')
    chunks.push(chunk)
  }
  try { const parsed = JSON.parse(Buffer.concat(chunks)); if (parsed && typeof parsed === 'object') return parsed } catch {}
  fail(400,'无效 JSON')
}
const mime = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2' }
export async function createSyncServer({dbPath, staticDir, host='127.0.0.1', port=3939}) {
  if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath),{recursive:true})
  const db = new DatabaseSync(dbPath)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE COLLATE NOCASE,display_name TEXT,password_hash TEXT,password_salt TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT,device_name TEXT,created_at TEXT,expires_at TEXT);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS sync_entities(user_id TEXT,store_name TEXT,entity_id TEXT,payload_json TEXT,updated_at TEXT,deleted_at TEXT,server_seq INTEGER,PRIMARY KEY(user_id,store_name,entity_id));
    CREATE INDEX IF NOT EXISTS pull ON sync_entities(user_id,server_seq);
    CREATE TABLE IF NOT EXISTS seq_counter(seq INTEGER NOT NULL); INSERT INTO seq_counter SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM seq_counter);`)
  const root = staticDir && existsSync(staticDir) && realpathSync(staticDir)
  const profile = row => ({id:row.id,username:row.username,displayName:row.display_name})
  const attempts = new Map()
  function countAttempt(ip) {
    const minute = Math.floor(Date.now() / 60000)
    if (attempts.get('minute') !== minute) { attempts.clear(); attempts.set('minute', minute) }
    const count = (attempts.get(ip) ?? 0) + 1
    attempts.set(ip, count)
    if (count > 40) fail(429, '尝试过于频繁，请稍后重试')
  }
  const pruneSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?')
  const sessionUser = db.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?')
  function authenticate(tokenHash) {
    const user = tokenHash && sessionUser.get(tokenHash, now())
    if (!user) fail(401, '登录已失效，请重新登录')
    return user
  }
  const server = http.createServer(async (req,res) => {
    const send = (status,data) => {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
    try {
      res.setHeader('Access-Control-Allow-Origin','*'); res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization'); res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS'); res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Referrer-Policy', 'no-referrer')
      if (req.method === 'OPTIONS') {res.writeHead(204);res.end();return}
      let route
      try { route = new URL(req.url, 'http://localhost').pathname }
      catch { fail(400, '请求地址无效') }
      if (!route.startsWith('/api/')) {
        let decoded
        try { decoded = decodeURIComponent(route) }
        catch { fail(400, '请求地址编码无效') }
        if (!root || req.method !== 'GET') fail(404,'未找到资源')
        let file = path.resolve(root, '.' + decoded)
        const inside = filename => {const rel=path.relative(root,filename);return !rel.startsWith('..') && !path.isAbsolute(rel)}
        if (!inside(file)) fail(403,'禁止访问')
        if (!existsSync(file) || !statSync(file).isFile()) {if (path.extname(file)) fail(404,'未找到资源');file=path.join(root,'index.html')}
        if (!existsSync(file) || !inside(realpathSync(file))) fail(404,'未找到资源')
        res.setHeader('Content-Type',mime[path.extname(file)] ?? 'application/octet-stream');createReadStream(file).on('error',()=>res.destroy()).pipe(res);return
      }
      res.setHeader('Cache-Control','no-store')
      if (route === '/api/health' && req.method === 'GET') return send(200,{ok:true,service:'miku-ledger-sync',version:'1.2.0',serverTime:now()})
      if (req.method === 'POST' && ['/api/auth/login', '/api/auth/register', '/api/auth/logout', '/api/auth/password'].includes(route)) {
        pruneSessions.run(now())
      }
      if (['/api/auth/login','/api/auth/register'].includes(route) && req.method === 'POST') {
        const {username,password,displayName,deviceName} = await body(req)
        if (!text(username,32) || !/^[\p{Script=Han}A-Za-z0-9_-]{2,32}$/u.test(username) || !text(password,1024) || password.length<6 || (displayName != null && !text(displayName,128))) fail(400,'用户名、密码或昵称格式不正确')
        countAttempt(req.socket.remoteAddress)
        const lookup=db.prepare('SELECT * FROM users WHERE username=?');let user=lookup.get(username)
        if(route.endsWith('register')) {
          if(user) fail(409,'用户名已被使用')
          const { salt, hash } = passwordFields(password)
          db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)').run(randomUUID(),username,displayName?.trim()||username,hash,salt,now(),now());user=lookup.get(username)
        } else if (!matchesPassword(user, password)) fail(401,'用户名或密码错误')
        const token=randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(digest(token),user.id,text(deviceName,128)?deviceName:'',now(),new Date(Date.now()+30*86400000).toISOString());return send(200,{token,user:profile(user)})
      }
      const token=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
      const tokenHash = token && digest(token)
      const signedIn = authenticate(tokenHash)
      if(route==='/api/auth/me' && req.method==='GET') return send(200,{user:profile(signedIn)})
      if(route==='/api/auth/logout' && req.method==='POST'){db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash);return send(200,{ok:true})}
      if (route === '/api/auth/password' && req.method === 'POST') {
        const { currentPassword, newPassword } = await body(req)
        if (!text(newPassword, 1024) || newPassword.length < 6) fail(400, '新密码须为 6 至 1024 个字符')
        countAttempt(req.socket.remoteAddress)
        db.exec('BEGIN IMMEDIATE')
        try {
          const user = authenticate(tokenHash)
          if (!text(currentPassword, 1024) || !matchesPassword(user, currentPassword)) fail(401, '原密码不正确')
          const { salt, hash } = passwordFields(newPassword)
          db.prepare('UPDATE users SET password_hash=?,password_salt=?,updated_at=? WHERE id=?').run(hash, salt, now(), user.id)
          db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, tokenHash)
          db.exec('COMMIT')
        } catch (error) {
          if (db.isTransaction) db.exec('ROLLBACK')
          throw error
        }
        return send(200, {ok:true})
      }
      if(route!=='/api/sync'||req.method!=='POST') fail(404,'未找到接口')
      const {sinceSeq,changes,syncVersion}=await body(req)
      const supportsTemplates = changes != null && Object.hasOwn(changes,'templates')
      const stores = [...legacyStores]
      if (supportsTemplates) stores.push('templates')
      if (changes != null && Object.hasOwn(changes,'runaways')) stores.push('runaways')
      if(!integer(sinceSeq)||!stores.every(store=>Array.isArray(changes?.[store]) && changes[store].every(entity=>valid(store,entity)))) fail(400,'同步记录格式不正确')
      db.exec('BEGIN IMMEDIATE');let acceptedCount=0
      try {
        const user = authenticate(tokenHash)
        const find=db.prepare('SELECT payload_json FROM sync_entities WHERE user_id=? AND store_name=? AND entity_id=?'), next=db.prepare('UPDATE seq_counter SET seq=seq+1 RETURNING seq'), put=db.prepare('INSERT OR REPLACE INTO sync_entities VALUES(?,?,?,?,?,?,?)')
        for(const store of stores) for(const incoming of changes[store]) {
          const row=find.get(user.id,store,incoming.id)
          let current = row && JSON.parse(row.payload_json)
          let entity = incoming
          if (store === 'settings') {
            entity = withGoal(incoming, current)
            if (current) current = withGoal(current)
          } else if (store === 'orders') {
            entity = withExpectedPayDate(incoming, current)
            if (current) current = withExpectedPayDate(current)
          }
          if(!wins(entity, current)) continue
          put.run(user.id,store,entity.id,JSON.stringify(entity),entity.updatedAt,entity.deletedAt,next.get().seq);acceptedCount++
        }
        const serverSeq=db.prepare('SELECT seq FROM seq_counter').get().seq
        const result=Object.fromEntries(stores.map(store=>[store, []]))
        for(const row of db.prepare('SELECT * FROM sync_entities WHERE user_id=? AND server_seq>? ORDER BY server_seq').iterate(user.id,sinceSeq>serverSeq?0:sinceSeq)) {
          if (!stores.includes(row.store_name)) continue
          let value = JSON.parse(row.payload_json)
          if (row.store_name === 'orders') {
            if (syncVersion >= 3) value = withExpectedPayDate(value)
            else delete value.expectedPayDate
          }
          if (row.store_name === 'settings') {
            if (supportsTemplates) value = withGoal(value)
            else { delete value.goalCents; delete value.goalScope }
          }
          result[row.store_name].push(value)
        }
        db.exec('COMMIT');return send(200,{serverSeq,changes:result,acceptedCount,serverTime:now()})
      } catch(error){if(db.isTransaction) db.exec('ROLLBACK');throw error}
    } catch(error){send(error.status??500,{error:error.status?error.message:'服务暂时不可用'})}
  })
  try {await new Promise((resolve,reject)=>server.once('error',reject).listen(port,host,resolve))} catch(error){db.close();throw error}
  port=server.address().port
  const candidates = Object.entries(networkInterfaces()).flatMap(([name,addresses]) => addresses.filter(net => net.family === 'IPv4' && !net.internal).map(net => ({ address:net.address, priority:(/vpn|docker|vmware|vethernet|virtual|tun|tailscale/i.test(name)?4:0) + (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(net.address)?0:1) })))
  const lanUrls = candidates.sort((left,right)=>left.priority-right.priority).map(net=>`http://${net.address}:${port}`)
  return {server,port,localUrl:`http://127.0.0.1:${port}`,lanUrls,close:()=>new Promise(resolve=>{server.close(()=>{db.close();resolve()});server.closeAllConnections()})}
}
