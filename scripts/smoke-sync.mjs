import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { mockSupabase } from './mock-supabase.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const screenshots = path.join(root, '.qa-screenshots')
const temp = path.join(root, 'test-results', 'sync-temp')
for (const folder of [screenshots, temp]) mkdirSync(folder, { recursive: true })
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp
const { chromium } = await import('playwright')
const { expect } = await import('playwright/test')
const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const appUrl = 'http://127.0.0.1:' + server.httpServer.address().port
const cloud = mockSupabase({ requireConfirmation: email => email.startsWith('confirm-') })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const modal = page => page.getByRole('dialog')
const openAccount = page => page.locator(page.viewportSize().width === 390 ? '.sync-mobile' : '.sync-entry').click()
const closeModal = page => button(modal(page), '关闭弹窗').click()
const password = 'sample-secret'
const ledgerEmail = 'ledger@example.test'
const themes = [['初音晴空', 'miku-light', ''], ['初音霓虹', 'miku-dark', 'dark-'], ['极简素雅', 'minimal', 'minimal-']]
const errors = []

async function device(browser, mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, locale: 'zh-CN', timezoneId: 'Asia/Shanghai',
    serviceWorkers: 'block', reducedMotion: 'reduce',
  })
  const offline = await cloud.install(context, appUrl)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(appUrl + '/#/overview')
  return { page, offline }
}

async function authenticate(page, email, register = false, secret = password) {
  const dialog = modal(page)
  if (register) await button(dialog, '注册').click()
  await dialog.getByLabel('邮箱', { exact: true }).fill(email)
  await dialog.getByLabel('密码', { exact: true }).fill(secret)
  if (register) await dialog.getByLabel('昵称（可选）').fill('双端测试')
  await button(dialog, register ? '注册并同步' : '登录并同步').click()
}

async function synced(page) {
  await expect(modal(page)).toContainText('已同步')
  await expect(modal(page)).toContainText('云端自动同步 · 桌面端与手机端实时互通')
}

async function capture(page, view) {
  const dialog = modal(page)
  await expect(dialog.locator('input[type=url], input[inputmode=url], input[placeholder*="http" i]')).toHaveCount(0)
  assert.doesNotMatch(await dialog.textContent(), /https?:\/\/|服务器|测试连接|局域网|扫码|URL/i)
  const problems = await dialog.evaluate(el => {
    const result = []
    const box = el.getBoundingClientRect()
    if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) result.push('弹窗超出视口')
    if (document.documentElement.scrollWidth > innerWidth || el.scrollWidth > el.clientWidth) result.push('水平溢出')
    for (const field of el.querySelectorAll('button,input,summary')) {
      if (!field.checkVisibility({ visibilityProperty: true })) continue
      const rect = field.getBoundingClientRect()
      if (rect.width < 43.99 || rect.height < 43.99) result.push((field.name || field.textContent) + ' 小于 44px')
    }
    return result
  })
  assert.deepEqual(problems, [], view)
  const profile = page.viewportSize().width === 390 ? 'mobile' : 'desktop'
  await page.screenshot({ path: path.join(screenshots, profile + '-v1.3-' + view + '.png'),
    animations: 'disabled', style: '.toasts,.toast{visibility:hidden}' })
}

async function verifyAccountScreens(browser, mobile, [theme, id, prefix]) {
  const { page } = await device(browser, mobile)
  try {
    const email = 'confirm-' + id + '-' + (mobile ? 'mobile' : 'desktop') + '@example.test'
    await button(page, theme).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', id)
    await openAccount(page)
    const dialog = modal(page)
    await expect(dialog.getByPlaceholder('name@example.com')).toHaveAttribute('type', 'email')
    await expect(dialog.getByPlaceholder('至少 6 位')).toHaveAttribute('type', 'password')
    await capture(page, prefix + 'login')
    await authenticate(page, email, true)
    await expect(dialog.getByRole('heading', { name: '等待邮箱确认' })).toBeVisible()
    await expect(dialog).toContainText(email)
    await capture(page, prefix + 'confirm-email')
    const resend = () => Promise.all([
      page.waitForResponse(res => res.url().includes('/auth/v1/resend') && res.ok()),
      button(dialog, '重发验证邮件').click(),
    ])
    await resend()
    await button(dialog, '我已确认，去登录').click()
    await authenticate(page, email)
    await expect(dialog).toContainText('该邮箱尚未验证，请先到邮箱点击确认链接后再登录')
    await resend()
    cloud.confirm(email)
    await authenticate(page, email)
    await synced(page)
    await expect(dialog).toContainText('双端测试')
    await expect(dialog).toContainText(email)
    await expect(dialog).toContainText(/\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}/)
    await capture(page, prefix + 'synced')
    await button(dialog, '修改密码').click()
    await expect(dialog.getByLabel('新密码', { exact: true })).toBeVisible()
    await capture(page, prefix + 'password')
    await button(dialog, '退出登录').click()
    await expect(button(dialog, '登录并同步')).toBeVisible()
    await expect.poll(() => cloud.subscriptions(email)).toBe(0)
  } finally {
    await page.context().close()
  }
}

