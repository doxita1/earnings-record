import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Cloud } from 'lucide-react'
import { Modal, useModalAction } from './Modal'
import { checkServerHealth, defaultServer, type Hub } from '../sync/syncClient'
import type { useSync } from '../sync/useSync'
import { QrCodeSvg } from './QrCodeSvg'
import './sync.css'

export function SyncModal({account, onClose}:{account:ReturnType<typeof useSync>; onClose:()=>void}) {
  const {state} = account
  const action = useModalAction()
  const [register, setRegister] = useState(false)
  const [url, setUrl] = useState(state.serverUrl)
  const [hub, setHub] = useState<Hub>()
  const [network, setNetwork] = useState(0)
  const [hint, setHint] = useState('')
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [toast, setToast] = useState(false)
  const passwordToggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let live = true
    void window.mikuDesktop?.getSyncHubInfo().then(info => live && setHub(info))
    if (!state.serverUrl) void defaultServer().then(value => live && setUrl(current => current || value))
    return () => { live = false }
  }, [state.serverUrl])
  useEffect(() => {
    if (!toast) return
    passwordToggle.current?.focus()
    const timer = window.setTimeout(() => setToast(false), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  function run(task: () => Promise<void>) {
    setHint('')
    void action.run(task)
  }
  function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    run(() => account.authenticate(register, url, String(fields.get('username')), String(fields.get('password')), String(fields.get('nickname') ?? '')))
  }
  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    run(async () => {
      const newPassword = String(fields.get('newPassword'))
      if (newPassword.length < 6) throw new Error('新密码至少需要 6 个字符')
      await account.changePassword(String(fields.get('currentPassword')), newPassword)
      setPasswordOpen(false)
      setToast(true)
    })
  }

  const lan = hub?.lanUrls[network] ?? hub?.lanUrls[0]
  const feedback = (action.error || hint) && <p className={action.error ? 'sync-error' : undefined} role="status">{action.error || hint}</p>
  return <Modal title="账号与同步" mark={<Cloud/>} busy={action.busy} onClose={onClose}>
    <div className="sync-body">
      {state.user ? <section>
        <h3>{state.user.displayName} · {account.status}</h3>
        <p>{state.serverUrl}</p>
        <p>上次同步：{state.lastSyncedAt ? new Date(state.lastSyncedAt).toLocaleString('zh-CN', {year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false}) : '尚未同步'}</p>
        <button disabled={account.busy || action.busy} onClick={account.sync}>立即同步</button>{' '}
        <button disabled={action.busy} onClick={() => run(async () => {
          setPasswordOpen(false)
          setToast(false)
          await account.logout()
        })}>退出登录</button>
        <small>退出后账本仍保留在本机。</small>
        <button type="button" ref={passwordToggle} className="sync-password-toggle" aria-expanded={passwordOpen} disabled={action.busy}
          onClick={() => { setPasswordOpen(!passwordOpen); setToast(false); setHint(''); action.setError('') }}>
          修改密码<ChevronDown size={15} aria-hidden="true"/>
        </button>
        {passwordOpen && <form className="sync-password-form" onSubmit={changePassword} noValidate>
          <label>原密码<input type="password" name="currentPassword" autoComplete="current-password" maxLength={1024} required/></label>
          <label>新密码<input type="password" name="newPassword" autoComplete="new-password" placeholder="至少 6 个字符" minLength={6} maxLength={1024} required/></label>
          <small>保存后，其他设备需用新密码重新登录。</small>
          <button type="submit" className="sync-primary" disabled={action.busy}>保存新密码</button>
        </form>}
        {feedback}
      </section> : <form onSubmit={authenticate}>
        {account.status === '登录已失效' && <p>登录已失效，请重新登录以继续同步。</p>}
        <div className="sync-tabs">{['登录','注册'].map((label,index) => <button type="button" aria-pressed={register === !!index} key={label}
          onClick={() => { setRegister(!!index); action.setError(''); setHint('') }}>{label}</button>)}</div>
        <label>用户名<input name="username" autoComplete="username" required minLength={2} maxLength={32}/></label>
        <label>密码<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={6} maxLength={1024}/></label>
        {register && <label>昵称（可选）<input name="nickname" maxLength={128}/></label>}
        <details>
          <summary>同步服务器地址{!url ? ' · 请填写' : ''}</summary>
          <label>服务器 URL<input inputMode="url" autoCapitalize="none" spellCheck={false} value={url} placeholder="https://… 或 http://电脑IP:3939"
            onChange={event => { setUrl(event.target.value); action.setError(''); setHint('') }}/></label>
          <button type="button" disabled={action.busy} onClick={() => run(async () => { await checkServerHealth(url); setHint('连接成功') })}>测试连接</button>
          <small>自动识别内置中心或当前站点，也可填写自建服务。</small>
        </details>
        <p>本地数据会自动合并至账号。</p>
        <button type="submit" className="sync-primary" disabled={action.busy}>{register ? '注册并同步' : '登录并同步'}</button>
        {feedback}
      </form>}
      {hub && <section className="sync-hub">
        <h3>手机扫码直连</h3>
        <label><input type="checkbox" checked={hub.enabled} disabled={action.busy} onChange={event => {
          const enabled = event.target.checked
          run(async () => {
            const info = await window.mikuDesktop!.setSyncHubEnabled(enabled)
            setHub(info)
            if (!url || url === hub.localUrl) setUrl(info.localUrl)
          })
        }}/> 启用局域网同步中心</label>
        {hub.error && <p role="alert">{hub.error}</p>}
        {hub.running && lan && <>
          <small>手机连接同一 Wi-Fi，扫码后登录此中心的同一账号。</small>
          {hub.lanUrls.length > 1 && <select aria-label="网络地址" value={network} onChange={event => setNetwork(Number(event.target.value))}>
            {hub.lanUrls.map((value,index) => <option key={value} value={index}>{value}</option>)}
          </select>}
          <QrCodeSvg value={lan}/>
          <div>{lan} <button onClick={() => run(async () => { await navigator.clipboard.writeText(lan); setHint('地址已复制') })}>复制</button></div>
        </>}
      </section>}
    </div>
    {toast && <div className="sync-toast"><div className="toast" role="status"><Check size={17} aria-hidden="true"/>密码已修改，其他设备需重新登录</div></div>}
  </Modal>
}
