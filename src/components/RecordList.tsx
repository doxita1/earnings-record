import { useMemo, useState, type RefObject } from 'react'
import { CalendarDays, Check, ChevronDown, ListFilter, Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react'
import type { OrderRecord, OrderType } from '../domain/types'
import { formatDateLabel, isDateInRange, shiftDateString } from '../domain/dateUtils'
import { describeExpectedDate } from '../domain/receivables'
import { Money, TypeBadge, type Stats } from './LedgerPanels'

export interface RecordActions {
  onEdit: (order: OrderRecord) => void
  onToggle: (order: OrderRecord) => void
  onDelete: (order: OrderRecord) => void
}
interface Props extends RecordActions {
  searchInput: RefObject<HTMLInputElement | null>
  initialDate?: string
  records: OrderRecord[]
  types: OrderType[]
  range: Stats['range']
  today: string
  onAdd: (date?: string) => void
  onAddPending: () => void
}

export function RecordRow({order,type,today,onEdit,onToggle,onDelete}:RecordActions & {order:OrderRecord; today:string; type?:OrderType}) {
  const expected = order.status === 'pending' ? describeExpectedDate(order.expectedPayDate, today) : null
  return <div className="record-row" key={order.id}>
          <button className="record-info" title="编辑记录" onClick={() => onEdit(order)}><TypeBadge type={type} small/>
            <span><strong>{order.title || type?.name || '接单记录'}<Pencil size={12}/></strong>
              <small>{[(type?.name ?? '历史类型') + (type?.deletedAt ? '（已归档）' : ''), order.client, order.note].filter(Boolean).join(' · ')}</small>
              {expected && <span className="record-expected" data-level={expected.level}>
                {order.expectedPayDate && expected.level !== 'upcoming' && <time dateTime={order.expectedPayDate}>预计 {order.expectedPayDate.slice(5)} · </time>}
                {expected.label}
              </span>}</span>
          </button>
          <button className={'status-btn ' + order.status} onClick={() => onToggle(order)} title={order.status === 'paid' ? '标为待收款' : '确认到账'}><Check size={13}/> {order.status === 'paid' ? '已收款' : '确认到账'}</button>
          <strong className="record-value"><Money cents={order.amountCents}/></strong><button className="icon-btn delete-record" title="删除记录" onClick={() => onDelete(order)}><Trash2 size={15}/></button>
        </div>
}

export function RecordList({records, types, range, today, onAdd, onAddPending, onEdit, onToggle, onDelete, searchInput, initialDate=''}: Props) {
  const [date, setDate] = useState(initialDate), [query,setQuery]=useState(''), [status,setStatus]=useState('')
  const [recentOnly, setRecentOnly] = useState(true)
  const [limit, setLimit] = useState(40)
  const yesterday = shiftDateString(today, -1)
  const names=useMemo(()=>new Map(types.map(type=>[type.id,type.name])),[types])
  const candidates=useMemo(()=>records.filter(order=>(!date || date===order.date) && (!recentOnly || isDateInRange(order.date,range)) && [order.title,order.client,order.note,names.get(order.typeId)].some(value=>value?.toLowerCase().includes(query.trim().toLowerCase()))),[records,date,recentOnly,range,names,query])
  const pending=candidates.reduce((sum,order)=>sum+(order.status==='pending'?order.amountCents:0),0)
  const filtered=candidates.filter(order=>!status||order.status===status)
  const groups = new Map<string, { orders: OrderRecord[]; cents: number }>()
  for (let i = 0; i < filtered.length; i++) {
    const order = filtered[i]
    if (i >= limit && !groups.has(order.date)) break
    const group = groups.get(order.date) ?? { orders: [], cents: 0 }
    group.cents += order.amountCents
    if (i < limit) group.orders.push(order)
    groups.set(order.date, group)
  }
  function chooseDate(value: string) {
    setDate(value); setLimit(40)
    if (value && !isDateInRange(value, range.startDate, range.endDate)) setRecentOnly(false)
  }
  return <section className="panel records-panel">
    <div className="panel-heading"><div><ReceiptText/><h2>接单明细</h2><span className="count">{filtered.length}</span></div>
      <div className="order-entry-actions">
        <button className="primary-btn" onClick={() => onAdd(date || undefined)}><Plus size={17}/>记一笔</button>
        <button className="list-pending-add" onClick={onAddPending}><Plus size={17}/>记待收</button>
      </div>
    </div>
    <div className="record-filters"><ListFilter size={17} aria-hidden="true"/><div className="filter-pills">
      {[['', '查看全部'], [today, '今天'], [yesterday, '昨天']].map(([value, label]) =>
        <button key={label} aria-pressed={date === value} onClick={() => chooseDate(value)}>{label}</button>)}</div>
      <label className="date-filter"><CalendarDays size={15}/><span>{date || '选择日期'}</span><input type="date" aria-label="筛选具体日期" value={date} min="0001-01-01" max="9999-12-31" onChange={e => chooseDate(e.target.value)}/></label>
      {date && <button className="text-btn" onClick={() => chooseDate('')}>清除筛选</button>}
      <label className="toggle-label"><input type="checkbox" checked={recentOnly} onChange={e => { setRecentOnly(e.target.checked); setLimit(40) }}/><i/>仅看最近 {range.days} 天</label>
    </div>
    <div className="search-tools"><label><input ref={searchInput} type="search" aria-label="搜索记录" placeholder="搜索标题、客户、备注" value={query} onChange={event=>{setQuery(event.target.value);setLimit(40)}}/>{query && <button onClick={()=>{setQuery('');searchInput.current?.focus()}}>清空</button>}</label><div className="filter-pills">{[['','全部'],['paid','已收款'],['pending','待结算']].map(([id,label])=><button key={id} aria-pressed={status===id} onClick={()=>{setStatus(id);setLimit(40)}}>{label}</button>)}</div>{pending>0 && <small>待收 <Money cents={pending}/></small>}<strong>共 {filtered.length} 单 · 合计 <Money cents={filtered.reduce((sum,order)=>sum+order.amountCents,0)}/></strong></div>
    {groups.size ? Array.from(groups, ([day, group]) => <div className="record-group" key={day}>
      <div className="group-label"><span>{formatDateLabel(day)} <small>{day}</small></span><b>当日小计 <Money cents={group.cents}/></b></div>
      {group.orders.map(order=><RecordRow key={order.id} order={order} today={today} type={types.find(type=>type.id===order.typeId)} {...{onEdit,onToggle,onDelete}}/>)}
    </div>) : <div className="records-empty"><ReceiptText size={30} strokeWidth={1.5}/><strong>没有符合条件的记录</strong>
      <button className="text-btn" onClick={() => onAdd(date || undefined)}><Plus size={15}/>{date ? '为这一天记一笔' : '记一笔'}</button></div>}
    {filtered.length > limit && <button className="load-more" onClick={() => setLimit(limit + 40)}>显示更多记录<ChevronDown size={16}/></button>}
  </section>
}
