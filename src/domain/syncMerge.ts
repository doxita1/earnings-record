import { wins } from '../../server/winner.mjs'
import { withGoal, withExpectedPayDate } from '../../server/validation.mjs'
import type { AppSettings, LedgerEntity, LedgerSnapshot, OrderRecord, OrderTemplate, OrderType } from './types'

type IncomingSettings = Omit<AppSettings, 'goalScope' | 'goalCents'> & Partial<Pick<AppSettings, 'goalScope' | 'goalCents'>>
type IncomingOrder = Omit<OrderRecord, 'expectedPayDate'> & Partial<Pick<OrderRecord, 'expectedPayDate'>>
export interface SyncChanges { orderTypes: OrderType[]; orders: IncomingOrder[]; templates: OrderTemplate[]; settings: IncomingSettings[] }
export type IncomingChanges = Pick<SyncChanges,'orderTypes' | 'orders'> & { templates?: OrderTemplate[]; settings: IncomingSettings[] }
export function mergeEntityLists<T extends LedgerEntity>(local: T[], remote: T[]): T[] {
  const items = new Map<string, T>()
  for (const item of [...local, ...remote]) if (wins(item, items.get(item.id))) items.set(item.id, item)
  return [...items.values()].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
}
export function mergeLedgerSnapshots(local: LedgerSnapshot, remote: IncomingChanges | LedgerSnapshot, hasLocalGoal = true): LedgerSnapshot {
  const settings = Array.isArray(remote.settings) ? remote.settings : [remote.settings]
  const candidates = settings.map(item => withGoal(item, local.settings))
  let current = local.settings
  if (!hasLocalGoal && settings.length) {
    // An upgraded device has never edited this field. Keep the other device's goal even if
    // a newer offline theme/period change wins the comparison for the settings record.
    const newest = mergeEntityLists([], candidates)[0]
    current = { ...current, goalCents: newest.goalCents, goalScope: newest.goalScope }
  }
  const currentOrders = new Map(local.orders.map(order => [order.id, order]))
  const incomingOrders = remote.orders.map(order => withExpectedPayDate(order, currentOrders.get(order.id)))
  const remoteById = new Map(incomingOrders.map(order => [order.id, order]))
  const localOrders = local.orders.map(order => withExpectedPayDate(order, remoteById.get(order.id)))
  return { orders: mergeEntityLists(localOrders, incomingOrders), orderTypes: mergeEntityLists(local.orderTypes, remote.orderTypes),
    templates: mergeEntityLists(local.templates, remote.templates ?? []),
    settings: mergeEntityLists([current], candidates)[0] }
}
