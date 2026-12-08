import { useCallback, useEffect, useRef, useState } from 'react'
import { emptySync, loadSyncState, saveSyncState, syncKey } from '../storage/db'
import { changeAccountPassword, loginAccount, logoutAccount, normalizeUrl, performSync, registerAccount, SessionExpiredError } from './syncClient'

export function useSync(refresh:()=>Promise<void>) {
  const [state,setState]=useState(loadSyncState),[busy,setBusy]=useState(false)
  const [expired, setExpired] = useState(false)
  const working=useRef(false),again=useRef(false),timer=useRef<number|undefined>(undefined)
  const sync=useCallback(async()=>{
    if(!loadSyncState().token)return
    if(working.current){again.current=true;return}
    working.current=true;setBusy(true)
    try {
      do {
        again.current = false
        const session = loadSyncState()
        try { await performSync(); await refresh() }
        catch (cause) {
          const current = loadSyncState()
          if (session.token !== current.token) continue
          if (cause instanceof SessionExpiredError) {
            saveSyncState({...emptySync, serverUrl:current.serverUrl})
            setExpired(true)
          } else {
            saveSyncState({...current, pendingSince:current.pendingSince || new Date().toISOString()})
          }
        }
      } while (again.current)
    }
    finally {working.current=false;setBusy(false);setState(loadSyncState())}
  },[refresh])
  const dirty=()=>{const current=loadSyncState();if(!current.token)return;const next={...current,pendingSince:current.pendingSince||new Date().toISOString()};saveSyncState(next);setState(next);clearTimeout(timer.current);timer.current=window.setTimeout(sync,1500)}
  useEffect(()=>{void sync();const changed=(event:StorageEvent)=>{if(event.key===syncKey)setState(loadSyncState())};window.addEventListener('storage',changed);window.addEventListener('online',sync);window.addEventListener('focus',sync);return()=>{window.removeEventListener('storage',changed);window.removeEventListener('online',sync);window.removeEventListener('focus',sync);clearTimeout(timer.current)}},[sync])
  async function authenticate(register:boolean,url:string,username:string,password:string,nickname:string){const serverUrl=normalizeUrl(url);const auth=register?await registerAccount(serverUrl,username,password,nickname):await loginAccount(serverUrl,username,password);const next={...emptySync,...auth,serverUrl,pendingSince:new Date().toISOString()};saveSyncState(next);setExpired(false);setState(next);await sync()}
  async function changePassword(currentPassword:string, newPassword:string) {
    await changeAccountPassword(state, currentPassword, newPassword)
  }
  async function logout(){const pending=logoutAccount();setState(loadSyncState());await pending}
  const status=!state.user?(expired?'登录已失效':'登录云同步'):busy?'同步中...':state.pendingSince||!state.lastSyncedAt?'待同步':'已同步'
  return {state,status,busy,dirty,sync,authenticate,logout,changePassword}
}
