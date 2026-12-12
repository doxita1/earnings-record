import { useMemo, useState, type RefObject } from 'react'
import { BookMinus, Download, Pencil, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { getTodayDateString } from '../domain/dateUtils'
import { exportRunawaysToCsv } from '../domain/exportImport'
import type { computeRunawaysSummary } from '../domain/runaways'
import type { OrderType, RunawayRecord } from '../domain/types'
import { download } from './download'
import { Money } from './LedgerPanels'
import { useModalAction } from './Modal'
import '../themes/runaways.css'

interface RunawaysViewProps {
  summary: ReturnType<typeof computeRunawaysSummary>
  types: readonly OrderType[]
  recentDays: number
  searchInput?: RefObject<HTMLInputElement | null>
  onAdd: () => void
  onEdit: (record: RunawayRecord) => void
  onDelete: (record: RunawayRecord) => void
}

export function RunawaysView({ summary, types, recentDays, searchInput, onAdd, onEdit, onDelete }: RunawaysViewProps) {
  const [query, setQuery] = useState('')
  const exportAction = useModalAction()
  const typeMap = useMemo(() => new Map(types.map(type => [type.id, type])), [types])
  const keyword = query.trim().toLowerCase()
  const visible = useMemo(() => keyword ? summary.records.filter(record =>
    [record.client, record.note, record.typeId && typeMap.get(record.typeId)?.name]
      .some(value => value?.toLowerCase().includes(keyword))
  ) : summary.records, [keyword, summary.records, typeMap])

  return <div className="runaways-view">
    <div className="runaway-toolbar">
      <label className="runaway-search"><Search size={17}/>
        <input ref={searchInput} type="search" aria-label="搜索跑单记录" placeholder="搜索客户、备注或类型"
          value={query} onChange={event => setQuery(event.target.value)}/>
      </label>
      <div className="runaway-tools">
        <button className="runaway-export" disabled={exportAction.busy} title={keyword ? '导出当前搜索结果' : '导出全部跑单记录'}
          onClick={() => void exportAction.run(() => download(exportRunawaysToCsv(visible, types),
            'text/csv;charset=utf-8', 'MikuLedger-runaways-' + getTodayDateString() + '.csv'))}>
          <Download size={16}/>导出 CSV
        </button>
        <button className="runaway-add" onClick={onAdd}><Plus size={17}/>记一笔跑单</button>
      </div>
    </div>
    {exportAction.error && <p className="inline-error" role="alert">{exportAction.error}</p>}
    <div className="runaway-kpis">
      <section className="panel runaway-loss">
        <h2><BookMinus size={18}/>累计跑单损失</h2>
        <div className="runaway-total"><strong><Money cents={summary.totalLossCents}/></strong><span>共 {summary.count} 笔</span></div>
        <p>最近 {recentDays} 天 <b><Money cents={summary.recentLossCents}/></b><span> · {summary.recentCount} 笔</span></p>
      </section>
      <section className="panel runaway-overview">
        <h2><ShieldCheck size={18}/>避坑概览</h2>
        <dl><div><dt>最近一次被跑单</dt><dd>{summary.latestDate ?? '暂无'}</dd></div>
          <div><dt>最高单笔损失</dt><dd><Money cents={summary.maxLossCents}/></dd></div></dl>
        <p>跑单金额仅作损失记录，不计入总收入与待收款。</p>
      </section>
    </div>
    <section className="panel runaway-ledger" aria-label="跑单明细">
      <header><h2>跑单明细 <span className="count">{visible.length}</span></h2></header>
      {visible.length > 0 && <div className="runaway-column-titles" aria-hidden="true">
        <span>被跑单日期</span><span>客户 / 备注</span><span>接单类型</span><span>跑单金额</span><span/>
      </div>}
      {visible.map(record => {
        const type = record.typeId ? typeMap.get(record.typeId) : undefined
        const name = record.client || record.note || record.date
        return <article className="runaway-row" key={record.id}>
          <button className="runaway-edit" onClick={() => onEdit(record)} title={'编辑 ' + name} aria-label={'编辑 ' + name + ' 的跑单记录'}>
            <time dateTime={record.date}>{record.date}</time>
            <span className="runaway-details"><strong>{record.client || (record.note ? record.note : '未填写客户')}</strong>
              {record.note && record.client && <small>{record.note}</small>}</span>
            <span className="runaway-type">{type && <i className="dot" style={{ background: type.color }}/>}
              {type?.name ?? (record.typeId ? '历史类型' : '不指定')}{type?.deletedAt && '（归档）'}</span>
            <b className="runaway-amount"><Money cents={record.amountCents}/></b>
            <span className="runaway-pencil"><Pencil size={14}/></span>
          </button>
          <button className="icon-btn runaway-delete" title={'删除 ' + name} onClick={() => onDelete(record)}><Trash2 size={16}/></button>
        </article>
      })}
      {!visible.length && <p className="runaway-empty">{keyword ? '没有找到匹配的跑单记录。' : '暂无跑单记录。'}</p>}
    </section>
  </div>
}
