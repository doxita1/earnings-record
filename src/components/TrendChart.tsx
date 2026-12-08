import { useLayoutEffect,useMemo,useRef,useState } from 'react'
import { ChartNoAxesColumn, ChevronLeft, ChevronRight } from 'lucide-react'
import { shiftDateString } from '../domain/dateUtils'
import type { OrderType } from '../domain/types'
import { Money,type Stats } from './LedgerPanels'

export function TrendChart({stats,type,onDay}:{stats:Stats;type?:OrderType;onDay:(date:string)=>void}) {
  const ref=useRef<HTMLDivElement>(null), [width,resize]=useState(320),[offset,move]=useState(0),[highlight,choose]=useState<number|null>(null)
  useLayoutEffect(()=>{if(!ref.current)return;resize(ref.current.clientWidth);const observer=new ResizeObserver(([entry])=>resize(entry.contentRect.width));observer.observe(ref.current);return()=>observer.disconnect()},[])
  const bins=useMemo(()=>{
    const step=stats.range.days<=31?1:Math.ceil(stats.range.days/24)
    const result=Array.from({length:Math.ceil(stats.range.days/step)},(_,index)=>({start:shiftDateString(stats.range.startDate,index*step),end:shiftDateString(stats.range.startDate,Math.min(stats.range.days-1,(index+1)*step-1)),all:0,selected:0,count:0,selectedCount:0}))
    const points=step===1?stats.dailySeries:stats.activeDays
    for(const point of points){const index=Math.floor((Date.parse(point.date)-Date.parse(stats.range.startDate))/86400000/step),bucket=result[index], count=stats.counts.get(point.date);bucket.all+=point.allTypesTotalCents;bucket.selected+=point.selectedTypeTotalCents;bucket.count+=count?.all??0;bucket.selectedCount+=count?.selected??0}
    return result
  },[stats])
  const capacity = Math.max(1, Math.floor(width / 44))
  const end = Math.max(Math.min(capacity, bins.length), bins.length - offset)
  const start = Math.max(0, end - capacity)
  const shown = bins.slice(start, end), slot = width / shown.length
  const peak = Math.max(1, ...bins.map(bin => bin.all))
  const active = highlight !== null && highlight >= start && highlight < end ? bins[highlight] : shown.at(-1)!
  return <section className="panel trend">
    <div className="panel-heading"><div><ChartNoAxesColumn/><h2>收入趋势</h2></div><small>最近 {stats.range.days} 天</small></div>
    <div ref={ref} className="trend-plot">
      <svg width="100%" height="128" role="group" aria-label="收入趋势柱状图">
        <path d={'M0 124 H'+width} stroke="var(--border)"/>
        {shown.map((bin,index) => {
          const height = bin.all / peak * 118, front = bin.selected / peak * 118
          const select = () => choose(start + index)
          const open = () => { select(); if (bin.start === bin.end) onDay(bin.start) }
          return <g key={bin.start} tabIndex={0} role="button" aria-label={bin.start+' 全部收入 '+bin.all/100+' 元'}
            onFocus={select} onMouseEnter={select} onClick={() => window.matchMedia('(pointer:coarse)').matches ? select() : open()}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open() } }}>
            <rect x={index*slot} width={slot} height="128" fill="transparent"/>
            <rect x={(index+.16)*slot} y={123-height} width={slot*.68} height={height||1} rx="3" fill={type?'var(--muted)':'var(--accent)'} opacity={type?0.24:0.8}/>
            {type && <rect x={(index+.3)*slot} y={123-front} width={slot*.4} height={front} rx="2" fill={type.color}/>}
          </g>
        })}
      </svg>
      <div className="trend-axis"><span>{shown[0].start}</span>{shown.length>1 && <span>{shown.at(-1)!.end}</span>}</div>
    </div>
    <div className="trend-footer">
      <div className="trend-info">
        <strong>{active.start}{active.end!==active.start?' 至 '+active.end:''}</strong>
        <span>全部 <Money cents={active.all}/> · {active.count} 单</span>
        {type && <span>{type.name} <Money cents={active.selected}/> · {active.selectedCount} 单</span>}
      </div>
      {(active.start === active.end || capacity < bins.length) && <div className="trend-actions">
        {active.start === active.end && <button className="text-btn" onClick={() => onDay(active.start)}>查看当天记录</button>}
        {capacity < bins.length && <div className="chart-paging">
          <button aria-label="较早日期" disabled={start===0} onClick={() => move(Math.min(bins.length-capacity,offset+capacity))}><ChevronLeft/></button>
          <button aria-label="较晚日期" disabled={end===bins.length} onClick={() => move(Math.max(0,offset-capacity))}><ChevronRight/></button>
        </div>}
      </div>}
    </div>
  </section>
}
