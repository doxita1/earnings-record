import { useEffect,useState } from 'react'
import { Cloud } from 'lucide-react'
import { Modal,useModalAction } from './Modal'
import { checkServerHealth, defaultServer, type Hub } from '../sync/syncClient'
import type { useSync } from '../sync/useSync'
import { QrCodeSvg } from './QrCodeSvg'
import './sync.css'

export function SyncModal({account,onClose}:{account:ReturnType<typeof useSync>;onClose:()=>void}) {
  const {state}=account,action=useModalAction()
  const [register,tab]=useState(false),[url,address]=useState(state.serverUrl),[username,name]=useState(''),[password,pass]=useState(''),[nickname,nick]=useState(''),[hint,message]=useState(''),[hub,center]=useState<Hub>(),[network,choose]=useState(0)
  useEffect(()=>{let live=true;void window.mikuDesktop?.getSyncHubInfo().then(info=>live&&center(info));if(!state.serverUrl) void defaultServer().then(value=>live&&address(current=>current||value));return()=>{live=false}},[state.serverUrl])
  const lan=hub?.lanUrls[network]??hub?.lanUrls[0]
  return <Modal title="账号与同步" mark={<Cloud/>} busy={action.busy} onClose={onClose}><div className="sync-body">
    {state.user?<section><h3>{state.user.displayName} · {account.status}</h3><p>{state.serverUrl}</p><p>上次同步：{state.lastSyncedAt?new Date(state.lastSyncedAt).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'尚未同步'}</p><button disabled={account.busy} onClick={account.sync}>立即同步</button> <button onClick={()=>action.run(account.logout)}>退出登录</button><small>退出后账本仍保留在本机。</small></section>:<form onSubmit={event=>{event.preventDefault();void action.run(()=>account.authenticate(register,url,username,password,nickname))}}>
    <div className="sync-tabs">{['登录','注册'].map((label,index)=><button type="button" aria-pressed={register===!!index} key={label} onClick={()=>{tab(!!index);action.setError('')}}>{label}</button>)}</div>
    <label>用户名<input autoComplete="username" required minLength={2} maxLength={32} value={username} onChange={event=>name(event.target.value)}/></label><label>密码<input type="password" autoComplete={register?'new-password':'current-password'} required minLength={6} value={password} onChange={event=>pass(event.target.value)}/></label>
    {register&&<label>昵称（可选）<input value={nickname} maxLength={128} onChange={event=>nick(event.target.value)}/></label>}
    <details><summary>同步服务器地址{!url?' · 请填写':''}</summary><label>服务器 URL<input type="url" value={url} placeholder="https://… 或 http://电脑IP:3939" onChange={event=>address(event.target.value)}/></label><button type="button" onClick={()=>action.run(async()=>{await checkServerHealth(url);message('连接成功')})}>测试连接</button><small>自动识别内置中心或当前站点，也可填写自建服务。</small></details>
    <p>本地数据会自动合并至账号。</p><button className="sync-primary" disabled={action.busy}>{register?'注册并同步':'登录并同步'}</button></form>}
    {hub&&<section className="sync-hub"><h3>手机扫码直连</h3><label><input type="checkbox" checked={hub.enabled} disabled={action.busy} onChange={event=>{const enabled=event.target.checked;void action.run(async()=>{const info=await window.mikuDesktop!.setSyncHubEnabled(enabled);center(info);if(!url || url===hub.localUrl)address(info.localUrl)})}}/> 启用局域网同步中心</label>{hub.error&&<p role="alert">{hub.error}</p>}{hub.running&&lan&&<><small>手机连接同一 Wi-Fi，扫码后登录此中心的同一账号。</small>{hub.lanUrls.length>1&&<select aria-label="网络地址" value={network} onChange={event=>choose(Number(event.target.value))}>{hub.lanUrls.map((value,index)=><option key={value} value={index}>{value}</option>)}</select>}<QrCodeSvg value={lan}/><div>{lan} <button onClick={()=>action.run(async()=>{await navigator.clipboard.writeText(lan);message('地址已复制')})}>复制</button></div></>}</section>}
    {(action.error||hint)&&<p role="status">{action.error||hint}</p>}</div></Modal>
}
