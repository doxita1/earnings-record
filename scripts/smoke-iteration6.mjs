import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { mockSupabase } from './mock-supabase.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = path.join(root, '.qa-screenshots')
const scratch = path.join(root, 'test-results', 'iteration6')
await Promise.all([output, scratch].map(dir => mkdir(dir, { recursive: true })))
for (const key of ['TMP', 'TEMP', 'TMPDIR']) process.env[key] = scratch
const { chromium } = await import('playwright')
const { expect } = await import('playwright/test')
const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const appUrl = 'http://127.0.0.1:' + server.httpServer.address().port
const fixed = new Date('2026-12-08T10:00:00Z')
const cloud = mockSupabase({ now: () => fixed })
const today = '2026-12-08'
const errors = []
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = page => page.getByRole('dialog')
const expected = page => dialog(page).getByLabel('预计收款日期', { exact: true })
const row = (scope, title) => scope.locator('.receivable-row').filter({ hasText: title })
const themes = [['初音晴空', 'miku-light', ''], ['初音霓虹', 'miku-dark', 'dark-'], ['极简素雅', 'minimal', 'minimal-']]

async function newDevice(browser, mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, timezoneId: 'Asia/Shanghai', locale: 'zh-CN', reducedMotion: 'reduce', serviceWorkers: 'block',
  })
  await cloud.install(context, appUrl)
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(8000)
  await page.clock.setFixedTime(fixed)
  await page.goto(appUrl)
  await page.locator('.hero-add').waitFor()
  return page
}

async function capture(page, label) {
  const mobile = page.viewportSize().width === 390
  const issues = await page.evaluate(() => {
    const failures = []
    const modal = document.querySelector('dialog[open]')
    if (document.documentElement.scrollWidth > innerWidth) failures.push('页面横向溢出')
    if (modal) {
      const box = modal.getBoundingClientRect()
      if (box.x < 0 || box.right > innerWidth || box.y < 0 || box.bottom > innerHeight) failures.push('弹窗超出视口')
      if (modal.querySelector('.lm-scroll').scrollWidth > modal.querySelector('.lm-scroll').clientWidth) failures.push('表单横向溢出')
    }
    if (innerWidth === 390) {
      const controls = (modal || document).querySelectorAll('button,select,input')
      for (const control of controls) {
        if (control.closest('details:not([open])')) continue
        const target = control.matches('input[type=checkbox],.date-filter input') && control.closest('label') || control
        if (!target.checkVisibility({ visibilityProperty: true })) continue
        const rect = target.getBoundingClientRect()
        if (rect.right <= 0 || rect.x >= innerWidth) continue
        if (rect.width < 43.99 || rect.height < 43.99) failures.push((target.title || target.textContent || control.name) + ' ' + rect.width + '×' + rect.height)
      }
    }
    return failures
  })
  assert.deepEqual(issues, [], label)
  const filename = (mobile ? 'mobile' : 'desktop') + '-v1.2-' + label + '.png'
  await page.screenshot({ path: path.join(output, filename), animations: 'disabled', style: '.toasts{visibility:hidden}' })
}

async function navigate(page, area) {
  const mobile = page.viewportSize().width === 390
  if (mobile && area === '待收款') await button(page, '展开导航').click()
  await button(page, mobile ? ({ 收入总览: '总览', 日历账本: '日历', 接单记录: '记录' }[area] || area) : area).click()
  await page.getByRole('heading', { level: 1, name: area, exact: true }).waitFor()
}

async function add(page, { amount, title, type, due, shortcut, oldDate, paid }) {
  const start = performance.now()
  const form = dialog(page)
  await button(page.locator('.summary-hero'), paid ? '记一笔' : '记待收').click()
  const money = form.getByLabel('接单金额（元）')
  await expect(money).toBeFocused()
  await money.fill(amount)
  if (!paid) {
    await expect(expected(page)).toHaveValue('2026-12-15')
    if (shortcut) await button(form, shortcut).click()
    else if (due) await expected(page).fill(due)
    await expect(expected(page)).toHaveValue(due ?? '2026-12-15')
  } else await expect(expected(page)).toHaveCount(0)
  if (type) await button(form, type).click()
  if (oldDate) await form.getByLabel('具体日期').fill(oldDate)
  if (title) {
    await form.getByRole('button', { name: /更多信息/ }).click()
    await form.getByLabel('简短标题').fill(title)
  }
  await button(form, paid ? '保存记录' : '保存待收').click()
  await form.waitFor({ state: 'hidden' })
  return Math.round(performance.now() - start)
}

