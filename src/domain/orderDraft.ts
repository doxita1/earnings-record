import { getTodayDateString } from './dateUtils'
import type { OrderInput } from './types'

export function copyOrderForToday({ amountCents, typeId, title, client, note }: OrderInput): OrderInput {
  return { amountCents, typeId, title, client, note, date: getTodayDateString(), status: 'paid', expectedPayDate: null }
}
