import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Banknote, CircleDollarSign, Clock3, Headphones, Layers3, ListMusic, Pencil, Plus, ReceiptText, Target, Wallet, Waves } from 'lucide-react'
import { computeGoalProgress, type GoalSettings } from '../domain/goal'
import { formatCents, formatCentsShort } from '../domain/moneyUtils'
import type { OrderRecord, OrderType } from '../domain/types'
import type { computeRecentWindowStats } from '../domain/stats'
import type { computeReceivablesSummary } from '../domain/receivables'
import '../themes/receivables-components.css'
import { HeadsetArt, Equalizer } from './Brand'
import { TypeIcon } from './TypeIcon'

export type Stats = ReturnType<typeof computeRecentWindowStats>
export function typeStyle(color: string) { return { '--type-color': color } as CSSProperties }
export function TypeBadge({ type, small = false }: { type?: OrderType; small?: boolean }) {
  return <span aria-hidden="true" className={'type-badge' + (small ? ' small' : '')} style={typeStyle(type?.color ?? '#699393')}><TypeIcon icon={type?.icon ?? 'layers'} size={small ? 18 : 22} strokeWidth={1.85}/></span>
}
export const percentage = (n: number) => Number(n.toFixed(1)) + '%'
export function Money({ cents }: { cents: number }) {
  return <span className="money"><span className="currency">¥</span>{formatCents(cents)}</span>
}
interface HeroProps {
  stats: Stats
  settings: GoalSettings
  orders: readonly OrderRecord[]
  feedbackId: number
  onGoal: () => void
  onAdd: () => void
  onAddPending: () => void
  onReceivables: () => void
  summary: ReturnType<typeof computeReceivablesSummary>
}

export function SummaryHero({ stats, settings, orders, feedbackId, onGoal, onAdd, onAddPending, onReceivables, summary }: HeroProps) {
  const goal = useMemo(() => computeGoalProgress(settings, stats, orders), [settings, stats, orders])
  const reached = goal?.reached ?? false
  const previous = useRef({ feedbackId, reached })
  const [pulse, setPulse] = useState(0)
  useEffect(() => {
    if (feedbackId !== previous.current.feedbackId || (reached && !previous.current.reached)) {
      setPulse(count => count + 1)
    }
    previous.current = { feedbackId, reached }
  }, [feedbackId, reached])
  const scope = settings.goalScope === 'month' ? '本月' : '最近 ' + stats.range.days + ' 天'
  return <section className="summary-hero" aria-label="全部接单收入">
    <div className="hero-upper">
      <Equalizer key={pulse} feedback={pulse > 0}/><HeadsetArt/>
      <div className="hero-main">
        <div className="hero-label"><Wallet size={17}/>最近 {stats.range.days} 天 · 全部接单总收入</div>
        <div className="hero-value"><Money cents={stats.allTypesTotalCents}/></div>
        <div className="order-entry-actions">
          <button className="hero-add" onClick={onAdd}><Plus size={17} strokeWidth={2.6}/>记一笔</button>
          <button className="hero-pending-add" onClick={onAddPending}><Plus size={17}/>记待收</button>
        </div>
      </div>
    </div>
    <div className={'hero-metrics' + (goal ? '' : ' without-goal')}>
      <div><span><ReceiptText/>总单数</span><strong>{stats.allTypesOrderCount}<small> 单</small></strong></div>
      <div><span><Waves/>日均收入</span><strong><Money cents={stats.allTypesDailyAverageCents}/></strong></div>
      <div><span><i className="dot paid"/>已收款</span><strong><Money cents={stats.paidCents}/></strong></div>
      <div className="pending-metric"><button onClick={onReceivables} title="查看全部待收款">
        <span><i className="dot pending"/>待收款<ArrowRight size={13}/></span><strong><Money cents={stats.pendingCents}/></strong>
        {summary.totalPendingCents > stats.pendingCents && <small>全部待收 <Money cents={summary.totalPendingCents}/></small>}
      </button></div>
      {!goal && <button className="goal-setup" onClick={onGoal}><Target size={14}/>设定阶段目标</button>}
    </div>
    {goal && <button className="hero-goal" onClick={onGoal} title="修改阶段目标">
      <span className="goal-readout">
        <span className="goal-caption"><Target size={14}/><span>{scope}目标 <b>¥{formatCentsShort(settings.goalCents)}</b><span className="goal-percent"> · 已完成 {goal.percent}%</span></span></span>
        {goal.reached ? <span className="goal-reached">目标已达成 <b>♪</b></span> : <span className="goal-remaining">还差 ¥{formatCents(goal.remainingCents)}</span>}
      </span>
      <span className="goal-track" role="progressbar" aria-label={scope + '目标进度'} aria-valuemin={0}
        aria-valuemax={100} aria-valuenow={Math.min(100, goal.percent)} aria-valuetext={'已完成 ' + goal.percent + '%'}>
        <i style={{ width: Math.min(100, goal.percent) + '%' }}/>
      </span>
    </button>}
  </section>
}

