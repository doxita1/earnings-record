import { parseLocalDate, shiftDateString } from './dateUtils'
import type { OrderRecord } from './types'

export function nextMonth(month: string, direction: -1 | 1) {
  return shiftDateString(month+'-01', direction === 1 ? 32 : -1).slice(0,7)
}

export function calendarMonth(month: string, orders: OrderRecord[], typeId = '') {
  const first = month+'-01', offset = (parseLocalDate(first).getDay()+6)%7
  const end = parseLocalDate(first); end.setMonth(end.getMonth()+1,0)
  const length = Math.max(35,7*Math.ceil((offset+end.getDate())/7))
  const totals = new Map<string,{total:number; count:number; paid:number; pending:number}>()
  for (const order of orders) {
    if (order.deletedAt || !order.date.startsWith(month+'-') || (typeId && order.typeId !== typeId)) continue
    const day = totals.get(order.date) ?? {total:0,count:0,paid:0,pending:0}
    day.total += order.amountCents; day.count++; day[order.status] += order.amountCents; totals.set(order.date,day)
  }
  const peak = Array.from(totals.values()).reduce((max,day)=>Math.max(max,day.total),0)
  return Array.from({length},(_,index)=>{
    const date = shiftDateString(first,index-offset), day = totals.get(date) ?? {total:0,count:0,paid:0,pending:0}
    return {date,...day,heat:peak ? Math.ceil(day.total/peak*4) : 0}
  })
}
