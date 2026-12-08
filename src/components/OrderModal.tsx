import { useId, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, PenLine, SlidersHorizontal } from 'lucide-react'
import { getTodayDateString, shiftDateString } from '../domain/dateUtils'
import { addCents, formatCentsShort, parseYuanToCents } from '../domain/moneyUtils'
import type { OrderInput, OrderRecord, OrderStatus, OrderType } from '../domain/types'
import { Modal, useModalAction } from './Modal'
import { TypeIcon } from './TypeIcon'

interface OrderModalProps {
  orderTypes: readonly OrderType[]
  initialTypeId?: string
  initialDate?: string
  order?: OrderRecord
  onSave: (input: OrderInput) => void | Promise<void>
  onClose: () => void
}

const quickAmounts = [50, 100, 200, 500]
const quickDates = ['今天', '昨天', '前天']

function amountText(cents: number) {
  return formatCentsShort(cents).replaceAll(',', '')
}

export function OrderModal({ orderTypes, initialTypeId, initialDate, order, onSave, onClose }: OrderModalProps) {
  const choices = orderTypes.filter((item) => item.deletedAt === null || item.id === order?.typeId)
  const today = getTodayDateString()
  const [amount, setAmount] = useState(order ? amountText(order.amountCents) : '')
  const [typeId, setTypeId] = useState(order?.typeId ?? choices.find((t) => t.id === initialTypeId)?.id ?? choices[0]?.id ?? '')
  const [date, setDate] = useState(order?.date ?? initialDate ?? today)
  const [title, setTitle] = useState(order?.title ?? '')
  const [note, setNote] = useState(order?.note ?? '')
  const [client, setClient] = useState(order?.client ?? '')
  const [status, setStatus] = useState<OrderStatus>(order?.status ?? 'paid')
  const [expanded, setExpanded] = useState(false)
  const amountInput = useRef<HTMLInputElement>(null)
  const extraId = useId()
  const { busy, error, setError, run } = useModalAction()

  function addAmount(yuan: number) {
    try {
      const currentCents = amount.trim() ? parseYuanToCents(amount) : 0
      setAmount(amountText(addCents(currentCents, yuan * 100)))
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '请输入有效金额')
      amountInput.current?.focus()
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      let amountCents: number
      try {
        amountCents = parseYuanToCents(amount)
        if (amountCents <= 0) throw new Error('接单金额必须大于零')
      } catch (cause) {
        amountInput.current?.focus()
        throw cause
      }
      if (!choices.some((t) => t.id === typeId)) throw new Error('请先创建并选择接单类型')
      if (!date) throw new Error('请选择接单日期')
      await onSave({ amountCents, typeId, date: shiftDateString(date, 0), title: title.trim(),
        note: note.trim(), client: client.trim(), status })
    })
  }

  return (
    <Modal title={order ? '编辑接单记录' : '记一笔'} mark={<PenLine size={20} />} busy={busy} onClose={onClose}>
      <form className="lm-form" onSubmit={submit} noValidate>
        <div className="lm-scroll">
          <fieldset className="lm-fields" disabled={busy}>
            <div className="lm-amount-panel">
              <label>
                <span className="lm-label">接单金额</span>
                <span className="lm-amount-row">
                  <span aria-hidden="true">¥</span>
                  <input ref={amountInput} data-initial-focus type="text" inputMode="decimal" name="amount"
                    autoComplete="off" value={amount} placeholder="0.00" aria-label="接单金额（元）"
                    onChange={(e) => { setAmount(e.target.value); setError('') }} />
                </span>
              </label>
              <div className="lm-additions" aria-label="快捷加额">
                {quickAmounts.map((v) => <button type="button" key={v} onClick={() => addAmount(v)}>+{v}</button>)}
              </div>
            </div>
            <fieldset className="lm-group">
              <legend>接单类型</legend>
              <div className="lm-options">
                {choices.map((t) => (
                  <button className="lm-chip" type="button" key={t.id} aria-pressed={typeId === t.id}
                    onClick={() => setTypeId(t.id)}>
                    <TypeIcon icon={t.icon} size={16} />
                    {t.name}{t.deletedAt !== null && '（已删除）'}
                  </button>
                ))}
                {!choices.length && <p className="lm-hint">请先在首页新建接单类型。</p>}
              </div>
            </fieldset>
            <fieldset className="lm-group">
              <legend>接单日期</legend>
              <div className="lm-date-row">
                <div className="lm-segments">
                  {quickDates.map((name, i) => {
                    const value = shiftDateString(today, -i)
                    return <button type="button" key={name} aria-pressed={date === value} onClick={() => setDate(value)}>{name}</button>
                  })}
                </div>
                <input className="lm-input lm-date" type="date" aria-label="具体日期" name="date"
                  value={date} min="0001-01-01" max="9999-12-31" onChange={(e) => setDate(e.target.value)} />
              </div>
            </fieldset>
            <div className="lm-extra">
              <button type="button" className="lm-disclosure" aria-expanded={expanded} aria-controls={extraId}
                onClick={() => setExpanded(!expanded)}>
                <SlidersHorizontal size={16} aria-hidden="true" /> 更多信息
                <span>{status === 'paid' ? '已收款' : '待结算'}</span>
                <ChevronDown size={16} aria-hidden="true" />
              </button>
              <div id={extraId} hidden={!expanded} className="lm-extra-fields">
                <label className="lm-field"><span>简短标题</span>
                  <input className="lm-input" name="title" value={title} placeholder="例如：品牌发布会提案"
                    onChange={(e) => setTitle(e.target.value)} />
                </label>
                <label className="lm-field"><span>客户名称</span>
                  <input className="lm-input" name="client" value={client} placeholder="选填"
                    onChange={(e) => setClient(e.target.value)} />
                </label>
                <label className="lm-field"><span>备注</span>
                  <textarea className="lm-input" name="note" rows={2} value={note} placeholder="选填"
                    onChange={(e) => setNote(e.target.value)} />
                </label>
                <fieldset className="lm-group">
                  <legend>收款状态</legend>
                  <div className="lm-segments lm-payment">
                    <button type="button" aria-pressed={status === 'paid'} onClick={() => setStatus('paid')}>已收款</button>
                    <button type="button" aria-pressed={status === 'pending'} onClick={() => setStatus('pending')}>待结算</button>
                  </div>
                </fieldset>
              </div>
            </div>
          </fieldset>
        </div>
        <div className="lm-footer">
          {error && <p className="lm-error" role="alert">{error}</p>}
          <div className="lm-actions">
            <button type="button" className="lm-secondary" disabled={busy} onClick={onClose}>取消</button>
            <button type="submit" className="lm-primary" disabled={busy || !choices.length}>
              <Check size={17} aria-hidden="true" />{busy ? '正在保存…' : order ? '保存修改' : '保存记录'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
