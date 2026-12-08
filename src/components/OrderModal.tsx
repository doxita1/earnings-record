import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Bookmark, Check, Copy, Pencil, PenLine, Trash2 } from 'lucide-react'
import { getTodayDateString, shiftDateString } from '../domain/dateUtils'
import { formatCentsShort, parseYuanToCents } from '../domain/moneyUtils'
import { copyOrderForToday } from '../domain/orderDraft'
import { getQuickExpectedDates } from '../domain/receivables'
import type { OrderInput, OrderRecord, OrderTemplate, OrderType, TemplateInput } from '../domain/types'
import { Modal, useModalAction } from './Modal'
import { entryDraft, OrderFields, type EntryDraft } from './OrderFields'

interface OrderModalProps {
  orderTypes: readonly OrderType[]
  templates: readonly OrderTemplate[]
  orders: readonly OrderRecord[]
  initialTypeId?: string
  initialPending?: boolean
  initialDate?: string
  initialOrder?: OrderInput
  order?: OrderRecord
  onCopy: (input: OrderInput) => void
  onSave: (input: OrderInput, templateName?: string) => void | Promise<void>
  onSaveTemplate: (input: TemplateInput, id: string) => void | Promise<void>
  onDeleteTemplate: (id: string) => void | Promise<void>
  onClose: () => void
}

function frequentClients(orders: readonly OrderRecord[]): string[] {
  const clients = new Map<string, { count: number; latest: string }>()
  for (const order of orders) {
    const name = order.client.trim()
    if (order.deletedAt || !name) continue
    const rank = clients.get(name) ?? { count: 0, latest: '' }
    rank.count++
    const lastOrder = order.date + '/' + order.createdAt
    if (lastOrder > rank.latest) rank.latest = lastOrder
    clients.set(name, rank)
  }
  return [...clients].sort(([a, left], [b, right]) =>
    right.count - left.count || right.latest.localeCompare(left.latest) || a.localeCompare(b, 'zh-CN')
  ).slice(0, 5).map(([name]) => name)
}