async function signIn(page, register) {
  await page.locator(page.viewportSize().width === 390 ? '.sync-mobile' : '.sync-entry').click()
  const form = dialog(page)
  if (register) await button(form, '注册').click()
  await form.getByLabel('邮箱', { exact: true }).fill('receivables@example.test')
  await form.getByLabel('密码', { exact: true }).fill('sample-receivable')
  await button(form, register ? '注册并同步' : '登录并同步').click()
  await expect(form).toContainText('已同步')
  await button(form, '关闭弹窗').click()
}

async function sync(page) {
  await page.locator(page.viewportSize().width === 390 ? '.sync-mobile' : '.sync-entry').click()
  const form = dialog(page)
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/rest/v1/rpc/sync_ledger') && response.status() === 200),
    button(form, '立即同步').click(),
  ])
  await expect(form).toContainText('已同步')
  await button(form, '关闭弹窗').click()
}

async function verifyAndCapture(page) {
  const home = page.locator('.receivables-preview')
  const view = page.locator('.receivables-view')
  const form = dialog(page)
  for (const [name, id, prefix] of themes) {
    await navigate(page, '收入总览')
    await button(page, name).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', id)
    await expect(page.locator('.hero-value')).toContainText('770.00')
    await expect(page.locator('.hero-metrics')).toContainText('470.00')
    await expect(page.locator('.hero-metrics')).toContainText('300.00')
    await expect(home).toContainText('620.00')
    await expect(home.locator('.receivable-row')).toHaveCount(4)
    await expect(home.locator('.receivable-row').first()).toContainText('已逾期 2 天')
    await page.evaluate(() => scrollTo(0, 0))
    await capture(page, prefix + 'overview-receivables')
    await button(page.locator('.summary-hero'), '记待收').click()
    await form.getByLabel('接单金额（元）').fill('350')
    await capture(page, prefix + 'add-pending')
    await button(form, '取消').click()
    await navigate(page, '待收款')
    for (const label of ['已逾期', '今日预计', '即将到账', '未设预计日期']) {
      await view.getByRole('heading', { name: new RegExp(label) }).waitFor()
    }
    await expect(view.locator('.receivable-row')).toHaveCount(5)
    await expect(row(view, '周五结算')).toContainText('3 天后预计')
    await expect(row(view, '跨期尾款')).toContainText('今天预计到账')
    await expect(view).toContainText('920.00')
    await capture(page, prefix ? prefix + 'receivables' : 'receivables-page')
    await button(view, '最近 30 天').click()
    await expect(view).toContainText('770.00')
    await expect(view).toContainText('620.00')
    await button(view, '累计全部').click()
    await page.getByLabel('待收款类型').selectOption({ label: '设计单' })
    await expect(view.locator('.receivable-row')).toHaveCount(2)
    await expect(view).toContainText('350.00')
    await expect(view).toContainText('650.00')
    await page.getByLabel('待收款类型').selectOption({ index: 0 })
  }
}

