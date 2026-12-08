import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSyncServer } from '../server/syncServer.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const screenshots = path.join(root, '.qa-screenshots')
const scratch = path.join(root, 'test-results', 'iteration5')
await Promise.all([mkdir(screenshots, { recursive: true }), mkdir(scratch, { recursive: true })])
for (const key of ['TMP', 'TEMP', 'TMPDIR']) process.env[key] = scratch
const { chromium } = await import('playwright')
const hub = await createSyncServer({ port: 0, dbPath: ':memory:', staticDir: path.join(root, 'dist') })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const today = '2026-12-08'
const yesterday = '2026-12-07'
const original = { title: '年终提案', client: '晴空工作室', note: '含封面与目录', amount: '359.50' }

async function verifyLayout(page) {
  const failures = await page.evaluate(() => {
    const issues = []
    const modal = document.querySelector('dialog[open]')
    const scope = modal || document
    if (document.documentElement.scrollWidth > innerWidth) issues.push('页面水平溢出')
    if (modal) {
      const box = modal.getBoundingClientRect()
      if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) issues.push('弹窗超出屏幕')
      for (const panel of modal.querySelectorAll('.lm-scroll,.sync-body,.backup-body')) {
        if (panel.scrollWidth > panel.clientWidth) issues.push(panel.className + ' 水平溢出')
      }
    }
    for (const control of scope.querySelectorAll('button,input,select,textarea,summary,[role=button]')) {
      // Buttons and fields in a closed disclosure have layout boxes in some Chromium versions.
      if (control.closest('details:not([open])') && control.tagName !== 'SUMMARY') continue
      const label = control.matches('input[type=checkbox],input[type=file],input[type=color],.date-filter input') && control.closest('label')
      const target = label || control
      if (!target.checkVisibility({ visibilityProperty: true })) continue
      const rect = target.getBoundingClientRect()
      if (rect.right <= 0 || rect.left >= innerWidth) continue
      if (rect.width < 43.99 || rect.height < 43.99) {
        const name = control.getAttribute('aria-label') || control.title || target.textContent.trim() || control.type
        issues.push(name + ' ' + rect.width.toFixed(1) + '×' + rect.height.toFixed(1))
      }
    }
    return issues
  })
  assert.deepEqual(failures, [], '控件与布局')
}

async function showMore(dialog) {
  const toggle = dialog.getByRole('button', { name: /更多信息/ })
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
}

async function record(page, { type, date, amount, title, client, note, pending }) {
  await button(page, '为' + type + '记一笔').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('接单金额（元）').fill(amount)
  await dialog.getByLabel('具体日期').fill(date)
  await showMore(dialog)
  await dialog.getByLabel('简短标题').fill(title)
  if (client) await dialog.getByLabel('客户名称').fill(client)
  if (note) await dialog.getByLabel('备注').fill(note)
  if (pending) await button(dialog, '待收款（预收）').click()
  await button(dialog, pending ? '保存待收' : '保存记录').click()
  await dialog.waitFor({ state: 'hidden' })
}

async function csvRows(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page.getByRole('dialog'), '导出 CSV').click(),
  ])
  const csv = await readFile(await download.path(), 'utf8')
  assert.ok(csv.startsWith('\uFEFF"日期","接单类型"'))
  return csv.split('\r\n').slice(1)
}

