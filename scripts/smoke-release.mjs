import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { mockSupabase } from './mock-supabase.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const results = path.join(root, 'test-results')
mkdirSync(results, { recursive: true })
const run = mkdtempSync(path.join(results, 'release-smoke-'))
const temp = path.join(run, 'temp')
mkdirSync(temp)
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp
const { chromium, _electron } = await import('playwright')
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const override = process.argv.find(arg => arg.startsWith('--release='))?.slice('--release='.length)
const release = override ? path.resolve(root, override) : ['latest', 'v' + version]
  .map(name => path.join(root, 'releases', name))
  .find(dir => {
    const info = path.join(dir, 'RELEASE_INFO.txt')
    const page = path.join(dir, 'web-pwa/index.html')
    return existsSync(info) && readFileSync(info, 'utf8').split(/\r?\n/)[0].endsWith(' v' + version) &&
      existsSync(page) && readFileSync(page).equals(readFileSync(path.join(root, 'dist/index.html')))
  })
const childEnv = { ...process.env, APPDATA: path.join(run, 'roaming'), LOCALAPPDATA: path.join(run, 'local') }
mkdirSync(childEnv.APPDATA)
mkdirSync(childEnv.LOCALAPPDATA)

async function verifyPwa(outDir) {
  const server = await preview({
    configFile: false, root, base: '/ledger-qa/', build: { outDir },
    preview: { host: '127.0.0.1', port: 0, open: false },
  })
  let browser
  let serverClosed = false
  try {
    const url = `http://127.0.0.1:${server.httpServer.address().port}/ledger-qa/`
    browser = await chromium.launch({ env: childEnv, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await page.goto(url)
    await page.getByRole('heading', { name: '收入总览' }).waitFor()
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]').href
      const data = await (await fetch(href)).json()
      return { startUrl: new URL(data.start_url, href).href, sizes: data.icons.map(icon => icon.sizes) }
    })
    assert.equal(manifest.startUrl, url)
    assert.deepEqual(manifest.sizes, ['192x192', '512x512'])
    await server.close()
    serverClosed = true
    await context.setOffline(true)
    const response = await page.reload()
    assert.equal(response?.fromServiceWorker(), true)
    await page.getByRole('heading', { name: '收入总览' }).waitFor()
    await page.getByRole('button', { name: '查看PPT单详情' }).click()
    await page.getByRole('heading', { name: 'PPT单', exact: true }).waitFor()
    console.log('PWA 已通过子目录安装资源、断网重载及离线页面切换验证。')
  } finally {
    await browser?.close()
    if (!serverClosed) await server.close()
  }
}

