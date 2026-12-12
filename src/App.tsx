import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, ChevronRight, CircleAlert, CircleHelp, LayoutDashboard, Menu, Moon, Palette, PanelLeft, Plus, ReceiptText, Sun, X } from 'lucide-react'
import { getTodayDateString } from './domain/dateUtils'
import { computeRecentWindowStats } from './domain/stats'
import { computeReceivablesSummary } from './domain/receivables'
import { computeRunawaysSummary } from './domain/runaways'
import { ReceivablesPreview, ReceivablesView } from './components/ReceivablesView'
import { HandCoins, BadgeAlert } from 'lucide-react'
import { RunawaysView } from './components/RunawaysView'
import { RunawayModal } from './components/RunawayModal'
import type { AppSettings, OrderInput, OrderRecord, OrderType, RunawayInput, RunawayRecord, SettingsPatch, TypeInput } from './domain/types'
import * as db from './storage/db'
import { Brand } from './components/Brand'
import { DetailCards, RecentPanel, SharePanel, SummaryHero, TypeBadge, TypeGrid } from './components/LedgerPanels'
import { Cloud, CloudCheck, CloudOff, RefreshCw } from 'lucide-react'
import { useSync } from './sync/useSync'
import { SyncModal } from './components/SyncModal'
import { PeriodControl } from './components/PeriodControl'
import { RecordList } from './components/RecordList'
import { OrderModal } from './components/OrderModal'
import { GoalModal } from './components/GoalModal'
import { ShortcutCard } from './components/ShortcutCard'
import { TypeModal } from './components/TypeModal'
import { Archive } from 'lucide-react'
import { DataModal } from './components/DataModal'
import { CalendarView } from './components/CalendarView'
import { TrendChart } from './components/TrendChart'
import './themes/ledger.css'
import './themes/workbench.css'
import './themes/receivables.css'

type Ledger = Awaited<ReturnType<typeof db.loadLedger>>
type NewOrder = { date?: string; initialPending?: boolean }
type Modal = ({ kind: 'order'; order?: OrderRecord; initialOrder?: OrderInput; typeId?: string } & NewOrder) | { kind: 'type'; type?: OrderType; nextOrder?: NewOrder } | { kind: 'runaway'; record?: RunawayRecord } | { kind: 'goal' | 'shortcuts' } | null
type Notice = { id: number; message: string; undo?: () => Promise<void>; error?: boolean }
const themes = [
  { id: 'miku-light', name: '初音晴空', Icon: Sun },
  { id: 'miku-dark', name: '初音霓虹', Icon: Moon },
  { id: 'minimal', name: '极简素雅', Icon: Palette },
] as const
const overview = '#/overview'
const ordersView = '#/orders'
const receivablesRoute = '#/receivables'
const runawaysRoute = '#/runaways'
const typeRoute = (id: string) => '#/types/' + encodeURIComponent(id)
const errorText = (e: unknown) => e instanceof Error && /[\u3400-\u9fff]/u.test(e.message) ? e.message : '账本操作失败，请检查本地存储空间并重试'