interface GridProps {
  types: OrderType[]
  stats: Stats
  onOpen: (id: string) => void
  onEdit: (type: OrderType) => void
  onAddOrder: (id: string) => void
  onAddType: () => void
}
export function TypeGrid({types, stats, onOpen, onEdit, onAddOrder, onAddType}: GridProps) {
  const values = new Map(stats.typeStats.map(row => [row.typeId, row]))
  return <section className="type-section">
    <div className="section-heading"><div><Layers3/><h2>接单类型</h2><span className="count">{types.length}</span></div><span className="section-aside">最近 {stats.range.days} 天</span></div>
    <div className="type-grid">{types.map(type => {
      const row = values.get(type.id)
      return <article key={type.id} className="type-card" style={typeStyle(type.color)}>
        <button className="type-cover" onClick={() => onOpen(type.id)} aria-label={'查看' + type.name + '详情'}/>
        <div className="type-card-head"><TypeBadge type={type}/><div className="card-actions">
          <button className="icon-btn" title={'编辑' + type.name} onClick={() => onEdit(type)}><Pencil size={14}/></button>
          <button className="icon-btn" title={'为' + type.name + '记一笔'} onClick={() => onAddOrder(type.id)}><Plus size={17}/></button>
        </div></div>
        <h3>{type.name}</h3><strong className="type-value"><Money cents={row?.totalCents ?? 0}/></strong>
        <div className="type-meta"><span>{row?.orderCount ?? 0} 单</span><span>占比 {percentage(row?.sharePercent ?? 0)}</span></div>
        <div className="meter"><i style={{width: percentage(row?.sharePercent ?? 0)}}/></div>
      </article>
    })}<button className="new-type-card" onClick={onAddType}><span><Plus size={23}/></span>新建接单类型</button></div>
  </section>
}

export function RecentPanel({ orders, types, onAll, onEdit, onDemo, demoAvailable, busy }: {
  orders: OrderRecord[]; types: OrderType[]; onAll: () => void; onEdit: (order: OrderRecord) => void; onDemo: () => void; demoAvailable: boolean; busy: boolean
}) {
  return <section className="panel recent-panel">
    <div className="panel-heading"><div><Clock3/><h2>最近接单</h2></div><button className="text-btn" onClick={onAll}>查看全部<ArrowRight size={14}/></button></div>
    {orders.length ? <div className="preview-list">{orders.slice(0, 3).map(order => {
      const type = types.find(t => t.id === order.typeId)
      return <button key={order.id} className="preview-row" onClick={() => onEdit(order)}><TypeBadge type={type} small/>
        <span className="preview-name"><strong>{order.title || type?.name || '接单记录'}</strong><small>{order.date}{order.client && ' · ' + order.client}</small></span>
        <span className={'status-mini ' + order.status}>{order.status === 'paid' ? '已收款' : '待收款'}</span><b><Money cents={order.amountCents}/></b>
      </button>
    })}</div> : <div className="empty-preview">
      <div className="empty-illustration" aria-hidden="true"><span/><ReceiptText size={33} strokeWidth={1.35}/><i><Plus size={12}/></i></div>
      <strong>暂无接单记录</strong><p>{demoAvailable ? '记下第一笔收入，或先体验演示账本。' : '这个统计周期还没有收入记录。'}</p>
      {demoAvailable && <button className="demo-link" disabled={busy} onClick={onDemo}>体验演示数据<ArrowUpRight size={14}/></button>}
    </div>}
  </section>
}

