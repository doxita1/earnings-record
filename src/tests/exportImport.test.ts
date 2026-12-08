import { it,expect } from 'vitest'
import { exportCsv, exportBackup, parseBackup } from '../domain/exportImport'
import type { LedgerSnapshot } from '../domain/types'
const stamps={createdAt:'2024-02-01T00:00:00.000Z',updatedAt:'2024-02-02T00:00:00.000Z',deletedAt:null}
const ledger:LedgerSnapshot={orderTypes:[{...stamps,id:'type-ppt',name:'演示',icon:'x',color:'#abcdef',sortOrder:0}],orders:[{...stamps,id:'record',typeId:'type-ppt',title:'逗,引"号\n换行',note:'',client:'',amountCents:301,date:'2024-02-29',status:'pending'}],settings:{...stamps,id:'preferences',theme:'minimal',recentDays:30}}
it('完整备份往返保留实体与偏好',()=>expect(parseBackup(exportBackup(ledger))).toEqual(ledger))
it.each(['=','+','-','@','\t','\r'])('CSV 防注入 %j',prefix=>{const csv=exportCsv({...ledger,orders:[{...ledger.orders[0],client:prefix+'abc'}]});expect(csv).toContain("\"'"+prefix+'abc"')})
it('CSV BOM、引号、逗号、换行和周期范围',()=>{const csv=exportCsv(ledger);expect(csv.charCodeAt(0)).toBe(0xfeff);expect(csv).toContain('"逗,引""号\n换行"');expect(exportCsv(ledger,{days:1,startDate:'2024-03-01',endDate:'2024-03-01'})).not.toContain('3.01')})
it.each([{amountCents:0.5},{amountCents:-2},{date:'2024-02-30'},{status:'other'},{id:'white space'},{typeId:'missing'},{updatedAt:'yesterday'}])('拒绝非法记录 %o',patch=>{const data=JSON.parse(exportBackup(ledger));Object.assign(data.orders[0],patch);expect(()=>parseBackup(JSON.stringify(data))).toThrow(/[一-龥]/)})
it('拒绝损坏 JSON、格式版本及重复 ID',()=>{for(const text of ['{','null','{}',exportBackup({...ledger,orders:[...ledger.orders,...ledger.orders]})])expect(()=>parseBackup(text)).toThrow()})
