import { useRef, useState, type FormEvent } from 'react'
import { Check, Target } from 'lucide-react'
import type { GoalSettings } from '../domain/goal'
import { formatCentsShort, parseYuanToCents } from '../domain/moneyUtils'
import type { AppSettings } from '../domain/types'
import { Modal, useModalAction } from './Modal'

interface GoalModalProps {
  settings: AppSettings
  onSave: (settings: GoalSettings) => void | Promise<void>
  onClose: () => void
}

const presets = [3000, 5000, 10000]

export function GoalModal({ settings, onSave, onClose }: GoalModalProps) {
  const [amount, setAmount] = useState(settings.goalCents ? formatCentsShort(settings.goalCents).replaceAll(',', '') : '')
  const [scope, setScope] = useState(settings.goalScope)
  const amountInput = useRef<HTMLInputElement>(null)
  const { busy, error, setError, run } = useModalAction()

  function changeAmount(value: string) {
    setAmount(value)
    setError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      let cents: number
      try {
        cents = parseYuanToCents(amount)
        if (!cents) throw new Error('目标金额必须大于零')
      } catch (cause) {
        amountInput.current?.focus()
        throw cause
      }
      await onSave({ goalCents: cents, goalScope: scope })
    })
  }

  return <Modal title="阶段收入目标" mark={<Target size={20}/>} busy={busy} onClose={onClose}>
    <form className="lm-form goal-form" noValidate onSubmit={submit}>
      <div className="lm-scroll">
        <fieldset className="lm-fields" disabled={busy}>
          <div className="lm-amount-panel">
            <label>
              <span className="lm-label">目标金额</span>
              <span className="lm-amount-row"><span aria-hidden="true">¥</span>
                <input type="text" inputMode="decimal" name="goalAmount" aria-label="目标金额（元）" placeholder="0.00"
                  ref={amountInput} data-initial-focus autoComplete="off" value={amount} onChange={e => changeAmount(e.target.value)}/>
              </span>
            </label>
            <div className="lm-additions goal-presets" aria-label="快捷目标金额">
              {presets.map(yuan => <button key={yuan} type="button" onClick={() => changeAmount(String(yuan))}>
                ¥{formatCentsShort(yuan * 100)}
              </button>)}
            </div>
          </div>
          <fieldset className="lm-group">
            <legend>统计口径</legend>
            <div className="lm-segments goal-scopes">
              <button type="button" aria-pressed={scope === 'recent'} onClick={() => setScope('recent')}>当前周期（最近 {settings.recentDays} 天）</button>
              <button type="button" aria-pressed={scope === 'month'} onClick={() => setScope('month')}>自然月（本月）</button>
            </div>
          </fieldset>
        </fieldset>
      </div>
      <div className="lm-footer">
        {error && <p role="alert" className="lm-error">{error}</p>}
        <div className="lm-actions">
          {settings.goalCents > 0 && <button className="lm-remove" type="button" disabled={busy}
            onClick={() => void run(() => onSave({ goalCents: 0, goalScope: 'recent' }))}>清除目标</button>}
          <button className="lm-secondary" type="button" disabled={busy} onClick={onClose}>取消</button>
          <button className="lm-primary" type="submit" disabled={busy}><Check size={16}/>{busy ? '正在保存…' : '保存目标'}</button>
        </div>
      </div>
    </form>
  </Modal>
}
