import { getTodayDateString } from './dateUtils'
import type { OrderInput, OrderRecord } from './types'

export function frequentClients(records: readonly Pick<OrderRecord, 'client' | 'deletedAt' | 'date' | 'createdAt'>[]): string[] {
  const clients = new Map<string, { count: number; latest: string }>()
  for (const record of records) {
    const name = record.client.trim()
    if (record.deletedAt || !name) continue
    const rank = clients.get(name) ?? { count: 0, latest: '' }
    rank.count++
    const lastDate = record.date + '/' + record.createdAt
    if (lastDate > rank.latest) rank.latest = lastDate
    clients.set(name, rank)
  }
  return [...clients].sort(([a, left], [b, right]) =>
    right.count - left.count || right.latest.localeCompare(left.latest) || a.localeCompare(b, 'zh-CN')
  ).slice(0, 5).map(([name]) => name)
}

export function copyOrderForToday({ amountCents, typeId, title, client, note }: OrderInput): OrderInput {
  return { amountCents, typeId, title, client, note, date: getTodayDateString(), status: 'paid', expectedPayDate: null }
}
