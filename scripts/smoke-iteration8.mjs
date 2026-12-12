import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { mockSupabase } from './mock-supabase.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const scratch = path.join(root, 'test-results/iteration8')
const screenshots = path.join(root, '.qa-screenshots')
await Promise.all([scratch, screenshots].map(dir => mkdir(dir, { recursive: true })))
for (const key of ['TMP', 'TEMP', 'TMPDIR']) process.env[key] = scratch
const { chromium } = await import('playwright')
const { expect } = await import('playwright/test')
const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const url = 'http://127.0.0.1:' + server.httpServer.address().port
const fixed = new Date('2026-12-12T06:00:00Z')
const cloud = mockSupabase({ now: () => fixed })
const errors = []
const themes = [['初音晴空', 'miku-light', ''], ['初音霓虹', 'miku-dark', 'dark-'], ['极简素雅', 'minimal', 'minimal-']]
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = page => page.getByRole('dialog')
const mobile = page => page.viewportSize().width === 390
const rows = page => page.locator('.runaway-row')
const accountEmail = 'runaways@example.test'

async function device(browser, phone) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: phone, hasTouch: phone, timezoneId: 'Asia/Shanghai', locale: 'zh-CN',
    reducedMotion: 'reduce', serviceWorkers: 'block',
  })
  await cloud.install(context, url)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.setFixedTime(fixed)
  await page.goto(url)
  await page.locator('.hero-add').waitFor()
  return page
}

async function go(page, name) {
  if (mobile(page)) await button(page, '展开导航').click()
  await button(page.locator('.sidebar nav'), name).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
}

async function signIn(page, register) {
  await page.locator(mobile(page) ? '.sync-mobile' : '.sync-entry').click()
  const form = dialog(page)
  if (register) await button(form, '注册').click()
  await form.getByLabel('邮箱', { exact: true }).fill(accountEmail)
  await form.getByLabel('密码', { exact: true }).fill('runaway-local-test')
  await button(form, register ? '注册并同步' : '登录并同步').click()
  await expect(form).toContainText('已同步')
  await button(form, '关闭弹窗').click()
}

async function capture(page, name) {
  const problems = await page.evaluate(() => {
    const form = document.querySelector('dialog[open]')
    const failures = []
    if (document.documentElement.scrollWidth > innerWidth) failures.push('页面横向溢出')
    if (form) {
      const { left, right, top, bottom } = form.getBoundingClientRect()
      if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) failures.push('弹窗超出视口')
      const content = form.querySelector('.lm-scroll')
      if (content && content.scrollWidth > content.clientWidth) failures.push('表单横向溢出')
    }
    const controls = (form || document).querySelectorAll('button,a,input,select,textarea')
    for (const el of controls) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue
      const rect = el.getBoundingClientRect()
      if (rect.right <= 0 || rect.left >= innerWidth || rect.bottom <= 0 || rect.top >= innerHeight) continue
      if (rect.width < 43.99 || rect.height < 43.99) failures.push([el.outerHTML.slice(0, 90), rect.width, rect.height])
    }
    return failures
  })
  assert.deepEqual(problems, [], name)
  const filename = (mobile(page) ? 'mobile' : 'desktop') + '-v1.4-' + name + '.png'
  await page.screenshot({ path: path.join(screenshots, filename), animations: 'disabled', style: '.toasts {visibility:hidden}' })
}

async function recordOrder(page, pending) {
  await button(page.locator('.summary-hero'), pending ? '记待收' : '记一笔').click()
  const form = dialog(page)
  await form.getByLabel('接单金额（元）').fill(pending ? '192.51' : '300')
  if (pending) {
    await form.getByRole('button', { name: /更多信息/ }).click()
    await form.getByLabel('简短标题').fill('十二月封面')
    await form.getByLabel('客户名称').fill('南岛工作室')
    await form.getByLabel('备注', { exact: true }).fill('定稿尾款')
    await form.getByLabel('预计收款日期', { exact: true }).fill('2026-12-11')
  }
  await button(form, pending ? '保存待收' : '保存记录').click()
  await form.waitFor({ state: 'hidden' })
}

async function finances(page, converted = false) {
  const total = converted ? '300.00' : '492.51'
  const pending = converted ? '0.00' : '192.51'
  await expect(page.locator('.hero-value')).toHaveText('¥' + total)
  await expect(page.locator('.hero-metrics > div').nth(2).locator('strong')).toHaveText('¥300.00')
  await expect(page.locator('.pending-metric strong')).toHaveText('¥' + pending)
  await expect(page.locator('.receivables-preview header p b')).toHaveText('¥' + pending)
  await expect(page.getByRole('progressbar', { name: /目标进度/ })).toHaveAttribute('aria-valuenow', converted ? '10' : '16.4')
  await expect(button(page, '2026-12-12 全部收入 ' + Number(total) + ' 元')).toHaveCount(1)
}

async function saveLoss(page) {
  await button(dialog(page), '保存跑单').click()
  await dialog(page).waitFor({ state: 'hidden' })
}

async function themesAndForm(page) {
  for (const [name, theme, prefix] of themes) {
    await button(page, name).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await page.evaluate(() => scrollTo(0, 0))
    await capture(page, prefix + 'runaways')
    await button(page, '记一笔跑单').click()
    await button(dialog(page), '+200').click()
    await capture(page, prefix + 'add-runaway')
    await button(dialog(page), '取消').click()
  }
  await button(page, '初音晴空').click()
}

