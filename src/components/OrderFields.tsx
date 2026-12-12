import { useId, type RefObject } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { getTodayDateString, shiftDateString } from '../domain/dateUtils'
import { addCents, formatCentsShort, parseYuanToCents } from '../domain/moneyUtils'
import { getQuickExpectedDates } from '../domain/receivables'
import type { OrderInput, OrderType } from '../domain/types'
import { TypeIcon } from './TypeIcon'

export type EntryDraft = Omit<OrderInput, 'amountCents' | 'date'> & { amount: string; expectedPayDate: string | null }

function amountText(cents: number) {
  return formatCentsShort(cents).replaceAll(',', '')
}

export function AmountField({ label, amount, onChange, amountInput, setError }: {
  label: string
  amount: string
  onChange: (amount: string) => void
} & Pick<OrderFieldsProps, 'amountInput' | 'setError'>) {
  function addAmount(yuan: number) {
    try {
      const cents = amount.trim() ? parseYuanToCents(amount) : 0
      onChange(amountText(addCents(cents, yuan * 100)))
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '请输入有效金额')
      amountInput.current?.focus()
    }
  }
  return <div className="lm-amount-panel">
    <label>
      <span className="lm-label">{label}</span>
      <span className="lm-amount-row">
        <span aria-hidden="true">¥</span>
        <input ref={amountInput} data-initial-focus type="text" inputMode="decimal" name="amount"
          autoComplete="off" value={amount} placeholder="0.00" aria-label={label + '（元）'} aria-required="true"
          onChange={event => { onChange(event.target.value); setError('') }} />
      </span>
    </label>
    <div className="lm-additions" aria-label="快捷加额">
      {[50, 100, 200, 500].map(value =>
        <button type="button" key={value} onClick={() => addAmount(value)}>+{value}</button>)}
    </div>
  </div>
}

export function entryDraft(source: Omit<OrderInput, 'date'> | undefined, fallbackTypeId = ''): EntryDraft {
  return {
    amount: source ? amountText(source.amountCents) : '',
    typeId: source?.typeId ?? fallbackTypeId,
    title: source?.title ?? '',
    client: source?.client ?? '',
    note: source?.note ?? '',
    status: source?.status ?? 'paid',
    expectedPayDate: source?.expectedPayDate ?? null,
  }
}

interface OrderFieldsProps {
  draft: EntryDraft
  update: (fields: Partial<EntryDraft>) => void
  types: readonly OrderType[]
  amountInput: RefObject<HTMLInputElement | null>
  setError: (message: string) => void
  clients: readonly string[]
  expanded: boolean
  onExpand?: () => void
  date?: string
  onDate?: (date: string) => void
}

export function OrderFields({ draft, update, types, amountInput, setError, clients,
  expanded, onExpand, date, onDate }: OrderFieldsProps) {
  const today = getTodayDateString()
  const quickDates = getQuickExpectedDates(today)
  const choices = new Map<string, string[]>()
  for (const [value, label] of [[quickDates.week, '+7天'], [quickDates.friday, '最近周五'], [quickDates.monthEnd, quickDates.monthEndLabel]]) {
    choices.set(value, [...(choices.get(value) ?? []), label])
  }
  const extraId = useId()

  return <>
    <AmountField label="接单金额" amount={draft.amount} onChange={amount => update({ amount })} {...{ amountInput, setError }}/>
    <fieldset className="lm-group payment-group">
      <legend>收款状态</legend>
      <div className="lm-segments lm-payment">
        <button type="button" aria-pressed={draft.status === 'paid'} onClick={() => {
          if (draft.status !== 'paid') update({ status: 'paid', expectedPayDate: null })
        }}>已收款</button>
        <button type="button" aria-pressed={draft.status === 'pending'} onClick={() => {
          if (draft.status !== 'pending') update({ status: 'pending', expectedPayDate: quickDates.week })
        }}>待收款（预收）</button>
      </div>
    </fieldset>
    {onDate && draft.status === 'pending' && <fieldset className="lm-group expected-date-group">
      <legend>预计收款日期</legend>
      <div className="expected-date-inputs">
        <div className="lm-options">
          {Array.from(choices, ([value, labels]) => <button key={value} type="button" className="lm-chip"
            aria-pressed={draft.expectedPayDate === value} onClick={() => update({ expectedPayDate: value })}>
            {labels.join(' · ')}
          </button>)}
          <button type="button" className="lm-chip" aria-pressed={!draft.expectedPayDate}
            onClick={() => update({ expectedPayDate: null })}>待定</button>
        </div>
        <input className="lm-input lm-date" name="expectedPayDate" aria-label="预计收款日期" type="date"
          min="0001-01-01" max="9999-12-31" value={draft.expectedPayDate ?? ''}
          onChange={event => update({ expectedPayDate: event.target.value || null })}/>
      </div>
    </fieldset>}
    <fieldset className="lm-group">
      <legend>接单类型</legend>
      <div className="lm-options">
        {types.map(type => (
          <button className="lm-chip" type="button" key={type.id} aria-pressed={draft.typeId === type.id}
            onClick={() => update({ typeId: type.id })}>
            <TypeIcon icon={type.icon} size={16} />{type.name}{type.deletedAt && '（已删除）'}
          </button>
        ))}
        {!types.length && <p className="lm-hint">请先在首页新建接单类型。</p>}
      </div>
      {types.length > 0 && draft.typeId && !types.some(type => type.id === draft.typeId) &&
        <p className="lm-hint">原接单类型已删除，请选择其他类型。</p>}
    </fieldset>
    {onDate && <fieldset className="lm-group">
      <legend>接单日期</legend>
      <div className="lm-date-row">
        <div className="lm-segments">
          {['今天', '昨天', '前天'].map((name, i) => {
            const value = shiftDateString(today, -i)
            return <button type="button" key={name} aria-pressed={date === value} onClick={() => onDate(value)}>{name}</button>
          })}
        </div>
        <input className="lm-input lm-date" type="date" aria-label="具体日期" name="date"
          value={date} min="0001-01-01" max="9999-12-31" onChange={event => onDate(event.target.value)} />
      </div>
    </fieldset>}
    <div className={onExpand ? 'lm-extra' : undefined}>
      {onExpand && <button type="button" className="lm-disclosure" aria-expanded={expanded} aria-controls={extraId}
        onClick={onExpand}>
        <SlidersHorizontal size={16} aria-hidden="true" /> 更多信息
        <span>标题、客户、备注</span><ChevronDown size={16} aria-hidden="true" />
      </button>}
      <div id={extraId} hidden={!expanded} className="lm-extra-fields">
        <label className="lm-field"><span>简短标题</span>
          <input className="lm-input" name="title" value={draft.title} placeholder="例如：品牌发布会提案"
            onChange={event => update({ title: event.target.value })} />
        </label>
        <div>
          <label className="lm-field"><span>客户名称</span>
            <input className="lm-input" name="client" value={draft.client} placeholder="选填"
              onChange={event => update({ client: event.target.value })} />
          </label>
          {clients.length > 0 && <div className="lm-client-chips" role="group" aria-label="常用客户">
            {clients.map(client => <button key={client} type="button" title={client}
              aria-pressed={draft.client === client} onClick={() => update({ client })}>{client}</button>)}
          </div>}
        </div>
        <label className="lm-field"><span>备注</span>
          <textarea className="lm-input" name="note" aria-label="备注" rows={2} value={draft.note} placeholder="选填"
            onChange={event => update({ note: event.target.value })} />
        </label>
      </div>
    </div>
  </>
}
