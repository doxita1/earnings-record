import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mockSupabase } from './mock-supabase.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const results = path.join(root, 'test-results')
await mkdir(results, { recursive: true })
const scratch = await mkdtemp(path.join(results, 'migration-'))
for (const key of ['TMP', 'TEMP', 'TMPDIR']) process.env[key] = scratch
const { chromium } = await import('playwright')
const { createServer, preview } = await import('vite')

// An archived v0.3.0 web-pwa can be supplied, otherwise rebuild the tagged release.
async function oldBuild() {
  if (process.argv[2]) return path.resolve(process.argv[2])
  const checkout = path.join(scratch, 'v030')
  const archive = path.join(scratch, 'v030.tar')
  await mkdir(checkout)
  execFileSync('git', ['archive', '-o', archive, 'v0.3.0', 'src', 'server', 'public', 'scripts/offline-worker.ts',
    'index.html', 'vite.config.ts', 'package.json'], { cwd: root })
  execFileSync('tar', ['-xf', archive, '-C', checkout])
  execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: checkout })
  return path.join(checkout, 'dist')
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const preferences = database => database.settings.find(record => record.id === 'preferences')

async function backup(page) {
  await button(page, '数据备份').click()
  const received = page.waitForEvent('download')
  await button(page, '导出 JSON 备份').click()
  const data = JSON.parse(await readFile(await (await received).path(), 'utf8'))
  await page.keyboard.press('Escape')
  return data
}

