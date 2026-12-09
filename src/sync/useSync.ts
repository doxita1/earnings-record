import { useCallback, useEffect, useRef, useState } from 'react'
import { loadSyncState, saveSyncState, syncKey } from '../storage/db'
import { changeAccountPassword, clearSyncSession, loginAccount, logoutAccount, offlineMessage, performSync, registerAccount, rememberAuthUser, resendConfirmationEmail, SessionExpiredError } from './syncClient'
import { supabase } from './supabaseClient'

export function subscribeToLedger(userId: string, sync: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = true
  function schedule() {
    if (!active) return
    clearTimeout(timer)
    timer = setTimeout(sync, 600)
  }
  const channel = supabase.channel('miku-ledger-' + userId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ledger_entities', filter: 'user_id=eq.' + userId }, schedule)
    .subscribe(status => {
      // Pull after each join to cover any changes between the last RPC and the subscription.
      if (status === 'SUBSCRIBED') schedule()
    })
  return () => {
    active = false
    clearTimeout(timer)
    void supabase.removeChannel(channel)
  }
}

export function useSync(refresh: () => Promise<void>) {
  const [state, setState] = useState(loadSyncState)
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const [sessionUserId, setSessionUserId] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [online, setOnline] = useState(() => navigator.onLine)
  const working = useRef<Promise<void> | null>(null)
  const again = useRef(false)
  const editTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const sync = useCallback(async () => {
    if (!loadSyncState().user) return
    if (working.current) {
      again.current = true
      return working.current
    }
    async function run() {
      setBusy(true)
      try {
        do {
          again.current = false
          const userId = loadSyncState().user?.id
          if (!userId) return
          try {
            if (!navigator.onLine) throw new Error(offlineMessage)
            const result = await performSync()
            if (result === 'no_session' && loadSyncState().user?.id === userId) {
              clearSyncSession()
              setSessionUserId(null)
              setExpired(true)
            }
            await refresh()
            setSyncError(null)
          } catch (cause) {
            const current = loadSyncState()
            if (current.user?.id !== userId) continue
            if (cause instanceof SessionExpiredError) {
              clearSyncSession()
              setSessionUserId(null)
              setExpired(true)
              setSyncError(null)
              await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)
            } else {
              saveSyncState({ ...current, pendingSince: current.pendingSince || new Date().toISOString() })
              setSyncError(cause instanceof Error ? cause.message : offlineMessage)
            }
          }
        } while (again.current)
      } finally {
        setBusy(false)
        setState(loadSyncState())
      }
    }
    working.current = run().finally(() => { working.current = null })
    return working.current
  }, [refresh])

  function dirty() {
    const current = loadSyncState()
    if (!current.user) return
    const timestamp = Math.max(Date.now(), current.pendingSince ? Date.parse(current.pendingSince) + 1 : 0)
    const next = { ...current, pendingSince: new Date(timestamp).toISOString() }
    saveSyncState(next)
    setState(next)
    if (working.current) again.current = true
    clearTimeout(editTimer.current)
    if (navigator.onLine) editTimer.current = setTimeout(sync, 150)
  }

  useEffect(() => {
    let active = true
    let authTimer: ReturnType<typeof setTimeout> | undefined
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return
      setSessionUserId(session?.user.id ?? null)
      if (session) {
        rememberAuthUser(session.user)
        setExpired(false)
        clearTimeout(authTimer)
        if (navigator.onLine) authTimer = setTimeout(sync, 0)
      } else if (event === 'SIGNED_OUT' && loadSyncState().user) {
        clearSyncSession()
        setExpired(true)
        setSyncError(null)
      } else if (event === 'INITIAL_SESSION' && loadSyncState().user && navigator.onLine) {
        // getSession distinguishes a missing session from a temporarily failed network refresh.
        authTimer = setTimeout(sync, 0)
      }
      setState(loadSyncState())
    })
    function storage(event: StorageEvent) {
      if (event.key === syncKey) setState(loadSyncState())
    }
    function networkChanged() {
      setOnline(navigator.onLine)
      if (navigator.onLine) void sync()
    }
    function focus() { if (navigator.onLine) void sync() }
    window.addEventListener('storage', storage)
    window.addEventListener('online', networkChanged)
    window.addEventListener('offline', networkChanged)
    window.addEventListener('focus', focus)
    return () => {
      active = false
      clearTimeout(authTimer)
      clearTimeout(editTimer.current)
      subscription.unsubscribe()
      window.removeEventListener('storage', storage)
      window.removeEventListener('online', networkChanged)
      window.removeEventListener('offline', networkChanged)
      window.removeEventListener('focus', focus)
    }
  }, [sync])

  const userId = state.user?.id
  useEffect(() => {
    if (userId && userId === sessionUserId && online) return subscribeToLedger(userId, sync)
  }, [userId, sessionUserId, online, sync])
  useEffect(() => {
    if (!userId || !online || !syncError) return
    const retry = setInterval(sync, 15000)
    return () => clearInterval(retry)
  }, [userId, online, syncError, sync])

  async function authenticate(register: boolean, email: string, password: string, nickname = '') {
    const result = register ? await registerAccount(email, password, nickname) : await loginAccount(email, password)
    if (result.status === 'signed_in') {
      setSessionUserId(result.user.id)
      setExpired(false)
      setState(loadSyncState())
      await sync()
    }
    return result
  }
  async function changePassword(currentPassword: string, newPassword: string) {
    const user = loadSyncState().user
    if (!user) throw new SessionExpiredError()
    await changeAccountPassword(user.email, currentPassword, newPassword)
  }
  async function logout() {
    const pending = logoutAccount()
    setSessionUserId(null)
    setState(loadSyncState())
    setExpired(false)
    setSyncError(null)
    await pending
  }
  const status = !state.user ? (expired ? '登录已失效' : '登录云同步') : busy ? '同步中...' : state.pendingSince || !state.lastSyncedAt ? '待同步' : '已同步'
  return { state, status, busy, syncError, dirty, sync, authenticate, logout, changePassword, resendConfirmationEmail }
}
