import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  accessSync, copyFileSync, cpSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs'
import { rename } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'win32') throw new Error('请在 Windows 上生成本机桌面发布包。')
const root = fileURLToPath(new URL('../', import.meta.url))
const work = path.join(root, 'release-build')
const releases = path.join(root, 'releases')
const latest = path.join(releases, 'latest')
if (existsSync(path.join(latest, 'server/data'))) throw new Error('检测到发布目录中的独立服务数据库。请停服并将 server/data 备份移出 latest，再重新打包。')
const temp = path.join(work, 'temp')
const electronCache = path.join(work, 'electron-cache')
const builderCache = path.join(work, 'builder-cache')
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
for (const dir of [releases, temp, electronCache, builderCache]) mkdirSync(dir, { recursive: true })
const env = {
  ...process.env,
  TEMP: temp, TMP: temp, TMPDIR: temp,
  electron_config_cache: electronCache,
  ELECTRON_BUILDER_CACHE: builderCache,
  npm_config_cache: path.join(work, 'npm-cache'),
  NO_UPDATE_NOTIFIER: '1',
}

function run(script, ...args) {
  const result = spawnSync(process.execPath, [path.join(root, script), ...args], { cwd: root, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${script} 执行失败（${result.status ?? result.signal}）。`)
}

// Electron 45 在首次运行时解压运行时。借用系统缓存时仅复制当前版本的 ZIP。
if (!existsSync(path.join(root, 'node_modules/electron/dist/electron.exe')) && process.env.LOCALAPPDATA) {
  const shared = path.join(process.env.LOCALAPPDATA, 'electron', 'Cache')
  const zip = `electron-v${pkg.devDependencies.electron}-win32-${process.arch}.zip`
  if (existsSync(shared)) {
    for (const entry of readdirSync(shared, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const source = path.join(shared, entry.name, zip)
      const target = path.join(electronCache, entry.name, zip)
      if (existsSync(source) && !existsSync(target)) {
        mkdirSync(path.dirname(target), { recursive: true })
        copyFileSync(source, target)
      }
    }
  }
}

run('scripts/generate-icons.mjs')
run('node_modules/typescript/bin/tsc', '--noEmit')
run('node_modules/vite/bin/vite.js', 'build')
run('node_modules/electron/install.js')
run('node_modules/electron-builder/cli.js', '--win', 'dir', '--publish', 'never')

// Publish only a complete release. Keep the previous release available on packaging failure.
const staging = mkdtempSync(path.join(releases, '.staging-'))
const previous = path.join(staging, 'previous')
const next = path.join(staging, 'next')
const windows = path.join(next, 'windows')
function assertUnder(directory, child) {
  const relative = path.relative(path.resolve(directory), path.resolve(child))
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('发布目录超出工作区。')
}
assertUnder(root, releases)
assertUnder(releases, staging)
assertUnder(releases, latest)
assertUnder(staging, previous)
const busyCodes = new Set(['EBUSY', 'EACCES', 'EPERM'])
async function moveDirectory(source, destination) {
  assertUnder(releases, source)
  assertUnder(releases, destination)
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(source, destination)
      return
    } catch (error) {
      if (!busyCodes.has(error.code) || attempt >= 6) throw error
      await delay(Math.min(1000, 100 * (attempt + 1)))
    }
  }
}

async function checksum(file) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  return hash.digest('hex')
}

// A directory watcher can forbid renaming latest while allowing file updates. Back up
// that release first, update changed files only, and restore the backup on failure.
async function mirrorContents(source, target) {
  assertUnder(releases, source)
  assertUnder(releases, target)
  const entries = readdirSync(source, { withFileTypes: true })
  const names = new Set(entries.map(entry => entry.name))
  for (const item of entries) {
    const from = path.join(source, item.name)
    const to = path.join(target, item.name)
    const old = existsSync(to) ? lstatSync(to) : undefined
    if (item.isSymbolicLink() || old?.isSymbolicLink()) throw new Error('发布目录中不支持符号链接。')
    if (item.isDirectory()) {
      if (old && !old.isDirectory()) rmSync(to)
      mkdirSync(to, { recursive: true })
      await mirrorContents(from, to)
    } else {
      if (old?.isFile() && old.size === lstatSync(from).size && await checksum(from) === await checksum(to)) continue
      if (old?.isDirectory()) rmSync(to, { recursive: true, maxRetries: 5 })
      copyFileSync(from, to)
    }
  }
  for (const name of readdirSync(target)) {
    if (!names.has(name)) rmSync(path.join(target, name), { recursive: true, force: true, maxRetries: 5 })
  }
}

async function publishDirectory() {
  try {
    await moveDirectory(next, latest)
  } catch (error) {
    // Windows virus scanners may keep a handle on a newly copied EXE without delete sharing.
    // Copying remains possible in that case. Never merge into another existing release.
    if (!busyCodes.has(error.code) || existsSync(latest)) throw error
    mkdirSync(latest)
    try {
      for (const item of readdirSync(next)) {
        cpSync(path.join(next, item), path.join(latest, item), { recursive: true, errorOnExist: true, force: false })
      }
    } catch (copyError) {
      rmSync(latest, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
      throw copyError
    }
  }
}
let preservePrevious = false
let updateInPlace = false
try {
  mkdirSync(next)
  const unpacked = process.arch === 'x64' ? 'win-unpacked' : `win-${process.arch}-unpacked`
  cpSync(path.join(work, 'desktop', unpacked), windows, { recursive: true })
  cpSync(path.join(root, 'dist'), path.join(next, 'web-pwa'), { recursive: true })
  accessSync(path.join(windows, 'MikuLedger.exe'))
  accessSync(path.join(windows, 'resources', 'app.asar'))
  accessSync(path.join(next, 'web-pwa', 'sw.js'))
  mkdirSync(path.join(next,'server'))
  for(const name of ['syncServer.mjs','winner.mjs','validation.mjs','index.mjs','Dockerfile','README.md']) copyFileSync(path.join(root,'server',name),path.join(next,'server',name))
  writeFileSync(path.join(next,'server','docker-compose.yml'),readFileSync(path.join(root,'docker-compose.yml'),'utf8').replace('build: ./server','build: .').replace('./dist','../web-pwa'))
  writeFileSync(path.join(next,'启动手机同步服务.bat'),'@echo off\r\nif not defined DATA_DIR set "DATA_DIR=%~dp0..\\miku-sync-data"\r\nnode "%~dp0server\\index.mjs"\r\npause\r\n')
  writeFileSync(path.join(next, '启动桌面版.bat'), '@echo off\r\nstart "" "%~dp0windows\\MikuLedger.exe"\r\n')
  const info = [
    `MikuLedger · 接单账本 v${pkg.version}`,
    `构建时间  ${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    `桌面环境  Windows ${process.arch} / Electron ${pkg.devDependencies.electron}`,
    '',
    'Windows 桌面版',
    '双击“启动桌面版.bat”或进入 windows 双击 MikuLedger.exe。请保留 windows 整个目录。',
    '',
    '手机与网页版',
    '打开桌面侧栏“账号与同步”，手机连同一 Wi-Fi 扫码，登录同一中心的同一账号。',
    '独立服务：安装 Node.js 24，关闭占用相同端口的内置中心，然后双击“启动手机同步服务.bat”。独立服务有自己的数据库。',
    '公网部署参见 server/README.md；安卓 APK 请从 GitHub Actions 的 MikuLedger-android-debug.apk Artifact 或 v* Release 下载。',
    '将 web-pwa 整个目录托管到 HTTPS 静态站点（本机可使用 localhost）。',
    '首次联网打开后即可离线使用。在支持的手机浏览器中可选择“添加到主屏幕”。',
    '',
    '本地数据保存在当前桌面用户或浏览器中。首次使用会预置三个接单类型，可在首页体验演示数据。',
  ]
  writeFileSync(path.join(next, 'RELEASE_INFO.txt'), '\uFEFF' + info.join('\r\n') + '\r\n')
  if (existsSync(latest)) {
    try {
      await moveDirectory(latest, previous)
    } catch (error) {
      if (!busyCodes.has(error.code) || existsSync(previous)) throw error
      cpSync(latest, previous, { recursive: true, verbatimSymlinks: true })
      updateInPlace = true
    }
    preservePrevious = true
  }
  try {
    if (updateInPlace) await mirrorContents(next, latest)
    else await publishDirectory()
  } catch (error) {
    if (updateInPlace) await mirrorContents(previous, latest)
    else if (preservePrevious) await moveDirectory(previous, latest)
    preservePrevious = false
    throw error
  }
  preservePrevious = false
  console.log('发布完成', latest)
} finally {
  if (!preservePrevious) rmSync(staging, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
}
