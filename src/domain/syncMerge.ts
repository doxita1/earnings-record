import { wins } from '../../server/winner.mjs'
import { withGoal, withExpectedPayDate } from '../../server/validation.mjs'
import type { AppSettings, LedgerEntity, LedgerSnapshot, OrderRecord, OrderTemplate, OrderType, RunawayRecord } from './types'

type IncomingSettings = Omit<AppSettings, 'goalScope' | 'goalCents'> & Partial<Pick<AppSettings, 'goalScope' | 'goalCents'>>
type IncomingOrder = Omit<OrderRecord, 'expectedPayDate'> & Partial<Pick<OrderRecord, 'expectedPayDate'>>
export interface SyncChanges { orderTypes: OrderType[]; orders: IncomingOrder[]; templates: OrderTemplate[]; runaways: RunawayRecord[]; settings: IncomingSettings[] }
export type IncomingChanges = Omit<SyncChanges, 'templates' | 'runaways'> & Partial<Pick<SyncChanges, 'templates' | 'runaways'>>
export function mergeEntityLists<T extends LedgerEntity>(local: T[], remote: T[], preferCloudTie = false): T[] {
  const items = new Map<string, T>()
  for (const item of local) if (wins(item, items.get(item.id))) items.set(item.id, item)
  for (const item of remote) {
    const previous = items.get(item.id)
    // The cloud RPC has already broken this tie using PostgreSQL's jsonb ordering.
    const cloudWinner = preferCloudTie && previous?.updatedAt === item.updatedAt && !!previous.deletedAt === !!item.deletedAt
    if (cloudWinner || wins(item, previous)) items.set(item.id, item)
  }
  return [...items.values()].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
}
export function mergeLedgerSnapshots(local: LedgerSnapshot, remote: IncomingChanges | LedgerSnapshot, hasLocalGoal = true, preferCloudTie = false): LedgerSnapshot {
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
  return { orders: mergeEntityLists(localOrders, incomingOrders, preferCloudTie), orderTypes: mergeEntityLists(local.orderTypes, remote.orderTypes, preferCloudTie),
    templates: mergeEntityLists(local.templates, remote.templates ?? [], preferCloudTie),
    runaways: mergeEntityLists(local.runaways, remote.runaways ?? [], preferCloudTie),
    settings: mergeEntityLists([current], candidates, preferCloudTie)[0] }
}
