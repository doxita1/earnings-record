import { wins } from '../../server/winner.mjs'
import type { AppSettings, LedgerEntity, LedgerSnapshot, OrderRecord, OrderType } from './types'

export interface SyncChanges { orderTypes: OrderType[]; orders: OrderRecord[]; settings: AppSettings[] }
export function mergeEntityLists<T extends LedgerEntity>(local: T[], remote: T[]): T[] {
  const items = new Map<string, T>()
  for (const item of [...local, ...remote]) if (wins(item, items.get(item.id))) items.set(item.id, item)
  return [...items.values()].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
}
export function mergeLedgerSnapshots(local: LedgerSnapshot, remote: SyncChanges | LedgerSnapshot): LedgerSnapshot {
  return { orders: mergeEntityLists(local.orders, remote.orders), orderTypes: mergeEntityLists(local.orderTypes, remote.orderTypes),
    settings: mergeEntityLists([local.settings], Array.isArray(remote.settings) ? remote.settings : [remote.settings])[0] }
}
