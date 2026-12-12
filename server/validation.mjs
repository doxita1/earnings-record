export const text = (value, limit) => typeof value === 'string' && value.length <= limit
export const iso = value => text(value, 24) && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
export const integer = value => Number.isSafeInteger(value) && value >= 0
const id = value => text(value, 128) && /^[\w-]+$/.test(value)
const naturalDate = value => text(value,10) && !value.startsWith('0000') && iso(value+'T00:00:00.000Z')
export function withExpectedPayDate(order, fallback) {
  if (order.expectedPayDate === undefined) return { ...order, expectedPayDate: fallback?.expectedPayDate ?? null }
  if (order.expectedPayDate !== null && !naturalDate(order.expectedPayDate)) throw new RangeError('请选择有效的预计收款日期')
  return order
}
const orderFields = ['typeId','amountCents','title','note','client','status']
const fields = {
  orderTypes: ['name','icon','color','sortOrder'],
  orders: [...orderFields,'date','expectedPayDate'],
  runaways: ['date','amountCents','typeId','client','note'],
  templates: [...orderFields,'name','sortOrder'],
  settings: ['theme','recentDays','goalScope','goalCents'],
}
export function withGoal(settings, fallback) {
  return { ...settings, goalScope: settings.goalScope ?? fallback?.goalScope ?? 'recent', goalCents: settings.goalCents ?? fallback?.goalCents ?? 0 }
}
export function valid(store, entity) {
  if (!entity || !id(entity.id) || !iso(entity.updatedAt) || !iso(entity.createdAt) || !(entity.deletedAt === null || iso(entity.deletedAt))) return false
  if (Object.keys(entity).some(key => !['id','createdAt','updatedAt','deletedAt',...fields[store]].includes(key))) return false
  if (store === 'settings') return entity.id === 'preferences' && ['miku-light','miku-dark','minimal'].includes(entity.theme) && integer(entity.recentDays) && entity.recentDays > 0
    && (entity.goalCents === undefined || integer(entity.goalCents)) && (entity.goalScope === undefined || ['recent','month'].includes(entity.goalScope))
  if (store === 'orderTypes') return text(entity.name, 4096) && entity.name.trim() && text(entity.icon,128) && typeof entity.color === 'string' && /^#[\da-f]{6}$/i.test(entity.color) && integer(entity.sortOrder)
  if (store === 'runaways') return naturalDate(entity.date) && integer(entity.amountCents) && entity.amountCents > 0
    && (entity.typeId === null || id(entity.typeId)) && text(entity.client, 65536) && text(entity.note, 131073)
  if (!id(entity.typeId) || !integer(entity.amountCents) || entity.amountCents <= 0 || !['pending','paid'].includes(entity.status) || !['title','note','client'].every(key => text(entity[key], 65536))) return false
  if (store === 'templates') return text(entity.name,64) && entity.name.trim().length > 0 && integer(entity.sortOrder)
  return naturalDate(entity.date) && (entity.expectedPayDate == null || naturalDate(entity.expectedPayDate))
}
