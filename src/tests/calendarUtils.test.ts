import { expect,it } from 'vitest'
import { calendarMonth,nextMonth } from '../domain/calendarUtils'
import type { OrderRecord } from '../domain/types'

it.each([['2024-02',35,'2024-01-29','2024-03-03'],['2021-02',35,'2021-02-01','2021-03-07'],['2024-12',42,'2024-11-25','2025-01-05']])('周一开始的完整月历 %s',(month,length,first,last)=>{
  const grid=calendarMonth(String(month),[]);expect([grid.length,grid[0].date,grid.at(-1)?.date]).toEqual([length,first,last])
})
it('跨年翻月',()=>{expect(nextMonth('2024-12',1)).toBe('2025-01');expect(nextMonth('2025-01',-1)).toBe('2024-12')})
it('闰日逐日聚合及热力缩放排除归档记录和其他类型',()=>{
  const records=[1,2,3,4].map((amount,index)=>({date:'2024-02-'+(26+index),amountCents:amount,typeId:'a',deletedAt:null,status:'paid'} as OrderRecord))
  records.push({...records[0],deletedAt:'removed',amountCents:45},{...records[0],typeId:'b',amountCents:50})
  const days=calendarMonth('2024-02',records,'a').filter(cell=>cell.date>='2024-02-25'&&cell.date<='2024-02-29');expect(days.map(cell=>cell.heat)).toEqual([0,1,2,3,4]);expect(days.at(-1)).toMatchObject({total:4,count:1,paid:4,pending:0})
})
