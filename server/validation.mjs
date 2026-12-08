export const text = (value, limit) => typeof value === 'string' && value.length <= limit
export const iso = value => text(value, 24) && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
export const integer = value => Number.isSafeInteger(value) && value >= 0
const id = value => text(value, 128) && /^[\w-]+$/.test(value)
const fields = { orderTypes: ['name','icon','color','sortOrder'], orders: ['typeId','amountCents','date','title','note','client','status'], settings: ['theme','recentDays'] }
export function valid(store, entity) {
  if (!entity || !id(entity.id) || !iso(entity.updatedAt) || !iso(entity.createdAt) || !(entity.deletedAt === null || iso(entity.deletedAt))) return false
  if (Object.keys(entity).some(key => !['id','createdAt','updatedAt','deletedAt',...fields[store]].includes(key))) return false
  if (store === 'settings') return entity.id === 'preferences' && ['miku-light','miku-dark','minimal'].includes(entity.theme) && integer(entity.recentDays) && entity.recentDays > 0
  if (store === 'orderTypes') return text(entity.name, 4096) && entity.name.trim() && text(entity.icon,128) && typeof entity.color === 'string' && /^#[\da-f]{6}$/i.test(entity.color) && integer(entity.sortOrder)
  return id(entity.typeId) && integer(entity.amountCents) && entity.amountCents > 0 && text(entity.date,10) && !entity.date.startsWith('0000') && iso(entity.date+'T00:00:00.000Z') && ['pending','paid'].includes(entity.status) && ['title','note','client'].every(key => text(entity[key], 65536))
}