async function exercise(browser, mobile, theme, themeId) {
  const profile = mobile ? 'mobile' : 'desktop'
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce',
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(6500)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.clock.setFixedTime(new Date('2026-12-08T10:00:00Z'))
    await page.goto(hub.localUrl)
    await button(page, theme).click()
    await page.waitForFunction(id => document.documentElement.dataset.theme === id, themeId)
    const dialog = page.getByRole('dialog')
    const capture = async view => {
      await verifyLayout(page)
      await page.screenshot({ path: path.join(screenshots, profile + '-v1.1-' + themeId + '-' + view + '.png'),
        animations: 'disabled', style: '.toasts{visibility:hidden}' })
    }
    const openAccount = () => page.locator(mobile ? '.sync-mobile' : '.sync-entry').click()
    const address = dialog.getByLabel('服务器 URL')
    const username = profile + '-' + themeId
    const password = 'sample-original'
    const nextPassword = 'sample-updated'

    await verifyLayout(page)
    await openAccount()
    await dialog.locator('summary').filter({ hasText: '同步服务器地址' }).click()
    await address.fill('无效地址')
    await dialog.getByLabel('用户名').fill(username)
    await dialog.getByLabel('密码', { exact: true }).fill(password)
    const feedback = dialog.locator('[role=status],[role=alert]')
    await button(dialog, '测试连接').click()
    await feedback.filter({ hasText: /地址/ }).waitFor()
    await address.fill(hub.localUrl)
    await button(dialog, '测试连接').click()
    await feedback.filter({ hasText: /连接成功/ }).waitFor()
    await address.fill('无效地址')
    await button(dialog, '登录并同步').click()
    await feedback.filter({ hasText: /地址/ }).waitFor()

    await address.fill(hub.localUrl)
    await context.setOffline(true)
    for (const [action, route] of [['测试连接', 'health'], ['登录并同步', 'auth/login']]) {
      await Promise.all([
        page.waitForEvent('requestfailed', request => request.url() === hub.localUrl + '/api/' + route),
        button(dialog, action).click(),
      ])
      await feedback.filter({ hasText: /网络|无法连接|连接失败|连接不到/ }).waitFor()
      assert.doesNotMatch(await feedback.innerText(), /Failed to fetch|TypeError|NetworkError|stack/i)
    }
    if (themeId === 'miku-light') await capture('offline')
    await button(dialog, '关闭弹窗').click()
    await record(page, { ...original, type: 'PPT单', date: yesterday, pending: true })
    await context.setOffline(false)
    await record(page, { type: '设计单', date: today, amount: '100', title: '海报排版' })
    await record(page, { type: 'PPT单', date: '2026-08-01', amount: '80', title: '往期汇报' })

    await button(page, '查看PPT单详情').click()
    const source = page.locator('.record-row').filter({ hasText: original.title })
    await source.getByTitle('编辑记录').click()
    await capture('copy')
    await button(dialog, '复制为今日新单').click()
    await dialog.getByRole('heading', { name: '记一笔', exact: true }).waitFor()
    await dialog.getByLabel('接单金额（元）').fill('1')
    await button(dialog, '取消').click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.record-row').count(), 1)
    await source.getByTitle('编辑记录').click()
    await button(dialog, '复制为今日新单').click()
    await dialog.getByRole('heading', { name: '记一笔', exact: true }).waitFor()
    assert.equal(Number(await dialog.getByLabel('接单金额（元）').inputValue()), Number(original.amount))
    assert.equal(await dialog.getByLabel('具体日期').inputValue(), today)
    assert.equal(await button(dialog, 'PPT单').getAttribute('aria-pressed'), 'true')
    await showMore(dialog)
    assert.equal(await dialog.getByLabel('简短标题').inputValue(), original.title)
    assert.equal(await dialog.getByLabel('客户名称').inputValue(), original.client)
    assert.equal(await dialog.getByLabel('备注').inputValue(), original.note)
    assert.equal(await button(dialog, '已收款').getAttribute('aria-pressed'), 'true')
    await dialog.getByLabel('简短标题').fill('追加提案')
    await button(dialog, '保存记录').click()
    await dialog.waitFor({ state: 'hidden' })
    await page.reload()
    await source.getByTitle('编辑记录').waitFor()
    assert.equal(await page.locator('.record-row').count(), 2)
    assert.match(await source.innerText(), /确认到账/)
    assert.match(await page.locator('.record-row').filter({ hasText: '追加提案' }).innerText(), /已收款/)
    await verifyLayout(page)

    if (mobile) await button(page, '展开导航').click()
    await button(page, '数据备份').click()
    const filter = dialog.getByLabel('导出类型')
    await filter.selectOption({ label: 'PPT单' })
    await capture('csv')
    let rows = await csvRows(page)
    assert.equal(rows.length, 2)
    assert.ok(rows.some(row => row.includes('"' + yesterday + '","PPT单","年终提案","晴空工作室","359.50","待结算","含封面与目录"')))
    assert.ok(rows.some(row => row.includes('"' + today + '","PPT单","追加提案","晴空工作室","359.50","已收款","含封面与目录"')))
    await dialog.getByLabel('导出范围').selectOption('all')
    rows = await csvRows(page)
    assert.equal(rows.length, 3)
    assert.ok(rows.some(row => row.includes('"2026-08-01","PPT单","往期汇报"')))
    await filter.selectOption({ label: '全部类型' })
    rows = await csvRows(page)
    assert.equal(rows.length, 4)
    assert.ok(rows.some(row => row.includes('"设计单","海报排版"')))
    await button(dialog, '关闭弹窗').click()

    await openAccount()
    await button(dialog, '注册').click()
    await dialog.getByLabel('用户名').fill(username)
    await dialog.getByLabel('密码', { exact: true }).fill(password)
    await button(dialog, '注册并同步').click()
    const change = button(dialog, '修改密码')
    await change.waitFor()
    assert.equal(await change.getAttribute('aria-expanded'), 'false')
    const login = await context.request.post(hub.localUrl + '/api/auth/login', { data: { username, password } })
    assert.equal(login.status(), 200)
    const otherDevice = (await login.json()).token
    await change.click()
    await capture('password')
    await dialog.getByLabel('原密码', { exact: true }).fill('wrong-password')
    await dialog.getByLabel('新密码', { exact: true }).fill(nextPassword)
    await button(dialog, '保存新密码').click()
    await feedback.filter({ hasText: /原密码|当前密码/ }).waitFor()
    assert.equal(await change.getAttribute('aria-expanded'), 'true')
    await dialog.getByLabel('原密码', { exact: true }).fill(password)
    await button(dialog, '保存新密码').click()
    await page.locator('.toast').filter({ hasText: /密码已修改/ }).waitFor()
    assert.equal(await change.getAttribute('aria-expanded'), 'false')
    const stale = await context.request.get(hub.localUrl + '/api/auth/me', { headers: { Authorization: 'Bearer ' + otherDevice } })
    assert.equal(stale.status(), 401)
    await Promise.all([
      page.waitForResponse(response => response.url() === hub.localUrl + '/api/sync' && response.status() === 200),
      button(dialog, '立即同步').click(),
    ])
    assert.deepEqual(errors, [])
    console.log(profile, theme, '通过离线录单、复制、范围与类型导出、改密和会话校验')
  } finally {
    await context.close()
  }
}

let browser
try {
  browser = await chromium.launch({ env: { ...process.env, LOCALAPPDATA: scratch, APPDATA: scratch } })
  for (const mobile of [false, true]) {
    for (const [theme, themeId] of [['初音晴空', 'miku-light'], ['初音霓虹', 'miku-dark'], ['极简素雅', 'minimal']]) {
      await exercise(browser, mobile, theme, themeId)
    }
  }
} finally {
  await browser?.close()
  await hub.close()
}
