import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'
import {createSyncServer} from './syncServer.mjs'
const home=path.dirname(fileURLToPath(import.meta.url))
const staticDir=process.env.STATIC_DIR || ['../dist','../web-pwa'].map(name=>path.resolve(home,name)).find(dir=>existsSync(path.join(dir,'index.html')))
const service=await createSyncServer({host:process.env.HOST||'0.0.0.0',port:Number(process.env.PORT||3939),dbPath:path.resolve(process.env.DATA_DIR||path.join(home,'data'),'sync-hub.db'),staticDir})
console.log('本机：',service.localUrl,'\n手机（同一局域网）：',service.lanUrls.join('  '))
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>service.close())