async function verifyDesktop() {
  const profile = path.join(run, 'desktop-profile')
  const cloud = mockSupabase()
  const launch = () => _electron.launch({
    executablePath: path.join(release, 'windows/MikuLedger.exe'),
    cwd: root, env: childEnv, args: ['--user-data-dir=' + profile, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  const visibleWindow = async app => {
    const page = await app.firstWindow()
    await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (!win.isVisible()) await new Promise(resolve => win.once('show', () => resolve()))
    })
    return page
  }
  let app = await launch()
  try {
    const page = await visibleWindow(app)
    const offline = await cloud.install(app.context(), page.url())
    await page.getByRole('heading', { name: '收入总览' }).waitFor()
    assert.equal(await page.title(), 'MikuLedger · 接单账本')
    assert.ok(page.url().startsWith('file:'))
    assert.equal(await app.evaluate(({ app }) => app.getVersion()), version)
    assert.equal(await page.evaluate(() => window.mikuDesktop), undefined)
    assert.equal(existsSync(path.join(release, 'windows/resources/server')), false)
    const listeners = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' }).split(/\r?\n/)
    assert.ok(!listeners.some(line => line.trim().split(/\s+/)[1]?.endsWith(':3939') &&
      line.trim().split(/\s+/).at(-1) === String(app.process().pid)), '发布程序不应监听 3939')
    await offline(true)
    await page.locator('.sync-entry').click()
    const account = page.getByRole('dialog')
    await account.getByRole('button', { name: '登录并同步' }).waitFor()
    assert.deepEqual(await account.locator('input').evaluateAll(inputs => inputs.map(input => input.type)), ['email', 'password'])
    assert.doesNotMatch(await account.innerText(), /服务器|局域网|扫码|测试连接|https?:\/\//i)
    mkdirSync(path.join(root, '.qa-screenshots'), { recursive: true })
    await page.screenshot({ path: path.join(root, '.qa-screenshots/desktop-v1.4-release-login.png'), animations: 'disabled' })
    await account.getByRole('button', { name: '关闭弹窗' }).click()
    const state = await app.evaluate(({ app, BrowserWindow, Menu }) => {
      const win = BrowserWindow.getAllWindows()[0]
      return {
        profile: app.getPath('userData'), bounds: win.getBounds(),
        minSize: win.getMinimumSize(), menuHidden: Menu.getApplicationMenu() === null,
      }
    })
    assert.equal(path.resolve(state.profile), profile)
    assert.deepEqual(state.minSize, [380, 640])
    assert.equal(state.menuHidden, true)
    assert.equal(state.bounds.width, 1280)
    assert.equal(state.bounds.height, 840)
    await page.getByRole('button', { name: '初音霓虹', exact: true }).click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'miku-dark')
    await page.getByRole('region', { name: '全部接单收入' }).getByRole('button', { name: '记一笔' }).click()
    await page.getByLabel('接单金额（元）').fill('73.39')
    await page.getByLabel('存为常用模板').check()
    await page.getByLabel('模板名称').fill('交付尾款')
    await page.getByRole('button', { name: '保存记录' }).click()
    await page.locator('.hero-value').getByText('73.39', { exact: false }).waitFor()
    await page.getByRole('button', {name:'设定阶段目标'}).click()
    await page.getByRole('button', {name:'¥3,000', exact:true}).click()
    await page.getByRole('button', {name:'自然月（本月）'}).click()
    await page.getByRole('button', {name:'保存目标'}).click()
    await page.getByRole('progressbar', {name:'本月目标进度'}).waitFor()
    await page.keyboard.press('r')
    await account.getByLabel('跑单金额（元）').fill('31.27')
    await account.getByLabel('跑单客户/账号').fill('离线跑单验收')
    await account.getByRole('button', { name: '保存跑单' }).click()
    await page.locator('.receivables-preview a').filter({ hasText: '31.27' }).waitFor()
    await offline(false)
    await page.locator('.sync-entry').click()
    await account.getByRole('button', { name: '注册', exact: true }).click()
    await account.getByLabel('邮箱', { exact: true }).fill('desktop-release@example.test')
    await account.getByLabel('密码', { exact: true }).fill('release-password')
    await account.getByLabel('昵称（可选）').fill('发布验收')
    const uploaded = page.waitForResponse(async response => {
      if (!response.url().endsWith('/rest/v1/rpc/sync_ledger') || !response.ok()) return false
      const { changes } = await response.json()
      return changes.orders.some(order => order.amountCents === 7339) &&
        changes.runaways.some(record => record.amountCents === 3127 && record.client === '离线跑单验收') &&
        changes.templates.some(template => template.name === '交付尾款') &&
        changes.settings.some(settings => settings.goalCents === 300000)
    })
    await account.getByRole('button', { name: '注册并同步' }).click()
    await uploaded
    await account.getByText('已同步', { exact: true }).waitFor()
    await account.getByRole('button', { name: '关闭弹窗' }).click()
    const bounds = await app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const { x, y } = screen.getPrimaryDisplay().workArea
      win.setBounds({ x: x + 32, y: y + 40, width: 890, height: 700 })
      return win.getNormalBounds()
    })
    await app.close()
    app = undefined
    const saved = JSON.parse(readFileSync(path.join(profile, 'window-state.json'), 'utf8'))
    assert.deepEqual(saved, { ...bounds, maximized: false })
    app = await launch()
    const reopened = await visibleWindow(app)
    const disconnect = await cloud.install(app.context(), reopened.url())
    await disconnect(true)
    await reopened.locator('.hero-value').getByText('73.39', { exact: false }).waitFor()
    await reopened.locator('.sync-entry').getByText('发布验收', { exact: true }).waitFor()
    assert.equal(await reopened.locator('html').getAttribute('data-theme'), 'miku-dark')
    assert.match(await reopened.locator('.hero-goal').innerText(), /2,926\.61/)
    assert.equal(await reopened.getByRole('progressbar', {name:'本月目标进度'}).getAttribute('aria-valuenow'), '2.4')
    await reopened.locator('.receivables-preview a[href="#/runaways"]').click()
    await reopened.locator('.runaway-row').filter({ hasText: '离线跑单验收' }).getByText(/31\.27/).waitFor()
    await reopened.getByRole('button', { name: '收入总览', exact: true }).click()
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()), bounds)
    await reopened.screenshot({ path: path.join(run, 'desktop-reopened.png') })
    await reopened.locator('.hero-add').click()
    await reopened.getByRole('button', {name:/交付尾款.*73.39/}).click()
    assert.equal(await reopened.getByLabel('接单金额（元）').inputValue(), '73.39')
    await reopened.getByRole('button', { name: '取消', exact: true }).click()
    await reopened.locator('.summary-hero').getByRole('button', { name: '记待收', exact: true }).click()
    await reopened.getByLabel('接单金额（元）').fill('81.45')
    const expectedPayDate = await reopened.getByLabel('预计收款日期', { exact: true }).inputValue()
    assert.match(expectedPayDate, /^\d{4}-\d{2}-\d{2}$/)
    await reopened.getByRole('button', { name: '保存待收', exact: true }).click()
    await reopened.locator('.receivables-preview .receivable-row').getByText('81.45', { exact: false }).waitFor()
    await app.close()
    app = undefined
    app = await launch()
    const pendingWindow = await visibleWindow(app)
    const disconnectAgain = await cloud.install(app.context(), pendingWindow.url())
    await disconnectAgain(true)
    await pendingWindow.locator('.receivables-preview .receivable-edit').click()
    assert.equal(await pendingWindow.getByLabel('预计收款日期', { exact: true }).inputValue(), expectedPayDate)
    assert.equal(await pendingWindow.getByLabel('接单金额（元）').inputValue(), '81.45')
    assert.deepEqual(cloud.errors, [])
    console.log('发布 EXE 再次重启后已核对待收款金额和预计收款日期。')
    console.log('断网及重启后已核对窗口位置、本地账目、待收款、跑单损失、主题、模板和本月目标。')
  } finally {
    await app?.close()
  }
}

const webOnly = process.argv.includes('--web-only')
if (!webOnly && !release) throw Error('请先生成当前版本发布包，或提供 --release=发布目录。')
await verifyPwa(webOnly ? path.join(root, 'dist') : path.join(release, 'web-pwa'))
if (!webOnly) await verifyDesktop()
console.log('验收目录', run)