export function OrderModal({ orderTypes, templates, orders, initialTypeId, initialPending, initialDate, initialOrder, order,
  onCopy, onSaveTemplate, onDeleteTemplate, onSave, onClose }: OrderModalProps) {
  const [view, setView] = useState<'order' | 'manage' | 'edit'>('order')
  const types = orderTypes.filter(type => !type.deletedAt || (view === 'order' && type.id === order?.typeId))
  const [draft, setDraft] = useState(() => {
    const initial = entryDraft(order ?? initialOrder, types.find(type => type.id === initialTypeId)?.id ?? types[0]?.id)
    if (initialPending && !order && !initialOrder) {
      initial.status = 'pending'
      initial.expectedPayDate = getQuickExpectedDates(getTodayDateString()).week
    }
    return initial
  })
  const [date, setDate] = useState(() => order?.date ?? initialOrder?.date ?? initialDate ?? getTodayDateString())
  const [expanded, setExpanded] = useState(false)
  const [saveAsTemplate, setSaveAsTemplate] = useState(false)
  const [name, setName] = useState<string | undefined>()
  const [applied, setApplied] = useState('')
  const [editing, setEditing] = useState<{ template: OrderTemplate; draft: EntryDraft; name: string }>()
  const [confirmDelete, setConfirmDelete] = useState('')
  const clients = useMemo(() => frequentClients(orders), [orders])
  const visible = templates.filter(template => !template.deletedAt)
  const { busy, error, setError, run } = useModalAction()
  const amountInput = useRef<HTMLInputElement>(null)
  const editNameInput = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const templateNameLimit = 64
  const fallbackName = (draft.title.trim() || types.find(type => type.id === draft.typeId)?.name || '').slice(0, templateNameLimit)

  useLayoutEffect(() => {
    scroll.current?.scrollTo(0, 0)
    const focus = view === 'edit' ? editNameInput.current : view === 'order' ? amountInput.current :
      scroll.current?.querySelector<HTMLButtonElement>('button') ?? scroll.current
    focus?.focus({ preventScroll: true })
  }, [view])

  function show(next: typeof view) {
    setView(next)
    setError('')
    setConfirmDelete('')
  }

  function update(fields: Partial<EntryDraft>) {
    if (view === 'edit' && editing) setEditing({ ...editing, draft: { ...editing.draft, ...fields } })
    else {
      setApplied('')
      setDraft({ ...draft, ...fields })
    }
  }

  function useTemplate(template: OrderTemplate) {
    setDraft({ ...entryDraft(template), expectedPayDate: template.status === 'pending' ? getQuickExpectedDates(getTodayDateString()).week : null })
    setApplied(template.id)
    setError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      const current = view === 'edit' && editing ? editing.draft : draft
      let amountCents: number
      try {
        amountCents = parseYuanToCents(current.amount)
        if (amountCents <= 0) throw new Error('接单金额必须大于零')
      } catch (cause) {
        amountInput.current?.focus()
        throw cause
      }
      if (!types.some(type => type.id === current.typeId)) throw new Error('请选择有效的接单类型')
      const values = { typeId: current.typeId, amountCents, title: current.title.trim(),
        note: current.note.trim(), client: current.client.trim(), status: current.status }
      if (view === 'edit' && editing) {
        if (!editing.name.trim()) {
          editNameInput.current?.focus()
          throw new Error('请输入模板名称')
        }
        await onSaveTemplate({ ...values, name: editing.name.trim() }, editing.template.id)
        show('manage')
      } else {
        if (!date) throw new Error('请选择接单日期')
        await onSave({ ...values, date: shiftDateString(date, 0), expectedPayDate: current.expectedPayDate }, !order && saveAsTemplate ? name?.trim() || fallbackName : undefined)
      }
    })
  }

  const editingTemplate = view === 'edit' ? editing : undefined
  const heading = view === 'manage' ? '管理模板' : editingTemplate ? '编辑模板' : order ? '编辑接单记录' : draft.status === 'pending' ? '记一笔待收' : '记一笔'

  return <Modal title={heading} mark={view === 'order' ? <PenLine size={20} /> : <Bookmark size={20} />}
    busy={busy} onClose={onClose}>
    {view === 'manage' ? <>
      <div className="lm-scroll lm-template-list" ref={scroll} tabIndex={-1}>
        {visible.length === 0 && <p className="lm-hint">暂无常用模板</p>}
        {visible.map(template => {
          const type = orderTypes.find(item => item.id === template.typeId)
          return <div className="lm-template-item" key={template.id}>
            <div className="lm-template-info">
              <strong>{template.name}</strong>
              <small>{type && !type.deletedAt ? type.name : '类型已删除，请重新选择'} · ¥{formatCentsShort(template.amountCents)}</small>
            </div>
            {confirmDelete === template.id ? <div className="lm-delete-confirm">
              <button type="button" disabled={busy} onClick={() => setConfirmDelete('')}>保留</button>
              <button type="button" disabled={busy} className="lm-confirm-delete" onClick={() => void run(async () => {
                await onDeleteTemplate(template.id)
                setConfirmDelete('')
              })}>确认删除</button>
            </div> : <>
              <button type="button" className="lm-template-icon" aria-label={'编辑模板 ' + template.name} disabled={busy}
                onClick={() => { setEditing({ template, draft: entryDraft(template), name: template.name }); show('edit') }}>
                <Pencil size={16} aria-hidden="true" />
              </button>
              <button type="button" className="lm-template-icon" aria-label={'删除模板 ' + template.name} disabled={busy}
                onClick={() => setConfirmDelete(template.id)}><Trash2 size={16} aria-hidden="true" /></button>
            </>}
          </div>
        })}
      </div>
      <div className="lm-footer">
        {error && <p className="lm-error" role="alert">{error}</p>}
        <div className="lm-actions"><button type="button" className="lm-primary" disabled={busy}
          onClick={() => show('order')}>返回记账</button></div>
      </div>
    </> : <form className="lm-form" onSubmit={submit} noValidate>
      <div className="lm-scroll" ref={scroll}>
        <fieldset className="lm-fields" disabled={busy}>
          {view === 'order' && visible.length > 0 && <section className="lm-template-strip" aria-label="常用模板">
            <div className="lm-template-heading"><span className="lm-label"><Bookmark size={14} />常用模板</span>
              <button type="button" onClick={() => show('manage')}>管理模板</button></div>
            <div className="lm-template-chips">
              {visible.map(template => {
                const available = types.some(type => !type.deletedAt && type.id === template.typeId)
                return <button key={template.id} type="button" aria-pressed={applied === template.id} disabled={!available}
                  title={available ? template.name : '请在管理模板中重新选择接单类型'} onClick={() => useTemplate(template)}>
                  <span>{template.name}</span><small> · ¥{formatCentsShort(template.amountCents)}</small>
                </button>
              })}
            </div>
          </section>}
          {editingTemplate && <label className="lm-field"><span>模板名称</span>
            <input className="lm-input" ref={editNameInput} name="templateName" value={editingTemplate.name} maxLength={templateNameLimit}
              onChange={event => setEditing({ ...editingTemplate, name: event.target.value })} /></label>}
          <OrderFields draft={editingTemplate?.draft ?? draft} types={types} clients={clients} update={update}
            setError={setError} amountInput={amountInput} date={date} onDate={editingTemplate ? undefined : setDate}
            expanded={Boolean(editingTemplate) || expanded} onExpand={editingTemplate ? undefined : () => setExpanded(!expanded)} />
        </fieldset>
      </div>
      <div className="lm-footer">
        {error && <p className="lm-error" role="alert">{error}</p>}
        {view === 'order' && !order && saveAsTemplate && <label className="lm-field lm-template-name"><span>模板名称</span>
          <input className="lm-input" name="templateName" value={name ?? fallbackName} maxLength={templateNameLimit}
            placeholder={fallbackName} disabled={busy} onChange={event => setName(event.target.value)} /></label>}
        <div className="lm-actions lm-order-actions">
          {view === 'order' && order && <button type="button" className="lm-copy" disabled={busy}
            onClick={() => onCopy(copyOrderForToday(order))}><Copy size={15} aria-hidden="true" />复制为今日新单</button>}
          {view === 'order' && !order && <label className="lm-save-template">
            <input type="checkbox" checked={saveAsTemplate} disabled={busy} onChange={event => setSaveAsTemplate(event.target.checked)} />
            <span aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
            存为常用模板
          </label>}
          <button type="button" className="lm-secondary" disabled={busy}
            onClick={editingTemplate ? () => show('manage') : onClose}>取消</button>
          <button type="submit" className="lm-primary" disabled={busy || !types.length}>
            <Check size={17} aria-hidden="true" />{busy ? '正在保存…' : editingTemplate ? '保存模板' : order ? '保存修改' : draft.status === 'pending' ? '保存待收' : '保存记录'}
          </button>
        </div>
      </div>
    </form>}
  </Modal>
}
