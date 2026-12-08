import { Capacitor, registerPlugin } from '@capacitor/core'
import { useMemo, useState } from 'react'
import { Archive, Download } from 'lucide-react'
import { Modal, useModalAction } from './Modal'
import { exportCsv, exportBackup } from '../domain/exportImport'
import type { LedgerSnapshot } from '../domain/types'
import type { RecentDaysRange } from '../domain/dateUtils'

const backupFiles=registerPlugin<{save:(options:{content:string;mime:string;name:string})=>Promise<void>}>('BackupFiles')
async function download(content:string, mime:string, name:string) {
  if(Capacitor.getPlatform()==='android')return backupFiles.save({content,mime:mime.split(';')[0],name})
  const url=URL.createObjectURL(new Blob([content],{type:mime})), anchor=document.createElement('a')
  anchor.href=url; anchor.download=name; anchor.click(); setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export function DataModal({ledger,range,onClose,onImport}:{ledger:LedgerSnapshot;range:RecentDaysRange;onClose:()=>void;onImport:(backup:string)=>Promise<void>}) {
  const [all,setAll]=useState(false), action=useModalAction()
  const [typeId, setTypeId] = useState('')
  const exportTypes = useMemo(() => {
    const used = new Set(ledger.orders.filter(order => !order.deletedAt).map(order => order.typeId))
    return ledger.orderTypes.filter(type => !type.deletedAt || used.has(type.id))
  }, [ledger.orders, ledger.orderTypes])
  return <Modal title="数据备份" mark={<Archive/>} onClose={onClose} busy={action.busy}><div className="backup-body">
    <section><h3>导出收支明细</h3><p>CSV 表格，可用 Excel 或 WPS 打开。</p>
      <div className="csv-controls">
        <select aria-label="导出范围" value={all ? 'all' : 'recent'} onChange={event => setAll(event.target.value === 'all')}>
          <option value="recent">最近 {range.days} 天</option><option value="all">全部历史记录</option>
        </select>
        <select aria-label="导出类型" value={typeId} onChange={event => setTypeId(event.target.value)}>
          <option value="">全部类型</option>
          {exportTypes.map(type => <option key={type.id} value={type.id}>{type.name}{type.deletedAt && '（已删除）'}</option>)}
        </select>
        <button className="primary-btn" disabled={action.busy} onClick={() => action.run(() =>
          download(exportCsv(ledger, all ? undefined : range, typeId), 'text/csv;charset=utf-8', 'MikuLedger-' + range.endDate + '.csv'))}>
          <Download size={16}/>导出 CSV
        </button>
      </div>
    </section>
    <section><h3>完整账本</h3><p>包含全部类型、记录、常用模板与偏好设置。</p><button disabled={action.busy} onClick={()=>action.run(()=>download(exportBackup(ledger),'application/json','MikuLedger-backup-'+range.endDate+'.json'))}>导出 JSON 备份</button></section>
    <section><h3>合并恢复</h3><p>同一条记录保留较新版本，未出现在备份中的记录不变。</p><label className="import-file">选择 JSON 备份<input aria-label="选择 JSON 备份" type="file" disabled={action.busy} accept=".json,application/json" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void action.run(async()=>onImport(await file.text()))}}/></label>{action.error&&<p className="inline-error" role="alert">{action.error}</p>}</section>
  </div></Modal>
}
