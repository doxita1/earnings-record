import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Cloud, MailCheck } from 'lucide-react'
import { Modal, useModalAction } from './Modal'
import type { useSync } from '../sync/useSync'
import './sync.css'

type Account = ReturnType<typeof useSync>
type Action = ReturnType<typeof useModalAction>

const syncTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function LoginForm({ account, action }: { account: Account; action: Action }) {
  const [register, setRegister] = useState(false)
  const [email, setEmail] = useState('')
  const [confirmationEmail, setConfirmationEmail] = useState('')
  const [unconfirmedLogin, setUnconfirmedLogin] = useState('')
  const [hint, setHint] = useState('')
  const emailInput = useRef<HTMLInputElement>(null)
  const confirmationTitle = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (confirmationEmail) confirmationTitle.current?.focus()
  }, [confirmationEmail])

  function clearFeedback() {
    action.setError('')
    setHint('')
    setUnconfirmedLogin('')
  }

  function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const address = email.trim()
    clearFeedback()
    void action.run(async () => {
      try {
        const result = await account.authenticate(register, address, String(fields.get('password')), String(fields.get('nickname') ?? ''))
        if (result.status === 'needs_confirmation') setConfirmationEmail(result.email)
      } catch (error) {
        if (!register && error instanceof Error && error.message.includes('邮箱尚未验证')) setUnconfirmedLogin(address)
        throw error
      }
    })
  }

  function resend(address: string) {
    setHint('')
    void action.run(async () => {
      await account.resendConfirmationEmail(address)
      setHint('验证邮件已重发，请查收邮箱。')
    })
  }

  return <>
    {confirmationEmail ? <section className="sync-confirm">
      <div className="sync-confirm-copy">
        <MailCheck size={28} aria-hidden="true"/>
        <h3 tabIndex={-1} ref={confirmationTitle}>等待邮箱确认</h3>
        <p>请前往 <strong>{confirmationEmail}</strong> 点击验证邮件中的确认链接，再回到这里登录。</p>
      </div>
      <button type="button" className="sync-primary" disabled={action.busy} onClick={() => {
        setEmail(confirmationEmail)
        setRegister(false)
        setConfirmationEmail('')
        clearFeedback()
        requestAnimationFrame(() => emailInput.current?.focus())
      }}>我已确认，去登录</button>
      <button type="button" className="sync-secondary" disabled={action.busy} onClick={() => resend(confirmationEmail)}>重发验证邮件</button>
    </section> : <form className="sync-form" onSubmit={authenticate}>
      <div className="sync-tabs lm-segments" role="group" aria-label="账号操作">
        {['登录', '注册'].map((label, index) =>
          <button key={label} type="button" disabled={action.busy} aria-pressed={register === Boolean(index)}
            onClick={() => { setRegister(Boolean(index)); clearFeedback() }}>{label}</button>)}
      </div>
      {account.status === '登录已失效' && <p className="sync-message" role="status">登录已失效，请重新登录以继续同步。</p>}
      <label className="lm-field"><span>邮箱</span>
        <input ref={emailInput} className="lm-input" name="email" type="email" autoComplete="email" autoCapitalize="none"
          spellCheck={false} placeholder="name@example.com" value={email} required disabled={action.busy}
          onChange={event => { setEmail(event.target.value); clearFeedback() }}/>
      </label>
      <label className="lm-field"><span>密码</span>
        <input key={register ? 'register' : 'login'} className="lm-input" name="password" type="password" placeholder="至少 6 位"
          autoComplete={register ? 'new-password' : 'current-password'} required minLength={6} maxLength={1024} disabled={action.busy}/>
      </label>
      {register && <label className="lm-field"><span>昵称（可选）</span>
        <input className="lm-input" name="nickname" autoComplete="nickname" maxLength={128} disabled={action.busy}/>
      </label>}
      <button type="submit" className="sync-primary" disabled={action.busy}>{register ? '注册并同步' : '登录并同步'}</button>
      <p className="lm-hint">Windows 桌面端与 Android 手机登录同一账号即可云端自动同步，本地记录会自动合并。</p>
    </form>}
    {action.error && <p className="sync-error" role="alert">{action.error}</p>}
    {unconfirmedLogin && <button type="button" className="sync-secondary sync-resend" disabled={action.busy}
      onClick={() => resend(unconfirmedLogin)}>重发验证邮件</button>}
    {hint && <p className="sync-message" role="status">{hint}</p>}
  </>
}