export default function App() {
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const [failure, setFailure] = useState('')
  const [today, setToday] = useState(getTodayDateString)
  const [route, setRoute] = useState(() => window.location.hash || overview)
  const [modal, setModal] = useState<Modal>(null)
  const [notices, setNotices] = useState<Notice[]>([])
  const [busyDemo, setBusyDemo] = useState(false)
  const [mobileMenu, setMobileMenu] = useState(false)
  const [feedbackId, setFeedbackId] = useState(0)
  const searchInput = useRef<HTMLInputElement>(null)
  const focusSearchAfterNavigation = useRef(false)
  const nextNotice = useRef(0)
  const generation = useRef(0)
  const settingsQueue = useRef(Promise.resolve())
  const notify = useCallback((message: string, undo?: () => Promise<void>, error = false) => {
    const id = ++nextNotice.current
    setNotices(items => [...items, { id, message, undo, error }])
    window.setTimeout(() => setNotices(items => items.filter(item => item.id !== id)), undo ? 5000 : 4000)
  }, [])
  const refresh = useCallback(async () => {
    const version = ++generation.current
    try {
      const data = await db.loadLedger()
      if (version === generation.current) { setLedger(data); setFailure('') }
    } catch (e) {
      if (version === generation.current) setFailure(errorText(e))
      throw e
    }
  }, [])
  const account=useSync(refresh)
  const [dataOpen,openData]=useState(false),[dayFilter,setDayFilter]=useState<{route:string;date:string;tick:number}|null>(null)
  const [syncOpen,openSync]=useState(false)
  function applyLedger(data: Ledger) {
    account.dirty()
    generation.current++
    setLedger(data)
    setFailure('')
  }
  useEffect(() => {
    const wake = () => { setToday(getTodayDateString()); void refresh().catch(() => undefined) }
    wake()
    const timer = window.setInterval(() => setToday(getTodayDateString()), 15000)
    window.addEventListener('focus', wake)
    window.addEventListener('storage', wake)
    const onRoute = () => { setRoute(location.hash || overview); setDayFilter(current=>current?.route===location.hash?current:null); setMobileMenu(false); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onRoute)
    return () => { clearInterval(timer); window.removeEventListener('focus', wake); window.removeEventListener('storage', wake); window.removeEventListener('hashchange', onRoute) }
  }, [refresh])
  const activeTypes = useMemo(() => (ledger?.orderTypes ?? []).filter(t => t.deletedAt === null).sort((a, b) => a.sortOrder - b.sortOrder), [ledger?.orderTypes])
  const records = useMemo(() => (ledger?.orders ?? []).filter(o => o.deletedAt === null).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)), [ledger?.orders])
  const type = activeTypes.find(t => typeRoute(t.id) === route)
  const allRecords = route === ordersView
  const calendar=route==='#/calendar'
  const receivables = route === receivablesRoute
  const runawaysPage = route === runawaysRoute
  const isHome = !allRecords && !type && !calendar && !receivables && !runawaysPage
  const title = type?.name ?? (runawaysPage ? '跑单记录' : receivables ? '待收款' : calendar ? '日历账本' : allRecords ? '接单记录' : '收入总览')
  const theme = ledger?.settings.theme ?? 'miku-light'
  const days = ledger?.settings.recentDays ?? 30
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())
  }, [theme])
  const stats = useMemo(() => ledger && computeRecentWindowStats(ledger.orders, ledger.orderTypes, days, type?.id ?? null, today), [ledger, days, type, today])
  const summary = useMemo(() => computeReceivablesSummary(records, today), [records, today])
  const runawaySummary = useMemo(() => computeRunawaysSummary(ledger?.runaways ?? [], days, today), [ledger?.runaways, days, today])
  function goto(hash: string) { setMobileMenu(false); if (location.hash !== hash) location.hash = hash }
  function persistSettings(patch: SettingsPatch) {
    const saving = settingsQueue.current.then(async () => applyLedger(await db.saveSettings(patch)))
    settingsQueue.current = saving.catch(() => undefined)
    return saving
  }
  function changeSettings(patch: SettingsPatch) {
    void persistSettings(patch).catch(e => notify(errorText(e), undefined, true))
  }
  async function saveGoal(patch: Pick<AppSettings, 'goalCents' | 'goalScope'>) {
    await persistSettings(patch)
    setModal(null)
  }
  const add = useCallback((id?: string, date?: string, initialPending = false) => {
    setModal(activeTypes.length ? { kind: 'order', typeId: id ?? type?.id, date, initialPending } : {kind: 'type', nextOrder: { date, initialPending }})
    setMobileMenu(false)
  }, [activeTypes.length, type?.id])
  useEffect(() => {
    if (focusSearchAfterNavigation.current && searchInput.current) {
      focusSearchAfterNavigation.current = false
      searchInput.current.focus()
    }
  }, [route])
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      const element = e.target
      if (e.key === 'Escape') setMobileMenu(false)
      if (!ledger || modal || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || (element instanceof HTMLElement && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)))) return
      if (syncOpen || dataOpen) return
      if (e.key.toLowerCase() === 's') { e.preventDefault(); if(account.state.user) void account.sync(); else openSync(true) }
      if (e.key.toLowerCase() === 'n') { e.preventDefault(); add() }
      if (e.key.toLowerCase() === 'p') { e.preventDefault(); add(undefined, undefined, true) }
      if (e.key.toLowerCase() === 'r') { e.preventDefault(); setMobileMenu(false); setModal({kind: 'runaway'}) }
      if (e.key === '?' || e.key.toLowerCase() === 'g') {
        e.preventDefault()
        setMobileMenu(false)
        setModal({ kind: e.key === '?' ? 'shortcuts' : 'goal' })
      }
      if (e.key === '/') {
        e.preventDefault()
        setMobileMenu(false)
        if (searchInput.current) searchInput.current.focus()
        else {
          focusSearchAfterNavigation.current = true
          location.hash = ordersView
        }
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [ledger, modal, add, syncOpen, dataOpen, account.sync, account.state.user])
  async function saveOrder(input: OrderInput, templateName?: string) {
    const editing = modal?.kind === 'order' ? modal.order : undefined
    applyLedger(await db.saveOrder(input, editing?.id, templateName))
    if (!editing) setFeedbackId(id => id + 1)
    setModal(null)
    notify(editing ? '接单记录已更新' : templateName ? '已记入账本并保存模板' : '已记入账本')
  }
  async function saveType(input: TypeInput) {
    const current = modal?.kind === 'type' ? modal : null
    const saved = await db.saveOrderType(input, current?.type?.id)
    applyLedger(saved)
    const newType = current?.nextOrder ? saved.orderTypes.find(t => t.deletedAt === null && t.name === input.name.trim()) : undefined
    setModal(current?.nextOrder ? {kind: 'order', typeId: newType?.id, ...current.nextOrder} : null)
    notify(current?.type ? '接单类型已更新' : '接单类型已创建')
  }
  async function saveRunaway(input: RunawayInput) {
    const record = modal?.kind === 'runaway' ? modal.record : undefined
    applyLedger(await db.saveRunaway(input, record?.id))
    setModal(null)
    notify(record ? '跑单记录已更新' : '跑单记录已保存')
  }
  async function removeRunaway(record: RunawayRecord) {
    try {
      applyLedger(await db.deleteRunaway(record.id))
      notify('跑单记录已删除', async () => { applyLedger(await db.restoreRunaway(record.id)) })
    } catch (e) { notify(errorText(e), undefined, true) }
  }
  async function convertOrder(order: OrderRecord) {
    try {
      const result = await db.convertOrderToRunaway(order.id, getTodayDateString())
      applyLedger(result.ledger)
      notify('待收款已转为跑单记录', async () => {
        applyLedger(await db.undoConvertOrderToRunaway(order.id, result.runaway.id))
      })
    } catch (e) { notify(errorText(e), undefined, true) }
  }
  async function removeType(item: OrderType) {
    applyLedger(await db.deleteOrderType(item.id))
    setModal(null)
    if (type?.id === item.id) goto(overview)
    notify('接单类型已删除，历史收入已保留', async () => { applyLedger(await db.restoreOrderType(item.id)) })
  }
  async function removeOrder(item: OrderRecord) {
    try {
      applyLedger(await db.deleteOrder(item.id))
      notify('接单记录已删除', async () => { applyLedger(await db.restoreOrder(item.id)) })
    } catch (e) { notify(errorText(e), undefined, true) }
  }
  async function toggleStatus(item: OrderRecord) {
    try {
      applyLedger(await db.setOrderStatus(item.id, item.status === 'paid' ? 'pending' : 'paid'))
      notify(item.status === 'pending' ? '已确认到账' : '已标为待收款', async () => {
        applyLedger(await db.setOrderStatus(item.id, item.status))
      })
    } catch (e) { notify(errorText(e), undefined, true) }
  }
  async function demo() {
    setBusyDemo(true)
    try { applyLedger(await db.seedDemoOrders()); notify('演示记录已写入账本') }
    catch (e) { notify(errorText(e), undefined, true) }
    finally { setBusyDemo(false) }
  }
  if (!ledger || !stats) return <main className="boot-screen"><Brand/><p role="status">{failure || '正在打开本地账本…'}</p>{failure && <button onClick={() => void refresh().catch(() => undefined)}>重新打开</button>}</main>
  const inPeriod = records.filter(o => o.date >= stats.range.startDate && o.date <= stats.range.endDate)
  const editOrder = (order: OrderRecord) => setModal({kind: 'order', order})
  const addPending = (id?: string) => add(id, undefined, true)
  const openReceivables = () => goto(receivablesRoute)
  const trend=<TrendChart key={route+days} stats={stats} type={type} onDay={date=>{const target=type?route:ordersView;setDayFilter({route:target,date,tick:Date.now()});goto(target);requestAnimationFrame(()=>document.querySelector('.records-panel')?.scrollIntoView({block:'start'}))}}/>
  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={e => {e.preventDefault(); document.getElementById('main-content')?.focus()}}>跳到主要内容</a>
    {mobileMenu && <button className="mobile-shade" aria-label="收起导航" onClick={() => setMobileMenu(false)}/>}
    <aside className={'sidebar' + (mobileMenu ? ' open' : '')}>
      <div className="side-brand"><Brand/><button className="mobile-menu-close icon-btn" aria-label="收起导航" onClick={() => setMobileMenu(false)}><X size={20}/></button></div>
      <nav aria-label="主导航"><div className="nav-label">工作台</div>
        <button className={'nav-item' + (isHome ? ' active' : '')} aria-current={isHome ? 'page' : undefined} onClick={() => goto(overview)}><LayoutDashboard/>收入总览</button>
        <button className={'nav-item' + (allRecords ? ' active' : '')} aria-current={allRecords ? 'page' : undefined} onClick={() => goto(ordersView)}><ReceiptText/>接单记录</button>
        <button className={'nav-item' + (receivables ? ' active' : '')} aria-label="待收款" aria-current={receivables ? 'page' : undefined} onClick={openReceivables}><HandCoins/>待收款{summary.pendingCount > 0 && <span className="receivable-count">{summary.pendingCount}</span>}</button>
        <button className={'nav-item' + (runawaysPage ? ' active' : '')} aria-label="跑单记录" aria-current={runawaysPage ? 'page' : undefined} onClick={() => goto(runawaysRoute)}><BadgeAlert/>跑单记录{runawaySummary.count > 0 && <span className="runaway-count">{runawaySummary.count}</span>}</button>
        <button className={'nav-item'+(calendar?' active':'')} aria-current={calendar?'page':undefined} onClick={()=>goto('#/calendar')}><CalendarDays/>日历账本</button>
        <button className="nav-item" onClick={()=>{setMobileMenu(false);openData(true)}}><Archive/>数据备份</button>
        <div className="nav-separator"/><div className="nav-label with-action">接单类型<button className="icon-btn" title="添加接单类型" onClick={() => {setMobileMenu(false); setModal({kind: 'type'})}}><Plus size={16}/></button></div>
        {activeTypes.map(t => <button key={t.id} className={'nav-item type-nav' + (type?.id === t.id ? ' active' : '')} aria-current={type?.id === t.id ? 'page' : undefined} onClick={() => goto(typeRoute(t.id))}><i className="dot" style={{background: t.color}}/>{t.name}</button>)}
      </nav><div className="local-status"><Cloud size={18}/>
        <button className="sync-entry" aria-label="账号与同步" onClick={() => { setMobileMenu(false); openSync(true) }}>
          <b>{account.state.user?.displayName ?? '本地模式'}</b><small>{account.status}</small>
        </button>
        {account.state.user && <button className="icon-btn" aria-label="立即同步" disabled={account.busy} onClick={account.sync}>
          <RefreshCw size={16} className={account.busy ? 'sync-spin' : ''}/>
        </button>}
        <button className="icon-btn shortcut-help" title="快捷键（?）" aria-label="快捷键" onClick={() => setModal({kind:'shortcuts'})}><CircleHelp size={17}/></button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="crumb"><PanelLeft size={17}/><span>我的账本</span><ChevronRight size={13}/><strong>{title}</strong></div>
        <div className="mobile-brand"><button className="icon-btn" aria-label="展开导航" aria-expanded={mobileMenu} onClick={() => setMobileMenu(true)}><Menu size={20}/></button><Brand/></div>
        <div className="topbar-tools"><span className="header-date"><CalendarDays size={15}/>{new Intl.DateTimeFormat('zh-CN', { year:'numeric', month:'long', day:'numeric', weekday:'short' }).format(new Date(today + 'T12:00:00'))}</span>
          <button className="icon-btn sync-mobile" aria-label={'账号与同步：'+account.status} onClick={()=>openSync(true)}>{account.busy?<RefreshCw className="sync-spin"/>:account.status==='待同步'?<CloudOff size={18}/>:account.state.user?<CloudCheck size={18}/>:<Cloud size={18}/>}</button>
          <div className="segmented theme-switch" aria-label="主题选择">{themes.map(({id, name, Icon}) => <button key={id} title={name} aria-label={name} aria-pressed={theme === id} onClick={() => changeSettings({theme: id})}><Icon size={16}/>{theme === id && <span>{name}</span>}</button>)}</div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        {failure && <div className="inline-error" role="alert">{failure}</div>}
        {type && <button className="back-link" onClick={() => goto(overview)}><ArrowLeft size={16}/>返回所有接单类型</button>}
        <div className="page-heading"><div><div className="page-title">{type && <TypeBadge type={type}/>}<h1>{title}</h1></div>
          <div className="date-range"><CalendarDays size={14}/>{runawaysPage ? '全部历史记录' : receivables ? '截至 ' + today : calendar?'按日查看收入与回款':stats.range.startDate+' ~ '+stats.range.endDate}</div></div>
          {!calendar && !receivables && !runawaysPage && <PeriodControl days={days} anchor={today} onChange={recentDays => changeSettings({recentDays})}/>}
        </div>
        {runawaysPage ? <RunawaysView summary={runawaySummary} types={ledger.orderTypes} recentDays={days} searchInput={searchInput} onAdd={() => setModal({kind:'runaway'})} onEdit={record => setModal({kind:'runaway', record})} onDelete={removeRunaway}/> :
          receivables ? <ReceivablesView today={today} records={records} types={ledger.orderTypes} summary={summary} stats={stats} onAdd={addPending} onEdit={editOrder} onSettle={toggleStatus} onDelete={removeOrder} onConvert={convertOrder}/> : calendar ? <CalendarView today={today} records={records} types={ledger.orderTypes} onAdd={add} onEdit={editOrder} onDelete={removeOrder} onToggle={toggleStatus}/> : isHome ? <>
          <SummaryHero stats={stats} orders={ledger.orders} settings={ledger.settings} onAdd={() => add()} onGoal={() => setModal({kind:'goal'})} feedbackId={feedbackId} onAddPending={() => addPending()} onReceivables={openReceivables} summary={summary}/>
          <ReceivablesPreview today={today} types={ledger.orderTypes} summary={summary} runawayCount={runawaySummary.count} runawayLossCents={runawaySummary.totalLossCents} onAdd={() => addPending()} onOpen={openReceivables} onEdit={editOrder} onSettle={toggleStatus}/>
          <TypeGrid types={activeTypes} stats={stats} onOpen={id => goto(typeRoute(id))} onEdit={t => setModal({kind: 'type', type: t})} onAddOrder={add} onAddType={() => setModal({kind: 'type'})}/>
          {trend}
          <div className="overview-panels"><RecentPanel orders={inPeriod} types={ledger.orderTypes} onAll={() => goto(ordersView)} onEdit={editOrder} onDemo={() => void demo()} busy={busyDemo} demoAvailable={records.length === 0 && activeTypes.length > 0}/>
            <SharePanel stats={stats} types={ledger.orderTypes}/></div>
        </> : <>
          {type && <DetailCards stats={stats} type={type}/>}
          {type&&trend}
          <RecordList key={route+(dayFilter?.route===route?dayFilter.tick:'')} searchInput={searchInput} initialDate={dayFilter?.route===route?dayFilter.date:undefined} records={type ? records.filter(o => o.typeId === type.id) : records} types={ledger.orderTypes} range={stats.range} today={today} onAdd={d => add(type?.id, d)} onAddPending={() => addPending(type?.id)} onEdit={editOrder} onDelete={o => void removeOrder(o)} onToggle={o => void toggleStatus(o)}/>
        </>}
      </main>
    </div>
    <nav className="bottom-nav" aria-label="移动快捷导航"><button className={isHome ? 'chosen' : ''} onClick={() => goto(overview)}><LayoutDashboard size={20}/>总览</button>
      <button className={calendar?'chosen':''} onClick={()=>goto('#/calendar')}><CalendarDays size={20}/>日历</button>
      <button className="bottom-add" onClick={() => add()}><i><Plus size={19}/></i>记一笔</button><button className={allRecords ? 'chosen' : ''} onClick={() => goto(ordersView)}><ReceiptText size={20}/>记录</button></nav>
    {dataOpen&&<DataModal ledger={ledger} range={stats.range} onClose={()=>openData(false)} onImport={async data=>{applyLedger(await db.importBackupSnapshot(data));openData(false);notify('备份已合并到账本')}}/>}
    {syncOpen&&<SyncModal account={account} onClose={()=>openSync(false)}/>}
    {modal?.kind === 'goal' && <GoalModal settings={ledger.settings} onClose={() => setModal(null)} onSave={saveGoal}/>}
    {modal?.kind === 'shortcuts' && <ShortcutCard onClose={() => setModal(null)}/>}
    {modal?.kind === 'runaway' && <RunawayModal record={modal.record} today={today} orderTypes={ledger.orderTypes} runaways={runawaySummary.records} orders={records} onClose={() => setModal(null)} onSave={saveRunaway}/>}
    {modal?.kind === 'order' && <OrderModal key={modal.order ? 'edit-' + modal.order.id : 'new'} orderTypes={ledger.orderTypes} templates={ledger.templates} orders={records} initialTypeId={modal.typeId} initialDate={modal.date} initialOrder={modal.initialOrder} initialPending={modal.initialPending} order={modal.order} onClose={() => setModal(null)} onSave={saveOrder}
      onCopy={initialOrder => setModal({ kind: 'order', initialOrder })}
      onSaveTemplate={async (input, id) => { applyLedger(await db.saveTemplate(input, id)) }}
      onDeleteTemplate={async id => { applyLedger(await db.deleteTemplate(id)) }}/>}
    {modal?.kind === 'type' && <TypeModal type={modal.type} orderTypes={activeTypes} onClose={() => setModal(null)} onSave={saveType} onDelete={modal.type ? () => removeType(modal.type!) : undefined}/>}
    <div className="toasts" aria-live="polite">{notices.map(n => <div key={n.id} className={'toast' + (n.error ? ' error' : '')}>{n.error ? <CircleAlert size={17}/> : <Check size={17}/>}<span>{n.message}</span>{n.undo && <button onClick={() => {
      setNotices(items => items.filter(item => item.id !== n.id))
      void n.undo?.().then(() => notify('操作已撤销')).catch(e => notify(errorText(e), undefined, true))
    }}>撤销</button>}</div>)}</div>
  </div>
}