let browser
try {
  browser = await chromium.launch({ env: { ...process.env, APPDATA: scratch, LOCALAPPDATA: scratch } })
  const desktop = await newDevice(browser, false)
  await expect(desktop.locator('.receivables-preview')).toContainText('暂无待收款')
  const elapsed = await add(desktop, { amount: '120' })
  assert.ok(elapsed <= 2000, '快速录入超过 2 秒：' + elapsed + ' ms')
  console.log('默认一周结录入并保存', elapsed, 'ms')
  await add(desktop, { amount: '200', title: '周五结算', type: '设计单', shortcut: '最近周五', due: '2026-12-11' })
  await add(desktop, { amount: '150', title: '跨期尾款', type: '设计单', due: today, oldDate: '2026-09-01' })
  await add(desktop, { amount: '90', title: '提案尾款', due: '2026-12-06' })
  await add(desktop, { amount: '60', title: '暂未约定', type: '小程序单', shortcut: '待定', due: '' })
  await add(desktop, { amount: '300', title: '封面设计', type: '设计单', paid: true })

  await desktop.keyboard.press('p')
  await dialog(desktop).getByRole('heading', { name: '记一笔待收' }).waitFor()
  await button(dialog(desktop), '本月底').click()
  await expect(expected(desktop)).toHaveValue('2026-12-31')
  await button(dialog(desktop), '+7天').click()
  await expect(expected(desktop)).toHaveValue('2026-12-15')
  await button(dialog(desktop), '已收款').click()
  await expect(expected(desktop)).toHaveCount(0)
  await button(dialog(desktop), '取消').click()

  await button(desktop, '查看设计单详情').click()
  for (const [selector, amounts] of [['.detail-primary', ['500.00', '300.00', '200.00']], ['.detail-secondary', ['770.00', '300.00', '470.00']]]) {
    for (const amount of amounts) await expect(desktop.locator(selector)).toContainText(amount)
  }
  await button(desktop.locator('.records-panel'), '记待收').click()
  await expect(button(dialog(desktop), '设计单')).toHaveAttribute('aria-pressed', 'true')
  await button(dialog(desktop), '取消').click()
  await expect(desktop.locator('.record-row').filter({ hasText: '周五结算' })).toContainText('3 天后预计')
  await capture(desktop, 'detail')
  await navigate(desktop, '收入总览')
  const preview = desktop.locator('.receivables-preview')
  await button(row(preview, '提案尾款'), '确认到账').click()
  await expect(preview).toContainText('530.00')
  await button(desktop, '撤销').click()
  await expect(preview).toContainText('620.00')
  await desktop.locator('.hero-metrics').getByRole('button', { name: /待收款/ }).click()
  await expect(desktop).toHaveURL(/#\/receivables$/)
  await verifyAndCapture(desktop)

  await signIn(desktop, true)
  const phone = await newDevice(browser, true)
  await signIn(phone, false)
  await verifyAndCapture(phone)

  await navigate(phone, '日历账本')
  await expect(button(phone, today).locator('.cal-due-dot')).toBeVisible()
  await button(phone, today).click()
  const cal = phone.locator('.cal-detail')
  await cal.getByRole('heading', { name: '本日预计到账' }).waitFor()
  await expect(cal).toContainText('跨期尾款')
  await capture(phone, 'calendar')
  const dueRow = cal.locator('.record-row').filter({ hasText: '跨期尾款' })
  await button(dueRow, '确认到账').click()
  await expect(dueRow).toHaveCount(0)
  const undo = button(phone, '撤销')
  await undo.waitFor()
  await phone.waitForTimeout(4100)
  await undo.click()
  await expect(dueRow).toHaveCount(1)

  await navigate(phone, '待收款')
  const list = phone.locator('.receivables-view')
  const weekly = row(list, '周五结算')
  await weekly.getByTitle('编辑 周五结算').click()
  await expect(expected(phone)).toHaveValue('2026-12-11')
  await expected(phone).fill('2026-12-20')
  await button(dialog(phone), '保存修改').click()
  await expect(weekly).toContainText('12月20日预计')
  await sync(phone)
  await sync(desktop)
  await expect(row(desktop.locator('.receivables-view'), '周五结算')).toContainText('12月20日预计')
  await weekly.getByRole('button', { name: /删除/ }).click()
  await expect(weekly).toHaveCount(0)
  await button(phone, '撤销').click()
  await expect(weekly).toHaveCount(1)

  await button(weekly, '已收到').click()
  await expect(list).toContainText('420.00')
  await button(phone, '撤销').waitFor()
  await button(phone, '撤销').waitFor({ state: 'detached', timeout: 6100 })
  await expect(list).toContainText('920.00')
  assert.deepEqual(errors, [])
  assert.deepEqual(cloud.errors, [])
  console.log('v1.2.0 通过：桌面/手机三主题、快速记待收、自然日、历史尾款、类型与周期、日历到账、五秒撤销及双端日期往返。')
} finally {
  await browser?.close()
  await server.close()
}
