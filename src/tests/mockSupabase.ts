import { vi } from 'vitest'
import type { SyncChanges } from '../domain/syncMerge'
import type { AppSettings } from '../domain/types'
import { wins } from '../../server/winner.mjs'
import { withExpectedPayDate, withGoal } from '../../server/validation.mjs'

export function deviceStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() { return values.size }, clear: () => values.clear(),
    key: index => [...values.keys()][index] ?? null, getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) }, removeItem: key => { values.delete(key) },
  }
}
type Entity = SyncChanges[keyof SyncChanges][number]
const user = { id: 'cloud-user', email: 'studio@example.test', user_metadata: { display_name: '工作室' } }
const session = { access_token: 'offline-test-token', user }
const stores = ['orderTypes', 'orders', 'templates', 'settings', 'runaways'] as const
const rows = new Map<string, { store: typeof stores[number]; entity: Entity; seq: number }>()
let seq = 0
function transact(since: number, changes: SyncChanges) {
  let acceptedCount = 0
  for (const store of stores) {
    for (const submitted of changes[store] ?? []) {
      const key = store + ':' + submitted.id
      const previous = rows.get(key)?.entity
      let entity = submitted
      if (store === 'settings') entity = withGoal(submitted as SyncChanges['settings'][number], previous as AppSettings)
      if (store === 'orders') entity = withExpectedPayDate(submitted as SyncChanges['orders'][number], previous as SyncChanges['orders'][number])
      if (wins(entity, previous)) {
        rows.set(key, { store, entity, seq: ++seq })
        acceptedCount++
      }
    }
  }
  const result: SyncChanges = { orderTypes: [], orders: [], templates: [], settings: [], runaways: [] }
  for (const row of rows.values()) if (row.seq > since || since > seq) (result[row.store] as Entity[]).push(row.entity)
  return { data: { changes: result, serverSeq: seq, serverTime: new Date().toISOString(), acceptedCount }, error: null }
}
export const rpc = vi.fn((_name: string, args: { p_since_seq: number; p_changes: SyncChanges }) => ({
  setHeader: (_name: string, _value: string) => ({
    abortSignal: (_signal: AbortSignal) => Promise.resolve(transact(args.p_since_seq, args.p_changes)),
  }),
}))
interface AuthResponse {
  data: { user: typeof user | null; session: typeof session | null }
  error: { message: string; status?: number } | null
}
const signedIn = async (_credentials: unknown): Promise<AuthResponse> => {
  localStorage.setItem('mock-sdk-session', '1')
  return { data: { user, session }, error: null }
}
export const auth = {
  signInWithPassword: vi.fn(signedIn), signUp: vi.fn(signedIn),
  getSession: vi.fn(async () => ({ data: { session: localStorage.getItem('mock-sdk-session') ? session : null }, error: null })),
  updateUser: vi.fn(async () => ({ data: { user }, error: null })),
  signOut: vi.fn(async ({ scope }: { scope: string }) => {
    if (scope === 'local') localStorage.removeItem('mock-sdk-session')
    return { error: null }
  }),
  resend: vi.fn(async () => ({ data: {}, error: null })),
}
export const supabase = { auth, rpc, channel: vi.fn(), removeChannel: vi.fn() }
export function resetCloud() { seq = 0; rows.clear(); vi.clearAllMocks() }