export function SharePanel({stats, types}: {stats: Stats; types: OrderType[]}) {
  const rows = stats.typeStats.map(row => ({...row, type: types.find(t => t.id === row.typeId)}))
    .filter(row => row.type?.deletedAt === null || row.orderCount > 0)
  let angle = 0
  const stops = rows.filter(row => row.totalCents > 0).map(row => {
    const start = angle
    angle += row.totalCents / stats.allTypesTotalCents * 360
    return (row.type?.color ?? '#7e9690') + ' ' + start + 'deg ' + angle + 'deg'
  })
  return <section className="panel share-panel">
    <div className="panel-heading"><div><CircleDollarSign/><h2>收入构成</h2></div><span className="section-aside">按类型</span></div>
    <div className="share-body"><div className="donut" style={stops.length ? {background: 'conic-gradient(' + stops.join(',') + ')'} : undefined}>
      <div><strong>{stats.allTypesOrderCount}</strong><small>总单数</small></div>
    </div><div className="legend">{rows.length ? rows.map(row => <div key={row.typeId}>
      <i className="dot" style={{background: row.type?.color}}/><span>{row.type?.name ?? '历史类型'}{row.type?.deletedAt ? '（归档）' : ''}</span><b>{percentage(row.sharePercent)}</b>
    </div>) : <small>暂无接单类型</small>}</div></div>
  </section>
}

export function DetailCards({type, stats}: {type: OrderType; stats: Stats}) {
  return <div className="detail-kpis">
    <section className="detail-primary" style={typeStyle(type.color)}><div className="detail-kpi-label"><ArrowDownLeft size={18}/>最近 {stats.range.days} 天 · {type.name}收入</div>
      <strong><Money cents={stats.selectedTypeTotalCents}/></strong><div className="detail-foot"><span>{stats.selectedTypeOrderCount} 单</span><span>单均 ¥{formatCentsShort(stats.selectedTypeAverageCents)}</span><b>占比 {percentage(stats.selectedTypeSharePercent)}</b></div>
      <IncomeSplit paid={stats.selectedTypePaidCents} pending={stats.selectedTypePendingCents}/>
    </section><section className="detail-secondary"><div className="detail-kpi-label"><Banknote size={18}/>同期 {stats.range.days} 天 · 全部类型收入</div>
      <strong><Money cents={stats.allTypesTotalCents}/></strong><div className="compare-meter"><i style={{width: percentage(stats.selectedTypeSharePercent), background: type.color}}/></div>
      <div className="compare-legend"><span>全部 {stats.allTypesOrderCount} 单</span><span>本类占 {percentage(stats.selectedTypeSharePercent)}</span></div>
      <IncomeSplit paid={stats.paidCents} pending={stats.pendingCents}/></section>
  </div>
}

function IncomeSplit({paid, pending}: {paid: number; pending: number}) {
  return <div className="detail-income-split">
    <span>已收 <b><Money cents={paid}/></b></span>
    <span>待收 <b><Money cents={pending}/></b></span>
  </div>
}

export function LocalStatus() {
  return <div className="local-status"><div><Headphones size={18}/></div><span><b>本地账本</b><small><i className="dot paid"/>离线可用</small></span><ListMusic size={17}/></div>
}