function AccountPanel({ account, action, user }: { account: Account; action: Action; user: NonNullable<Account['state']['user']> }) {
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [toast, setToast] = useState(false)
  const passwordToggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!toast) return
    passwordToggle.current?.focus()
    const timer = window.setTimeout(() => setToast(false), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void action.run(async () => {
      const newPassword = String(fields.get('newPassword'))
      if (newPassword.length < 6) throw new Error('新密码至少需要 6 个字符')
      await account.changePassword(String(fields.get('currentPassword')), newPassword)
      setPasswordOpen(false)
      setToast(true)
    })
  }

  return <section className="sync-account">
    <div className="sync-account-head">
      <div className="sync-identity"><h3>{user.displayName}</h3><p>{user.email}</p></div>
      <span className="sync-status" role="status">{account.status}</span>
    </div>
    <div className="sync-activity">
      <p>云端自动同步 · 桌面端与手机端实时互通</p>
      <p>上次同步：{account.state.lastSyncedAt ? syncTime.format(new Date(account.state.lastSyncedAt)) : '尚未同步'}</p>
    </div>
    <div className="sync-account-actions">
      <button className="sync-primary" disabled={account.busy || action.busy} onClick={() => void action.run(account.sync)}>立即同步</button>
      <button className="sync-secondary" disabled={action.busy} onClick={() => void action.run(account.logout)}>退出登录</button>
    </div>
    <p className="lm-hint">退出后账本仍保留在本机</p>
    {account.syncError && <p className="sync-error" role="status">{account.syncError}</p>}
    <button type="button" ref={passwordToggle} className="sync-password-toggle" aria-expanded={passwordOpen}
      disabled={action.busy} onClick={() => { setPasswordOpen(!passwordOpen); setToast(false); action.setError('') }}>
      修改密码<ChevronDown size={16} aria-hidden="true"/>
    </button>
    {passwordOpen && <form className="sync-form sync-password-form" onSubmit={changePassword}>
      <label className="lm-field"><span>原密码</span>
        <input className="lm-input" type="password" name="currentPassword" autoComplete="current-password" maxLength={1024} required disabled={action.busy}/>
      </label>
      <label className="lm-field"><span>新密码</span>
        <input className="lm-input" type="password" name="newPassword" autoComplete="new-password" placeholder="至少 6 位"
          minLength={6} maxLength={1024} required disabled={action.busy}/>
      </label>
      <p className="lm-hint">保存后，其他设备需用新密码重新登录。</p>
      <button type="submit" className="sync-primary" disabled={action.busy}>保存新密码</button>
    </form>}
    {action.error && <p className="sync-error" role="alert">{action.error}</p>}
    {toast && <div className="sync-toast"><div className="toast" role="status"><Check size={17} aria-hidden="true"/>密码已修改，其他设备需重新登录</div></div>}
  </section>
}

export function SyncModal({ account, onClose }: { account: Account; onClose: () => void }) {
  const action = useModalAction()
  return <Modal title="账号与同步" mark={<Cloud aria-hidden="true"/>} busy={action.busy} onClose={onClose}>
    <div className="sync-body lm-scroll">
      {account.state.user ? <AccountPanel key={account.state.user.id} user={account.state.user} account={account} action={action}/>
        : <LoginForm account={account} action={action}/>}
    </div>
  </Modal>
}
