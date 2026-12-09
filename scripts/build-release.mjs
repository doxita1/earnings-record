import { spawnSync } from 'node:child_process'
import {
  accessSync, closeSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs'
import { rename } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'win32') throw new Error('请在 Windows 上生成本机桌面发布包。')
const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const work = path.join(root, 'release-build')
const releases = path.join(root, 'releases')
const latest = path.join(releases, 'latest')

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

// Prepare a complete release before changing the directory a user launches.
const staging = mkdtempSync(path.join(releases, '.staging-'))
const next = path.join(staging, 'next')
const previous = path.join(staging, 'previous')
const versioned = path.join(releases, 'v' + pkg.version)
const busyCodes = new Set(['EBUSY', 'EACCES', 'EPERM'])
function checkPath(file) {
  const relative = path.relative(releases, path.resolve(file))
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw Error('发布目录超出工作区。')
}
for (const dir of [staging, next, previous, latest, versioned]) checkPath(dir)

function inUse(directory) {
  const exe = path.join(directory, 'windows', 'MikuLedger.exe')
  if (!existsSync(exe)) return false
  try {
    // Windows refuses write access to a mapped executable. Do not move its parent.
    closeSync(openSync(exe, 'r+'))
    return false
  } catch (error) {
    if (busyCodes.has(error.code)) return true
    throw error
  }
}

function copyAndroidPackage() {
  const out = path.join(root, 'android/app/build/outputs/apk/debug')
  const metadata = path.join(out, 'output-metadata.json')
  if (!existsSync(metadata)) return false
  const artifact = JSON.parse(readFileSync(metadata, 'utf8')).elements.find(item => item.versionName === pkg.version)
  if (!artifact) return false
  const apk = path.join(out, artifact.outputFile)
  const dist = path.join(root, 'dist')
  // Windows ships bsdtar, which can read ZIP/APK entries without unpacking them to disk.
  const listing = spawnSync('tar', ['-tf', apk], { encoding: 'utf8' })
  if (listing.status !== 0) throw Error('无法读取 Android APK。')
  const prefix = 'assets/public/'
  const names = listing.stdout.split(/\r?\n/).filter(name => name.startsWith(prefix) && !name.endsWith('/')).map(name => name.slice(prefix.length)).sort()
  const expected = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(file => file.isFile())
    .map(file => path.relative(dist, path.join(file.parentPath, file.name)).split(path.sep).join('/')).sort()
  const matches = JSON.stringify(names) === JSON.stringify(expected) && names.every(name => {
    const bytes = spawnSync('tar', ['-xOf', apk, prefix + name], { maxBuffer: 64 * 1024 * 1024 })
    return bytes.status === 0 && readFileSync(path.join(dist, name)).equals(bytes.stdout)
  })
  if (!matches) throw Error('Android APK 中的网页资源与当前构建不一致。请同步 Capacitor 并重新构建 APK。')
  mkdirSync(path.join(next, 'android'))
  copyFileSync(apk, path.join(next, 'android', `MikuLedger-v${pkg.version}-android.apk`))
  return true
}

async function publish(directory) {
  if (existsSync(directory)) {
    if (existsSync(path.join(directory, 'server/data')) || inUse(directory)) return false
    try {
      await rename(directory, previous)
    } catch (error) {
      if (busyCodes.has(error.code)) return false
      throw error
    }
  }
  try {
    await rename(next, directory)
  } catch (error) {
    if (existsSync(previous)) await rename(previous, directory)
    throw error
  }
  return true
}

let published = false
try {
  const windows = path.join(next, 'windows')
  const unpacked = process.arch === 'x64' ? 'win-unpacked' : `win-${process.arch}-unpacked`
  mkdirSync(next)
  cpSync(path.join(work, 'desktop', unpacked), windows, { recursive: true })
  cpSync(path.join(root, 'dist'), path.join(next, 'web-pwa'), { recursive: true })
  accessSync(path.join(windows, 'MikuLedger.exe'))
  accessSync(path.join(windows, 'resources/app.asar'))
  accessSync(path.join(next, 'web-pwa/sw.js'))
  const hasApk = copyAndroidPackage()
  writeFileSync(path.join(next, '启动桌面版.bat'), '@echo off\r\nstart "" "%~dp0windows\\MikuLedger.exe"\r\n')
  const info = [
    `MikuLedger · 接单账本 v${pkg.version}`,
    `构建时间  ${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    `桌面环境  Windows ${process.arch} / Electron ${pkg.devDependencies.electron}`,
    '',
    'Windows：双击“启动桌面版.bat”或打开 windows/MikuLedger.exe。移动时请复制整个 windows 文件夹。',
    hasApk ? `Android：在手机上安装 android/MikuLedger-v${pkg.version}-android.apk。` : 'Android：可从对应版本的 Android 构建获取 APK。',
    '若更换不同签名的调试 APK，请务必先在旧应用导出 JSON 并保存到应用外。换装后从“数据备份”导入，再登录云端。',
    '两端均已内置云端同步。打开“账号与同步”，用相同的邮箱和密码登录即可自动同步，无需填写任何 URL 地址。',
    '首次注册如需邮箱验证，请点击邮件中的确认链接，再回到应用登录。',
    '首次登录会合并本地历史记录。断网可继续记账，联网后自动补传。退出账号后账本保留在本机。',
    '网页版：将 web-pwa 整个目录部署到 HTTPS 静态站点，首次加载后可离线打开。',
  ]
  writeFileSync(path.join(next, 'RELEASE_INFO.txt'), '\uFEFF' + info.join('\r\n') + '\r\n')
  let destination = latest
  published = await publish(latest)
  if (!published) {
    console.log('latest 被占用或包含自托管数据，新版将单独发布。')
    destination = versioned
    published = await publish(versioned)
    if (!published) throw Error(`版本目录也被占用；完整新版本已保留在 ${next}`)
  }
  console.log('发布完成', destination)
} finally {
  // Preserve both copies if a rollback itself failed or both destinations were busy.
  if (published || (!existsSync(previous) && !existsSync(next))) {
    rmSync(staging, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
  }
}
