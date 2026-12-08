import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, statSync, realpathSync, mkdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { wins } from './winner.mjs'

const stores = ['orderTypes', 'orders', 'settings']
const now = () => new Date().toISOString()
const digest = value => createHash('sha256').update(value).digest('hex')
const fail = (status, message) => { throw Object.assign(new Error(message), { status }) }
const text = (value, limit) => typeof value === 'string' && value.length <= limit
const iso = value => text(value, 24) && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
const integer = value => Number.isSafeInteger(value) && value >= 0
const id = value => text(value, 128) && /^[\w-]+$/.test(value)
const fields = { orderTypes: ['name','icon','color','sortOrder'], orders: ['typeId','amountCents','date','title','note','client','status'], settings: ['theme','recentDays'] }
function valid(store, entity) {
  if (!entity || !id(entity.id) || !iso(entity.updatedAt) || !iso(entity.createdAt) || !(entity.deletedAt === null || iso(entity.deletedAt))) return false
  if (Object.keys(entity).some(key => !['id','createdAt','updatedAt','deletedAt',...fields[store]].includes(key))) return false
  if (store === 'settings') return entity.id === 'preferences' && ['miku-light','miku-dark','minimal'].includes(entity.theme) && integer(entity.recentDays) && entity.recentDays > 0
  if (store === 'orderTypes') return text(entity.name, 4096) && entity.name.trim() && text(entity.icon,128) && typeof entity.color === 'string' && /^#[\da-f]{6}$/i.test(entity.color) && integer(entity.sortOrder)
  return id(entity.typeId) && integer(entity.amountCents) && entity.amountCents > 0 && text(entity.date,10) && !entity.date.startsWith('0000') && iso(entity.date+'T00:00:00.000Z') && ['pending','paid'].includes(entity.status) && ['title','note','client'].every(key => text(entity[key], 65536))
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
    CREATE TABLE IF NOT EXISTS sync_entities(user_id TEXT,store_name TEXT,entity_id TEXT,payload_json TEXT,updated_at TEXT,deleted_at TEXT,server_seq INTEGER,PRIMARY KEY(user_id,store_name,entity_id));
    CREATE INDEX IF NOT EXISTS pull ON sync_entities(user_id,server_seq);
    CREATE TABLE IF NOT EXISTS seq_counter(seq INTEGER NOT NULL); INSERT INTO seq_counter SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM seq_counter);`)
  const root = staticDir && existsSync(staticDir) && realpathSync(staticDir)
  const profile = row => ({id:row.id,username:row.username,displayName:row.display_name})
  const attempts = new Map()
  const server = http.createServer(async (req,res) => {
    const send = (status,data) => {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
    try {
      res.setHeader('Access-Control-Allow-Origin','*'); res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization'); res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS'); res.setHeader('X-Content-Type-Options','nosniff')
      if (req.method === 'OPTIONS') {res.writeHead(204);res.end();return}
      const route = new URL(req.url,'http://localhost').pathname
      if (!route.startsWith('/api/')) {
        if (!root || req.method !== 'GET') fail(404,'未找到资源')
        let file = path.resolve(root,'.'+decodeURIComponent(route))
        const inside = filename => {const rel=path.relative(root,filename);return !rel.startsWith('..') && !path.isAbsolute(rel)}
        if (!inside(file)) fail(403,'禁止访问')
        if (!existsSync(file) || !statSync(file).isFile()) {if (path.extname(file)) fail(404,'未找到资源');file=path.join(root,'index.html')}
        if (!existsSync(file) || !inside(realpathSync(file))) fail(404,'未找到资源')
        res.setHeader('Content-Type',mime[path.extname(file)] ?? 'application/octet-stream');createReadStream(file).on('error',()=>res.destroy()).pipe(res);return
      }
      res.setHeader('Cache-Control','no-store')
      if (route === '/api/health' && req.method === 'GET') return send(200,{ok:true,service:'miku-ledger-sync',version:'0.2.0',serverTime:now()})
      if (['/api/auth/login','/api/auth/register'].includes(route) && req.method === 'POST') {
        const {username,password,displayName,deviceName} = await body(req)
        if (!text(username,32) || !/^[\p{Script=Han}A-Za-z0-9_-]{2,32}$/u.test(username) || !text(password,1024) || password.length<6 || (displayName != null && !text(displayName,128))) fail(400,'用户名、密码或昵称格式不正确')
        const ip=req.socket.remoteAddress, minute=Math.floor(Date.now()/60000)
        if(attempts.get('minute')!==minute){attempts.clear();attempts.set('minute',minute)}
        attempts.set(ip,(attempts.get(ip)??0)+1);if(attempts.get(ip)>40) fail(429,'尝试过于频繁，请稍后重试')
        const lookup=db.prepare('SELECT * FROM users WHERE username=?');let user=lookup.get(username)
        if(route.endsWith('register')) {
          if(user) fail(409,'用户名已被使用')
          const salt=randomBytes(16).toString('hex'); db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)').run(randomUUID(),username,displayName?.trim()||username,scryptSync(password,salt,64).toString('hex'),salt,now(),now());user=lookup.get(username)
        } else {const hash=scryptSync(password,user?.password_salt??'unknown',64);if(!user || !timingSafeEqual(hash,Buffer.from(user.password_hash,'hex'))) fail(401,'用户名或密码错误')}
        const token=randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(digest(token),user.id,text(deviceName,128)?deviceName:'',now(),new Date(Date.now()+30*86400000).toISOString());return send(200,{token,user:profile(user)})
      }
      const token=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
      const user=token && db.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?').get(digest(token),now());if(!user) fail(401,'登录已失效，请重新登录')
      if(route==='/api/auth/me' && req.method==='GET') return send(200,{user:profile(user)})
      if(route==='/api/auth/logout' && req.method==='POST'){db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token));return send(200,{ok:true})}
      if(route!=='/api/sync'||req.method!=='POST') fail(404,'未找到接口')
      const {sinceSeq,changes}=await body(req)
      if(!integer(sinceSeq)||!stores.every(store=>Array.isArray(changes?.[store]) && changes[store].every(entity=>valid(store,entity)))) fail(400,'同步记录格式不正确')
      db.exec('BEGIN IMMEDIATE');let acceptedCount=0
      try {
        const find=db.prepare('SELECT payload_json FROM sync_entities WHERE user_id=? AND store_name=? AND entity_id=?'), next=db.prepare('UPDATE seq_counter SET seq=seq+1 RETURNING seq'), put=db.prepare('INSERT OR REPLACE INTO sync_entities VALUES(?,?,?,?,?,?,?)')
        for(const store of stores) for(const entity of changes[store]) {
          const row=find.get(user.id,store,entity.id);if(!wins(entity,row && JSON.parse(row.payload_json))) continue
          put.run(user.id,store,entity.id,JSON.stringify(entity),entity.updatedAt,entity.deletedAt,next.get().seq);acceptedCount++
        }
        const serverSeq=db.prepare('SELECT seq FROM seq_counter').get().seq, result={orders:[],orderTypes:[],settings:[]}
        for(const row of db.prepare('SELECT * FROM sync_entities WHERE user_id=? AND server_seq>? ORDER BY server_seq').iterate(user.id,sinceSeq>serverSeq?0:sinceSeq)) result[row.store_name].push(JSON.parse(row.payload_json))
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
