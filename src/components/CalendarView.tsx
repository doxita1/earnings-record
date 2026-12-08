import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { calendarMonth, nextMonth } from '../domain/calendarUtils'
import type { OrderRecord, OrderType } from '../domain/types'
import { Money } from './LedgerPanels'
import { RecordRow, type RecordActions } from './RecordList'

interface CalendarProps extends RecordActions {
  today: string
  records: OrderRecord[]
  types: OrderType[]
  onAdd: (typeId: string | undefined, date: string) => void
}

export function CalendarView({ today, records, types, onAdd, ...actions }: CalendarProps) {
  const [selected, select] = useState(today)
  const [typeId, filter] = useState('')
  const month = selected.slice(0, 7)
  const grid = useMemo(() => calendarMonth(month, records, typeId), [month, records, typeId])
  const day = grid.find(cell => cell.date === selected)!
  const scheduled = useMemo(() => {
    const byDate = new Map<string, OrderRecord[]>()
    for (const order of records) {
      if (order.deletedAt || order.status !== 'pending' || !order.expectedPayDate || (typeId && order.typeId !== typeId)) continue
      const entries = byDate.get(order.expectedPayDate)
      if (entries) entries.push(order)
      else byDate.set(order.expectedPayDate, [order])
    }
    return byDate
  }, [typeId, records])
  const visible = records.filter(order => !order.deletedAt && order.date === selected && (!typeId || order.typeId === typeId))
  const due = scheduled.get(selected) ?? []
  const renderOrder = (order: OrderRecord) => <RecordRow key={order.id} order={order} today={today}
    type={types.find(type => type.id === order.typeId)} {...actions}/>
  return <>
    <div className="cal-tools">
      <button aria-label="上个月" onClick={() => select(nextMonth(month, -1) + '-01')}><ChevronLeft/></button>
      <h2>{month.slice(0, 4)}年{month.slice(5)}月</h2>
      <button aria-label="下个月" onClick={() => select(nextMonth(month, 1) + '-01')}><ChevronRight/></button>
      <button onClick={() => select(today)}>回到今天</button>
      <select aria-label="日历接单类型" value={typeId} onChange={event => filter(event.target.value)}>
        <option value="">全部类型</option>
        {types.filter(type => !type.deletedAt).map(type => <option value={type.id} key={type.id}>{type.name}</option>)}
      </select>
    </div>
    <div className="panel cal-kpis">
      <div><small>本月总收入</small><strong><Money cents={grid.reduce((sum, cell) => sum + cell.total, 0)}/></strong></div>
      <div><small>本月单数</small><strong>{grid.reduce((sum, cell) => sum + cell.count, 0)}</strong></div>
      <div><small>有收入天数</small><strong>{grid.filter(cell => cell.count).length}</strong></div>
      <div><small>最高单日收入</small><strong><Money cents={Math.max(...grid.map(cell => cell.total))}/></strong></div>
    </div>
    <div className="cal-layout">
      <section className="panel cal-grid">
        {Array.from('一二三四五六日', label => <small key={label}>周{label}</small>)}
        {grid.map(cell => {
          const count = scheduled.get(cell.date)?.length
          return <button key={cell.date} aria-label={cell.date} title={count ? count + ' 笔预计到账' : undefined}
            aria-pressed={cell.date === selected} aria-current={cell.date === today ? 'date' : undefined}
            data-out={!cell.date.startsWith(month)} onClick={() => select(cell.date)}
            style={{backgroundColor: 'color-mix(in srgb,var(--accent) ' + cell.heat * 8 + '%,var(--surface-soft))'}}>
            <b>{Number(cell.date.slice(-2))}</b>
            {count && <i className="cal-due-dot" aria-hidden="true"/>}
            {cell.total > 0 && <small>¥{cell.total >= 100000 ? (cell.total / 100000).toFixed(1) + 'k' : Number((cell.total / 100).toFixed(2))}</small>}
          </button>
        })}
        {grid.some(cell => scheduled.has(cell.date)) && <span className="cal-due-key"><i className="cal-due-dot"/>预计到账</span>}
      </section>
      <section className="panel cal-detail">
        <small>选中日明细</small><h2>{selected}</h2><strong><Money cents={day.total}/></strong>
        <p>{day.count} 单 · 已收 <Money cents={day.paid}/> · 待结算 <Money cents={day.pending}/></p>
        <button className="primary-btn" onClick={() => onAdd(typeId || undefined, selected)}><Plus size={16}/>为这一天记一笔</button>
        {visible.map(renderOrder)}
        {!visible.length && <p>这一天还没有接单记录。</p>}
        {due.length > 0 && <section className="calendar-due">
          <div className="calendar-due-heading"><h3>本日预计到账</h3>
            <span>{due.length} 笔 · <Money cents={due.reduce((sum, order) => sum + order.amountCents, 0)}/></span>
          </div>
          {due.map(renderOrder)}
        </section>}
      </section>
    </div>
  </>
}