let browser
try {
  browser = await chromium.launch({ env: { ...process.env, APPDATA: scratch, LOCALAPPDATA: scratch },
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
  const desk = await device(browser, false)
  const form = dialog(desk)
  const previewLink = desk.locator('.receivables-preview a[href="#/runaways"]')
  await expect(previewLink).toContainText('遇到客户跑单')
  await recordOrder(desk, false)
  await recordOrder(desk, true)
  await button(desk, '设定阶段目标').click()
  await button(form, '¥3,000').click()
  await button(form, '保存目标').click()
  await finances(desk)
  await signIn(desk, true)

  // The clock stays fixed for calendar decisions, while timers use real elapsed time.
  const start = performance.now()
  await desk.keyboard.press('r')
  await expect(form.getByLabel('跑单金额（元）')).toBeFocused()
  await expect(form.getByLabel('被跑单日期')).toHaveValue('2026-12-12')
  await form.getByLabel('跑单金额（元）').fill('50.05')
  await saveLoss(desk)
  const elapsed = Math.round(performance.now() - start)
  assert.ok(elapsed < 2000, '快速录入用时 ' + elapsed + ' ms')
  await previewLink.click()
  await expect(desk).toHaveURL(/#\/runaways$/)
  await expect(rows(desk)).toHaveCount(1)
  await button(desk, '记一笔跑单').click()
  await button(form, '+200').click()
  await button(form, '+50').click()
  await button(form, '昨天').click()
  await expect(form.getByLabel('被跑单日期')).toHaveValue('2026-12-11')
  await form.getByLabel('跑单客户/账号').fill('北岸画室')
  await form.getByLabel('关联接单类型').selectOption({ label: '设计单' })
  await form.getByLabel('简短备注').fill('交稿后失联')
  await saveLoss(desk)
  await expect(desk.locator('.runaway-loss')).toContainText('300.05')
  await expect(rows(desk).first()).toContainText('2026-12-12')
  const search = desk.locator('.runaway-search input')
  for (const term of ['北岸', '交稿', '设计单']) {
    await search.fill(term)
    await expect(rows(desk)).toHaveCount(1)
    await expect(rows(desk)).toContainText('北岸画室')
  }
  await search.fill('从未交易的客户')
  await expect(rows(desk)).toHaveCount(0)
  await search.fill('')
  const [download] = await Promise.all([desk.waitForEvent('download'), button(desk, '导出 CSV').click()])
  const csv = await readFile(await download.path(), 'utf8')
  assert.equal(csv.charCodeAt(0), 0xfeff)
  assert.match(csv, /北岸画室/)
  assert.match(csv, /250\.00/)
  assert.doesNotMatch(csv, /192\.51|南岛工作室/)
  await go(desk, '收入总览')
  await finances(desk)
  await expect(previewLink).toContainText('2 笔')

  await go(desk, '待收款')
  const pendingRow = desk.locator('.receivable-row').filter({ hasText: '十二月封面' })
  await capture(desk, 'receivables-convert')
  await button(pendingRow, '标为跑单').click()
  const undo = desk.locator('.toast').filter({ hasText: '待收款已转为跑单记录' }).getByRole('button', { name: '撤销' })
  await expect(pendingRow).toHaveCount(0)
  await go(desk, '收入总览')
  await finances(desk, true)
  await previewLink.click()
  const converted = rows(desk).filter({ hasText: '南岛工作室' })
  for (const part of ['十二月封面', '定稿尾款', 'PPT单', '192.51', '2026-12-12']) await expect(converted).toContainText(part)
  await undo.click()
  await expect(converted).toHaveCount(0)
  await go(desk, '收入总览')
  await finances(desk)
  await go(desk, '待收款')
  await expect(pendingRow).toContainText('已逾期 1 天')
  await go(desk, '跑单记录')
  await expect(rows(desk)).toHaveCount(2)
  await themesAndForm(desk)

  const phone = await device(browser, true)
  await signIn(phone, false)
  await expect(phone.locator('.receivables-preview a')).toContainText('2 笔')
  await phone.locator('.receivables-preview a').click()
  await expect(phone.locator('.runaway-loss')).toContainText('300.05')
  await themesAndForm(phone)
  await go(phone, '待收款')
  await capture(phone, 'receivables-convert')
  await go(phone, '跑单记录')
  const client = rows(phone).filter({ hasText: '北岸画室' })
  await client.getByTitle('编辑 北岸画室', { exact: true }).click()
  await dialog(phone).getByLabel('简短备注').fill('交稿后失联，已复核')
  await saveLoss(phone)
  await expect(rows(desk).filter({ hasText: '已复核' })).toHaveCount(1, { timeout: 10000 })
  await client.getByRole('button', { name: /删除/ }).click()
  await expect(client).toHaveCount(0)
  await expect(rows(desk)).toHaveCount(1)
  await button(phone, '撤销').click()
  await expect(rows(desk)).toHaveCount(2)
  await phone.reload()
  await expect(rows(phone)).toHaveCount(2)
  // A second conversion is left in place to check expiry and the remote accounting totals.
  await go(phone, '待收款')
  await button(phone, '标为跑单').click()
  await expect(button(phone, '撤销')).toBeVisible()
  await expect(rows(desk)).toHaveCount(3)
  await expect(button(phone, '撤销')).toHaveCount(0, { timeout: 6500 })
  await go(desk, '收入总览')
  await finances(desk, true)
  assert.deepEqual(errors, [])
  assert.deepEqual(cloud.errors, [])
  console.log('v1.4.0 通过：极简录入 ' + elapsed + ' ms、完整录入、财务隔离、待收转换及撤销、搜索、CSV、双向实时同步、删除恢复、三主题双尺寸共 14 张截图。')
} finally {
  await browser?.close()
  await server.close()
}