async function restore(page, data) {
  await button(page, '数据备份').click()
  await page.getByLabel('选择 JSON 备份').setInputFiles({
    name: 'MikuLedger-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
}

async function period(page, days) {
  const field = page.getByRole('textbox', { name: '自定义最近天数' })
  await field.fill(String(days))
  await field.press('Enter')
  await page.locator('.hero-label').getByText('最近 ' + days + ' 天', {exact:false}).waitFor()
}

async function addOrder(page, yuan, title, template = false) {
  await page.locator('.hero-add').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('接单金额（元）').fill(yuan)
  await dialog.getByRole('button', { name: /更多信息/ }).click()
  await dialog.getByLabel('简短标题').fill(title)
  if (template) await dialog.getByLabel('存为常用模板').check()
  await button(dialog, '保存记录').click()
  await dialog.waitFor({ state: 'hidden' })
}

// Inspect actual stores, including tombstones and timestamps, independently of application selectors.
async function physicalDatabase(page) {
  return page.evaluate(async () => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const db = await read(indexedDB.open('miku-ledger'))
    try {
      const names = [...db.objectStoreNames]
      const tx = db.transaction(names)
      const stores = Object.fromEntries(await Promise.all(names.map(async name => [name, await read(tx.objectStore(name).getAll())])))
      return { version: db.version, ...stores }
    } finally { db.close() }
  })
}

const workingEnv = { ...process.env, APPDATA: scratch, LOCALAPPDATA: scratch }
const oldDir = await oldBuild()
let server = await preview({ root, configFile: false, build: { outDir: oldDir }, preview: { host: '127.0.0.1', port: 0 } })
const port = server.httpServer.address().port
const url = 'http://127.0.0.1:' + port
let browser
try {
  const executablePath = process.env.MIKU_CHROME_PATH || (!existsSync(chromium.executablePath()) ?
    ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
      .find(file => existsSync(file)) : undefined)
  browser = await chromium.launch({ executablePath, env: workingEnv })
  const errors = []
  const cloud = mockSupabase()
  async function device(date) {
    const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Shanghai',
      viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'reduce' })
    await cloud.install(context, url)
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(8000)
    page.setDefaultNavigationTimeout(60_000)
    await page.clock.setFixedTime(new Date(date))
    await page.goto(url)
    await page.locator('.hero-add').waitFor()
    return page
  }

  const main = await device('2026-06-03T08:00:00Z')
  await button(main, '体验演示数据').click()
  await main.locator('.hero-value').getByText('5,480.00', {exact:false}).waitFor()
  await button(main, '极简素雅').click()
  await period(main, 19)
  await button(main, '接单记录').click()
  await main.getByTitle('删除记录', {exact:true}).first().click()
  await button(main, '收入总览').click()
  await main.getByTitle('编辑设计单', {exact:true}).click()
  await button(main, '删除类型').click()
  await button(main, '确认删除').click()
  const originalFile = await backup(main)
  const before = await physicalDatabase(main)
  assert.equal(before.version, 1)
  assert.equal(originalFile.schemaVersion, 1)
  assert.ok(!('templates' in originalFile) && !('goalScope' in originalFile.settings) && !('goalCents' in originalFile.settings))
  assert.ok(before.orders.some(order => order.deletedAt) && before.orderTypes.some(type => type.deletedAt))
  assert.equal(preferences(before).recentDays, 19)

  const other = await device('2026-06-05T08:00:00Z')
  await restore(other, originalFile)
  await button(other, '初音霓虹').click()
  await period(other, 27)
  await addOrder(other, '148.75', '旧机补录')
  const oldBackup = await backup(other)
  assert.equal(oldBackup.orders.length, before.orders.length + 1)
  await other.context().close()

  await server.close()
  server = await createServer({ root, cacheDir: path.join(scratch, 'vite'), logLevel: 'error', optimizeDeps: { entries: ['index.html'] },
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  await main.clock.setFixedTime(new Date('2026-06-04T08:00:00Z'))
  await main.reload()
  await button(main, '设定阶段目标').waitFor()
  assert.deepEqual(await physicalDatabase(main), { ...before, version: 3, templates: [], runaways: [],
    settings: [{ ...preferences(before), goalScope: 'recent', goalCents: 0 }] })
  await addOrder(main, '339.39', '升级后模板', true)
  await button(main, '设定阶段目标').click()
  await button(main, '¥5,000').click()
  await button(main, '自然月（本月）').click()
  await button(main, '保存目标').click()
  await main.getByRole('dialog').waitFor({ state: 'hidden' })
  const afterWrite = await physicalDatabase(main)
  assert.equal(afterWrite.templates.length, 1)
  assert.equal(afterWrite.templates[0].name, '升级后模板')
  assert.equal(preferences(afterWrite).goalCents, 500000)
  await restore(main, oldBackup)
  const merged = await physicalDatabase(main)
  assert.deepEqual(merged.orderTypes, before.orderTypes)
  assert.deepEqual(merged.templates, afterWrite.templates)
  const byId = rows => new Map(rows.map(record => [record.id, record]))
  const expected = byId([...afterWrite.orders, ...oldBackup.orders.map(record => ({ expectedPayDate: null, ...record }))])
  assert.deepEqual(byId(merged.orders.map(record => ({ expectedPayDate: null, ...record }))), expected)
  assert.equal(merged.orders.length, before.orders.length + 2)
  const expectedSettings = afterWrite.settings.map(record => record.id === 'preferences' ?
    { ...oldBackup.settings, goalScope: 'month', goalCents: 500000 } : record)
  assert.deepEqual(merged.settings, expectedSettings)
  await restore(main, oldBackup)
  await main.reload()
  await main.locator('.hero-add').waitFor()
  assert.deepEqual(await physicalDatabase(main), merged)
  assert.equal(await main.locator('html').getAttribute('data-theme'), 'miku-dark')
  const finalBackup = await backup(main)
  assert.equal(finalBackup.schemaVersion, 2)
  assert.deepEqual(byId(finalBackup.orders), expected)
  assert.deepEqual(byId(finalBackup.orderTypes), byId(merged.orderTypes))
  assert.deepEqual(finalBackup.templates, merged.templates)
  assert.deepEqual(finalBackup.runaways, merged.runaways)
  assert.deepEqual(finalBackup.settings, preferences(merged))
  assert.deepEqual(errors, [])
  assert.deepEqual(cloud.errors, [])
  console.log('真实 v0.3.0 账本升级通过。IndexedDB 原记录、类型、删除标记、时间戳、偏好逐字段一致；升级后订单和模板原子保存；另一台旧版设备的原始备份可重复合并，月目标和模板在刷新、再导出后保持一致。')
} finally {
  await browser?.close()
  await server.close()
}