async function verifyTemplate(page, expected) {
  await page.locator('.hero-add').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByTitle(expected.name, { exact: true }).click()
  await dialog.getByRole('button', { name: /更多信息/ }).click()
  assert.equal(await dialog.getByLabel('接单金额（元）').inputValue(), expected.amount)
  assert.equal(await button(dialog, expected.type).getAttribute('aria-pressed'), 'true')
  assert.equal(await dialog.getByLabel('简短标题').inputValue(), expected.title)
  assert.equal(await dialog.getByLabel('客户名称').inputValue(), expected.client)
  assert.equal(await dialog.getByLabel('备注').inputValue(), expected.note)
  assert.equal(await button(dialog, expected.status).getAttribute('aria-pressed'), 'true')
  return dialog
}

const original = { name: '提案尾款', amount: '73.39', type: '设计单', title: '封面精修',
  client: '海岸工作室', note: '含一次返修', status: '待收款（预收）' }
const revised = { name: '提案精修', amount: '95.50', type: 'PPT单', title: '演示文稿精修',
  client: '晴空工作室', note: '含两次返修', status: '已收款' }

let browser
try {
  browser = await chromium.launch({ env: { ...process.env, LOCALAPPDATA: temp, APPDATA: temp } })
  const desktopDevice = await device(browser, false)
  const { page: desktop } = desktopDevice
  await openAccount(desktop)
  await authenticate(desktop, ledgerEmail, true)
  await synced(desktop)
  await closeModal(desktop)
  await desktopDevice.offline(true)
  await desktop.locator('.hero-add').click()
  const editor = desktop.getByRole('dialog')
  await editor.getByLabel('接单金额（元）').fill(original.amount)
  await button(editor, original.type).click()
  await editor.getByRole('button', { name: /更多信息/ }).click()
  await editor.getByLabel('简短标题').fill(original.title)
  await editor.getByLabel('客户名称').fill(original.client)
  await editor.getByLabel('备注').fill(original.note)
  await button(editor, original.status).click()
  await editor.getByLabel('存为常用模板').check()
  await editor.getByLabel('模板名称').fill(original.name)
  await button(editor, '保存待收').click()
  await button(desktop, '设定阶段目标').click()
  await button(editor, '¥3,000').click()
  await button(editor, '自然月（本月）').click()
  await button(editor, '保存目标').click()
  await desktop.locator('.sync-entry').getByText('待同步').waitFor()
  const pushed = desktop.waitForResponse(async res => {
    if (!res.url().endsWith('/rest/v1/rpc/sync_ledger') || res.status() !== 200) return false
    const { changes } = await res.json()
    return changes.orders.some(order => order.amountCents === 7339)
      && changes.templates.some(template => template.name === original.name)
      && changes.settings.some(settings => settings.goalCents === 300000 && settings.goalScope === 'month')
  })
  await desktopDevice.offline(false)
  await pushed
  const { page: phone } = await device(browser, true)
  await openAccount(phone)
  await authenticate(phone, ledgerEmail)
  await synced(phone)
  await closeModal(phone)
  await expect.poll(() => cloud.subscriptions(ledgerEmail)).toBe(2)
  assert.match(await phone.locator('.hero-value').innerText(), /73\.39/)
  assert.equal(await phone.getByRole('progressbar', { name: '本月目标进度' }).getAttribute('aria-valuenow'), '2.4')
  assert.match(await phone.locator('.hero-goal').innerText(), /还差 ¥2,926\.61/)

  const phoneEditor = await verifyTemplate(phone, original)
  await button(phoneEditor, '管理模板').click()
  await button(phoneEditor, '编辑模板 ' + original.name).click()
  await phoneEditor.getByLabel('模板名称').fill(revised.name)
  await phoneEditor.getByLabel('接单金额（元）').fill(revised.amount)
  await button(phoneEditor, revised.type).click()
  await phoneEditor.getByLabel('简短标题').fill(revised.title)
  await phoneEditor.getByLabel('客户名称').fill(revised.client)
  await phoneEditor.getByLabel('备注').fill(revised.note)
  await button(phoneEditor, revised.status).click()
  await button(phoneEditor, '保存模板').click()
  await button(phoneEditor, '编辑模板 ' + revised.name).waitFor()
  await button(phoneEditor, '关闭弹窗').click()
  await phone.getByTitle('修改阶段目标').click()
  await phoneEditor.getByLabel('目标金额（元）').fill('50')
  await button(phoneEditor, '当前周期（最近 30 天）').click()
  await button(phoneEditor, '保存目标').click()
  await expect(desktop.getByText('目标已达成')).toBeVisible({ timeout: 3000 })
  assert.equal(await desktop.getByRole('progressbar', { name: '最近 30 天目标进度' }).getAttribute('aria-valuenow'), '100')
  await verifyTemplate(desktop, { ...revised, amount: '95.5' })
  await button(editor, '关闭弹窗').click()

  await phone.locator('.hero-add').click()
  await button(phoneEditor, '管理模板').click()
  await button(phoneEditor, '删除模板 ' + revised.name).click()
  await button(phoneEditor, '确认删除').click()
  await phoneEditor.getByText('暂无常用模板').waitFor()
  await button(phoneEditor, '关闭弹窗').click()
  await phone.getByTitle('修改阶段目标').click()
  await button(phoneEditor, '清除目标').click()
  await button(desktop, '设定阶段目标').waitFor()
  await desktop.locator('.hero-add').click()
  await editor.getByLabel('接单金额（元）').waitFor()
  assert.equal(await editor.getByRole('region', { name: '常用模板' }).count(), 0)
  assert.match(await desktop.locator('.hero-value').innerText(), /73\.39/)
  await closeModal(desktop)

  await phone.locator('.hero-add').click()
  await phoneEditor.getByLabel('接单金额（元）').fill('6.50')
  const recorded = performance.now()
  await Promise.all([
    desktop.waitForFunction(() => document.querySelector('.hero-value')?.textContent.includes('79.89')),
    button(phoneEditor, '保存记录').click(),
  ])
  const elapsed = Math.round(performance.now() - recorded)
  assert.ok(elapsed <= 1000, '手机保存至桌面更新超过一秒：' + elapsed + ' ms')
  console.log('手机保存新账目至桌面更新', elapsed, 'ms')

  // GoTrue revokes other refresh tokens. An already issued access JWT remains
  // usable until it expires, so advance only the other device's clock.
  await openAccount(desktop)
  await button(editor, '修改密码').click()
  await editor.getByLabel('原密码', { exact: true }).fill('sample-wrong')
  await editor.getByLabel('新密码', { exact: true }).fill('sample-changed')
  await button(editor, '保存新密码').click()
  await expect(editor).toContainText('原密码不正确')
  await editor.getByLabel('原密码', { exact: true }).fill(password)
  await button(editor, '保存新密码').click()
  await expect(editor.getByRole('status').filter({ hasText: '密码已修改' })).toBeVisible()
  assert.ok(cloud.calls.some(call => call.pathname.endsWith('/logout') && call.scope === 'others'))
  await synced(desktop)
  await phone.clock.setFixedTime(new Date(Date.now() + 3_700_000))
  await phone.reload()
  await openAccount(phone)
  await expect(phoneEditor).toContainText('登录已失效')
  await authenticate(phone, ledgerEmail)
  await expect(phoneEditor).toContainText('邮箱或密码错误')
  await phone.clock.setFixedTime(new Date())
  await authenticate(phone, ledgerEmail, false, 'sample-changed')
  await synced(phone)
  await closeModal(phone)
  await expect(phone.locator('.hero-value')).toContainText('79.89')
  await button(editor, '退出登录').click()
  await expect(button(editor, '登录并同步')).toBeVisible()
  await closeModal(desktop)
  await expect(desktop.locator('.hero-value')).toContainText('79.89')
  await expect(desktop).toHaveURL(/#\/overview$/)
  await desktop.context().close()
  await phone.context().close()
  for (const mobile of [false, true]) {
    for (const theme of themes) await verifyAccountScreens(browser, mobile, theme)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(cloud.errors, [])
  console.log('Supabase 本地模拟验收通过：免配置注册与登录、邮箱确认与重发、离线合并、Realtime 跨设备同步、改密后的旧会话失效、退出保留账本。已验证两种尺寸、三套主题的 24 张状态截图。')
} finally { await browser?.close(); await server.close() }
