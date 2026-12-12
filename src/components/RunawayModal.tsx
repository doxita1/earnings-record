import { useMemo, useRef, useState, type FormEvent } from 'react'
import { BookMinus, Check } from 'lucide-react'
import { parseLocalDate, shiftDateString } from '../domain/dateUtils'
import { formatCentsShort, parseYuanToCents } from '../domain/moneyUtils'
import { frequentClients } from '../domain/orderDraft'
import type { OrderRecord, OrderType, RunawayInput, RunawayRecord } from '../domain/types'
import { Modal, useModalAction } from './Modal'
import { AmountField } from './OrderFields'

interface RunawayModalProps {
  record?: RunawayRecord
  runaways: readonly RunawayRecord[]
  orders: readonly OrderRecord[]
  orderTypes: readonly OrderType[]
  today: string
  onClose: () => void
  onSave: (input: RunawayInput) => Promise<void>
}

export function RunawayModal({ record, runaways, orders, orderTypes, today, onClose, onSave }: RunawayModalProps) {
  const [amount, setAmount] = useState(record ? formatCentsShort(record.amountCents).replaceAll(',', '') : '')
  const [date, setDate] = useState(record?.date ?? today)
  const [client, setClient] = useState(record?.client ?? '')
  const [typeId, setTypeId] = useState(record?.typeId ?? '')
  const [note, setNote] = useState(record?.note ?? '')
  const amountInput = useRef<HTMLInputElement>(null)
  const { busy, error, setError, run } = useModalAction()
  const clients = useMemo(() => frequentClients([...runaways, ...orders]), [runaways, orders])
  const types = orderTypes.filter(type => !type.deletedAt || type.id === record?.typeId)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      let amountCents: number
      try {
        amountCents = parseYuanToCents(amount)
        if (amountCents <= 0) throw new Error('跑单金额必须大于零')
      } catch (cause) {
        amountInput.current?.focus()
        throw cause
      }
      parseLocalDate(date)
      await onSave({ amountCents, date, typeId: typeId || null, client: client.trim(), note: note.trim() })
    })
  }
  return <Modal title={record ? '编辑跑单记录' : '记一笔跑单'} mark={<BookMinus size={20}/>} busy={busy} onClose={onClose}>
    <form className="lm-form runaway-form" onSubmit={submit}>
      <div className="lm-scroll"><fieldset className="lm-fields" disabled={busy}>
        <AmountField label="跑单金额" amount={amount} onChange={setAmount} {...{ amountInput, setError }}/>
        <fieldset className="lm-group">
          <legend>被跑单日期</legend>
          <div className="lm-date-row">
            <div className="lm-segments">
              {['今天', '昨天', '前天'].map((label, index) => {
                const value = shiftDateString(today, -index)
                return <button key={label} type="button" aria-pressed={date === value} onClick={() => setDate(value)}>{label}</button>
              })}
            </div>
            <input className="lm-input lm-date" type="date" name="date" aria-label="被跑单日期" required
              min="0001-01-01" max="9999-12-31" value={date} onChange={event => setDate(event.target.value)}/>
          </div>
        </fieldset>
        <div className="runaway-optional">
          <div className="runaway-contact">
            <label className="lm-field"><span>跑单客户/账号</span>
              <input className="lm-input" name="client" aria-label="跑单客户/账号" placeholder="选填" value={client}
                onChange={event => setClient(event.target.value)}/>
            </label>
            <label className="lm-field"><span>关联接单类型</span>
              <select className="lm-input" name="typeId" aria-label="关联接单类型" value={typeId} onChange={event => setTypeId(event.target.value)}>
                <option value="">不指定</option>
                {types.map(type => <option value={type.id} key={type.id}>{type.name}{type.deletedAt && '（已归档）'}</option>)}
              </select>
            </label>
          </div>
          {clients.length > 0 && <div className="lm-client-chips" role="group" aria-label="历史客户">
            {clients.map(name => <button key={name} type="button" title={name} aria-pressed={client === name}
              onClick={() => setClient(name)}>{name}</button>)}
          </div>}
          <label className="lm-field runaway-note"><span>简短备注</span>
            <textarea className="lm-input" name="note" aria-label="简短备注" placeholder="例如：交稿后失联" rows={2}
              value={note} onChange={event => setNote(event.target.value)}/>
          </label>
        </div>
      </fieldset></div>
      <footer className="lm-footer">
        {error && <p className="lm-error" role="alert">{error}</p>}
        <div className="lm-actions">
          <button className="lm-secondary" type="button" disabled={busy} onClick={onClose}>取消</button>
          <button className="lm-primary" type="submit" disabled={busy}><Check size={17}/>{busy ? '正在保存…' : '保存跑单'}</button>
        </div>
      </footer>
    </form>
  </Modal>
}
