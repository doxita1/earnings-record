import { useMemo, useState } from 'react'
import { ArrowRight, Check, HandCoins, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { computeReceivablesSummary, describeExpectedDate } from '../domain/receivables'
import type { OrderRecord, OrderType } from '../domain/types'
import { formatCents } from '../domain/moneyUtils'
import { Money, percentage, type Stats } from './LedgerPanels'

type Summary = ReturnType<typeof computeReceivablesSummary>
interface ReceivableListProps {
  today: string
  types: OrderType[]
  summary: Summary
  onEdit: (order: OrderRecord) => void
  onSettle: (order: OrderRecord) => void
}

function ReceivableRow({ order, type, today, onEdit, onSettle, onDelete, onConvert }: {
  order: OrderRecord
  type?: OrderType
  onDelete?: (order: OrderRecord) => void
  onConvert?: (order: OrderRecord) => void
} & Pick<ReceivableListProps, 'today' | 'onEdit' | 'onSettle'>) {
  const { level, label } = describeExpectedDate(order.expectedPayDate, today)
  const title = order.title || order.client || type?.name || '历史接单'
  const details = [type?.name, order.client].filter(value => value && value !== title)
  return <article className="receivable-row">
    <button className="receivable-edit" onClick={() => onEdit(order)} title={'编辑 ' + title}>
      <strong>{title}<Pencil size={12}/></strong>
      <small>{[...details, '接单 ' + order.date].join(' · ')}</small>
    </button>
    <span className={'receivable-due ' + level} title={order.expectedPayDate ?? undefined}>{label}</span>
    <b className="receivable-amount"><Money cents={order.amountCents}/></b>
    <div className="receivable-actions">
      <button className="receivable-settle" onClick={() => onSettle(order)}><Check size={15}/>{onDelete ? '已收到' : '确认到账'}</button>
      {onConvert && <button className="receivable-convert" onClick={() => onConvert(order)}>标为跑单</button>}
      {onDelete && <button className="icon-btn" onClick={() => onDelete(order)} title={'删除 ' + title}><Trash2 size={15}/></button>}
    </div>
  </article>
}

export function ReceivablesPreview({ summary, types, today, runawayCount, runawayLossCents, onAdd, onOpen, onEdit, onSettle }: ReceivableListProps & {
  runawayCount: number
  runawayLossCents: number
  onAdd: () => void
  onOpen: () => void
}) {
  return <section className="panel receivables-preview" aria-label="预收清单">
    <header className="receivable-heading">
      <div><h2><HandCoins size={18}/>待收款 / 预收清单</h2>
        <p>全部待收 <b><Money cents={summary.totalPendingCents}/></b> · {summary.pendingCount} 笔</p></div>
      <div className="receivable-actions">
        <button className="receivable-add" onClick={onAdd}><Plus size={16}/>{summary.pendingCount ? '记待收' : '记一笔待收'}</button>
        <button className="text-btn" onClick={onOpen}>查看全部<ArrowRight size={14}/></button>
      </div>
    </header>
    {summary.pendingOrders.slice(0, 4).map(order => <ReceivableRow key={order.id} order={order}
      type={types.find(t => t.id === order.typeId)} {...{ today, onEdit, onSettle }}/>)}
    {!summary.pendingCount && <p className="receivable-empty">暂无待收款。一周一结的订单可以记在这里。</p>}
    <footer className="runaway-preview-link"><a href="#/runaways">
      {runawayCount ? `跑单记录：${runawayCount} 笔 · ¥${formatCents(runawayLossCents)}` : '遇到客户跑单？记入跑单记录'}
      <ArrowRight size={14} aria-hidden="true"/>
    </a></footer>
  </section>
}

const groups = [
  ['overdue', '已逾期'], ['today', '今日预计'], ['soon', '即将到账'],
  ['upcoming', '后续预计'], ['none', '未设预计日期'],
] as const

export function ReceivablesView({ records, types, today, stats, summary, onAdd, onEdit, onSettle, onDelete, onConvert }: ReceivableListProps & {
  records: OrderRecord[]
  stats: Stats
  onAdd: (typeId?: string) => void
  onDelete: (order: OrderRecord) => void
  onConvert: (order: OrderRecord) => void
}) {
  const [filter, setFilter] = useState('')
  const [recent, setRecent] = useState(false)
  const filtered = useMemo(() => filter ? computeReceivablesSummary(records, today, filter) : summary, [records, today, filter, summary])
  const rows = useMemo(() => {
    const result = new Map<string, OrderRecord[]>()
    for (const order of filtered.pendingOrders) {
      const { level } = describeExpectedDate(order.expectedPayDate, today)
      if (!result.has(level)) result.set(level, [])
      result.get(level)!.push(order)
    }
    return result
  }, [filtered, today])
  const typeMap = useMemo(() => new Map(types.map(type => [type.id, type])), [types])
  const typeStats = stats.typeStats.find(row => row.typeId === filter)
  const paid = recent ? (filter ? typeStats?.paidCents ?? 0 : stats.paidCents) : filtered.totalPaidAllTimeCents
  const pending = recent ? (filter ? typeStats?.pendingCents ?? 0 : stats.pendingCents) : filtered.totalPendingCents
  const total = paid + pending
  const share = total ? 100 * pending / total : 0
  const archived = useMemo(() => new Set(records.map(order => order.typeId)), [records])
  return <div className="receivables-view">
    <div className="receivable-toolbar">
      <label>接单类型<select value={filter} aria-label="待收款类型" onChange={e => setFilter(e.target.value)}>
        <option value="">全部类型</option>
        {types.filter(type => !type.deletedAt || archived.has(type.id)).map(type =>
          <option key={type.id} value={type.id}>{type.name}{type.deletedAt ? '（已归档）' : ''}</option>)}
      </select></label>
      <button className="primary-btn" onClick={() => onAdd(typeMap.get(filter)?.deletedAt ? undefined : filter || undefined)}><Plus size={17}/>记待收</button>
    </div>
    <div className="receivable-kpis">
      <section className="panel receivable-balance">
        <h2><HandCoins size={18}/>当前全部待收</h2>
        <strong><Money cents={filtered.totalPendingCents}/></strong>
        <p>{filtered.pendingCount} 笔待收</p>
        <div className="receivable-reminders">
          <span>已逾期 <b>{filtered.overdueCount}</b> 笔</span>
          <span>今日预计 <b>{filtered.dueTodayCount}</b> 笔</span>
          <span>未来 7 天 <b>{filtered.dueSoonCount}</b> 笔</span>
        </div>
      </section>
      <section className="panel receivable-income">
        <h2><Wallet size={17}/>{recent ? '最近 ' + stats.range.days + ' 天总收入' : '累计总收入'}</h2>
        <strong><Money cents={total}/></strong>
        <p>已收款 <b><Money cents={paid}/></b></p>
        <div className="income-share"><span>待收占比 {percentage(share)}</span>
          <progress aria-label="待收占比" max={100} value={share}/></div>
        <div className="receivable-scope" aria-label="收入统计范围">
          <button aria-pressed={!recent} onClick={() => setRecent(false)}>累计全部</button>
          <button aria-pressed={recent} onClick={() => setRecent(true)}>最近 {stats.range.days} 天</button>
        </div>
      </section>
    </div>
    <section className="panel receivable-ledger" aria-label="待收明细">
      <header className="receivable-heading"><h2>待收明细 <span className="count">{filtered.pendingCount}</span></h2></header>
      {groups.map(([level, label]) => {
        const orders = rows.get(level)
        if (!orders) return null
        return <section className={'receivable-group ' + level} key={level}>
          <header><h3>{label}</h3><span>{orders.length} 笔</span></header>
          {orders.map(order => <ReceivableRow key={order.id} order={order} type={typeMap.get(order.typeId)}
            {...{ today, onEdit, onSettle, onDelete, onConvert }}/>)}
        </section>
      })}
      {!filtered.pendingCount && <p className="receivable-empty">{filter ? '该类型暂无待收款。' : '暂无待收款。'}</p>}
    </section>
  </div>
}
