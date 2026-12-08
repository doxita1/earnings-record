import { useRef, useState, type FormEvent } from 'react'
import { Check, Pipette, Trash2 } from 'lucide-react'
import type { OrderType, TypeInput } from '../domain/types'
import { Modal, useModalAction } from './Modal'
import { TypeIcon, typeIcons } from './TypeIcon'

interface TypeModalProps {
  type?: OrderType
  orderTypes: readonly OrderType[]
  onSave: (input: TypeInput) => void | Promise<void>
  onDelete?: () => void | Promise<void>
  onClose: () => void
}

const palette = [
  { name: '初音青', value: '#39C5BB' }, { name: '发饰洋红', value: '#E83E8C' },
  { name: '晴空蓝', value: '#3B82F6' }, { name: '紫藤', value: '#9568D8' },
  { name: '杏橙', value: '#ED8B4C' }, { name: '暖金', value: '#D5A23E' },
  { name: '草木绿', value: '#63A96E' }, { name: '岩灰', value: '#788391' },
] as const

export function TypeModal({ type, orderTypes, onSave, onDelete, onClose }: TypeModalProps) {
  const [name, setName] = useState(type?.name ?? '')
  const [icon, setIcon] = useState(type?.icon ?? 'presentation')
  const [color, setColor] = useState<string>(type?.color.toUpperCase() ?? palette[0].value)
  const maxPosition = Math.max(1, orderTypes.length + (type ? 0 : 1))
  const currentPosition = type ? orderTypes.findIndex((item) => item.id === type.id) + 1 : maxPosition
  const [position, setPosition] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const { run, error, setError, busy } = useModalAction()
  const nameInput = useRef<HTMLInputElement>(null)
  const activeColor = palette.find((option) => option.value === color)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (confirmingDelete) return
    void run(async () => {
      if (!name.trim()) {
        nameInput.current?.focus()
        throw new Error('请输入接单类型名称')
      }
      const value = Number(position)
      if (position && (!/^\d+$/.test(position) || !Number.isSafeInteger(value) || value < 1 || value > maxPosition)) {
        throw new Error('排序位置应为 1 至 ' + maxPosition + ' 的整数')
      }
      await onSave({ name: name.trim(), icon, color, ...(position ? { sortOrder: value - 1 } : {}) })
    })
  }

  return (
    <Modal title={type ? '编辑接单类型' : '新建接单类型'}
      mark={<TypeIcon icon={icon} size={21} />} busy={busy} onClose={onClose}>
      <form className="lm-form" onSubmit={submit} noValidate>
        <div className="lm-scroll">
          <fieldset className="lm-fields" disabled={busy || confirmingDelete}>
            <div className="lm-name-position">
              <label className="lm-field"><span>类型名称</span>
                <input className="lm-input" ref={nameInput} data-initial-focus type="text" name="typeName"
                  value={name} placeholder="例如：插画单" autoComplete="off"
                  onChange={(event) => { setName(event.target.value); setError('') }} />
              </label>
              <label className="lm-field"><span>排序位置</span>
                <input className="lm-input" type="number" inputMode="numeric" min={1} max={maxPosition} step={1}
                  name="position" value={position} placeholder={String(currentPosition)}
                  onChange={(event) => { setPosition(event.target.value); setError('') }} />
              </label>
            </div>
            <fieldset className="lm-group">
              <legend>类型图标</legend>
              <div className="lm-icon-grid">
                {typeIcons.map((option) => (
                  <button type="button" key={option.id} className="lm-icon-choice"
                    aria-label={option.name} title={option.name} aria-pressed={icon === option.id}
                    onClick={() => setIcon(option.id)}>
                    <TypeIcon icon={option.id} size={21} />
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="lm-group">
              <legend>主题色 <span className="lm-color-name">{activeColor?.name ?? color}</span></legend>
              <div className="lm-colors">
                {palette.map((option) => (
                  <button type="button" key={option.value} aria-label={option.name} title={option.name}
                    aria-pressed={color === option.value} className="lm-color-choice" onClick={() => setColor(option.value)}>
                    <span style={{ backgroundColor: option.value }}>{color === option.value && <Check size={16} />}</span>
                  </button>
                ))}
                <label className="lm-custom-color" title="自定义颜色" data-selected={!activeColor}>
                  <Pipette size={18} aria-hidden="true" />
                  <input type="color" value={color} aria-label="自定义颜色"
                    onChange={(e) => setColor(e.target.value.toUpperCase())} />
                </label>
              </div>
            </fieldset>
          </fieldset>
        </div>
        <div className="lm-footer">
          {error && <p className="lm-error" role="alert">{error}</p>}
          {confirmingDelete && type && onDelete ? (
            <div className="lm-confirm">
              <p>删除「{type.name}」？已有接单记录会保留在收入统计中。</p>
              <div className="lm-actions">
                <button type="button" className="lm-secondary" disabled={busy} onClick={() => setConfirmingDelete(false)}>保留类型</button>
                <button type="button" className="lm-danger" disabled={busy} onClick={() => void run(onDelete)}>
                  {busy ? '正在删除…' : '确认删除'}
                </button>
              </div>
            </div>
          ) : (
            <div className="lm-actions">
              {type && onDelete && (
                <button type="button" className="lm-remove" disabled={busy} onClick={() => setConfirmingDelete(true)}>
                  <Trash2 size={16} aria-hidden="true" />删除类型
                </button>
              )}
              <button type="button" className="lm-secondary" disabled={busy} onClick={onClose}>取消</button>
              <button type="submit" className="lm-primary" disabled={busy}>
                <Check size={17} aria-hidden="true" />{busy ? '正在保存…' : type ? '保存修改' : '创建类型'}
              </button>
            </div>
          )}
        </div>
      </form>
    </Modal>
  )
}
