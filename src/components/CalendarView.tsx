import { useMemo,useState } from 'react'
import { ChevronLeft,ChevronRight,Plus } from 'lucide-react'
import { calendarMonth,nextMonth } from '../domain/calendarUtils'
import type { OrderRecord,OrderType } from '../domain/types'
import { Money } from './LedgerPanels'
import { RecordRow,type RecordActions } from './RecordList'

export function CalendarView({today,records,types,onAdd,...actions}:RecordActions & {today:string;records:OrderRecord[];types:OrderType[];onAdd:(typeId:string|undefined,date:string)=>void}) {
  const [selected,select]=useState(today),[typeId,filter]=useState(''), month=selected.slice(0,7)
  const grid=useMemo(()=>calendarMonth(month,records,typeId),[month,records,typeId]), day=grid.find(cell=>cell.date===selected)!
  const visible=records.filter(order=>order.date===selected && (!typeId||order.typeId===typeId))
  return <><div className="cal-tools"><button aria-label="上个月" onClick={()=>select(nextMonth(month,-1)+'-01')}><ChevronLeft/></button><h2>{month.slice(0,4)}年{month.slice(5)}月</h2><button aria-label="下个月" onClick={()=>select(nextMonth(month,1)+'-01')}><ChevronRight/></button><button onClick={()=>select(today)}>回到今天</button><select aria-label="日历接单类型" value={typeId} onChange={event=>filter(event.target.value)}><option value="">全部类型</option>{types.filter(type=>!type.deletedAt).map(type=><option value={type.id} key={type.id}>{type.name}</option>)}</select></div>
  <div className="panel cal-kpis">{[['本月总收入',<Money cents={grid.reduce((sum,cell)=>sum+cell.total,0)}/>],['本月单数',grid.reduce((sum,cell)=>sum+cell.count,0)],['有收入天数',grid.filter(cell=>cell.count).length],['最高单日收入',<Money cents={Math.max(...grid.map(cell=>cell.total))}/>]].map(([title,value])=><div key={String(title)}><small>{title}</small><strong>{value}</strong></div>)}</div>
  <div className="cal-layout"><section className="panel cal-grid">{Array.from('一二三四五六日',label=><small key={label}>周{label}</small>)}{grid.map(cell=><button key={cell.date} aria-label={cell.date} aria-pressed={cell.date===selected} aria-current={cell.date===today?'date':undefined} data-out={!cell.date.startsWith(month)} style={{backgroundColor:'color-mix(in srgb,var(--accent) '+cell.heat*8+'%,var(--surface-soft))'}} onClick={()=>select(cell.date)}><b>{Number(cell.date.slice(-2))}</b>{cell.total>0&&<small>¥{cell.total>=100000?(cell.total/100000).toFixed(1)+'k':Number((cell.total/100).toFixed(2))}</small>}</button>)}</section>
  <section className="panel cal-detail"><small>选中日明细</small><h2>{selected}</h2><strong><Money cents={day.total}/></strong><p>{day.count} 单 · 已收 <Money cents={day.paid}/> · 待结算 <Money cents={day.pending}/></p><button className="primary-btn" onClick={()=>onAdd(typeId||undefined,selected)}><Plus size={16}/>为这一天记一笔</button>{visible.map(order=><RecordRow key={order.id} order={order} type={types.find(type=>type.id===order.typeId)} {...actions}/>)}{!visible.length&&<p>这一天还没有接单记录。</p>}</section></div></>
}
