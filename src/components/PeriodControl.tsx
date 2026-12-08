import { useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { getRecentDaysRange } from '../domain/dateUtils'

interface Props {
  days: number
  anchor: string
  onChange: (days: number) => void
}

export function PeriodControl({ days, anchor, onChange }: Props) {
  const [draft, setDraft] = useState(String(days))
  const [error, setError] = useState('')
  const timer = useRef<number>(undefined)
  useEffect(() => { setDraft(String(days)); setError('') }, [days])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  function apply(text: string) {
    window.clearTimeout(timer.current)
    const value = Number(text)
    try {
      if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < 1) throw new Error()
      getRecentDaysRange(value, anchor)
      if (value !== days) onChange(value)
      setDraft(String(value))
      setError('')
    } catch {
      setError('请输入有效日期范围内的正整数')
    }
  }
  return <div className="period-wrap">
    <div className="period-controls">
      <div className="segmented period-presets" aria-label="快捷统计周期">{[7, 14, 30, 90].map(n =>
        <button type="button" key={n} aria-pressed={days === n} onMouseDown={e => e.preventDefault()} onClick={() => { window.clearTimeout(timer.current); setError(''); setDraft(String(n)); onChange(n) }}>{n}天</button>)}</div>
      <form className="period-custom" onSubmit={e => { e.preventDefault(); apply(draft) }}>
        <CalendarDays size={15} aria-hidden="true"/><label htmlFor="custom-days">最近</label>
        <input id="custom-days" aria-label="自定义最近天数" aria-invalid={!!error} type="text" inputMode="numeric" autoComplete="off" value={draft} style={{width: Math.max(2, Math.min(8, draft.length)) + 'ch'}} onFocus={e => e.target.select()} onChange={e => {
          const text = e.target.value
          setError(''); setDraft(text)
          window.clearTimeout(timer.current)
          if (text) timer.current = window.setTimeout(() => apply(text), 350)
        }} onBlur={() => apply(draft)}/><span>天</span>
      </form>
    </div>
    {error && <small className="period-error" role="alert">{error}</small>}
  </div>
}
