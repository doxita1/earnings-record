export type OrderStatus = 'paid' | 'pending'
export type ThemeId = 'miku-light' | 'miku-dark' | 'minimal'
export type GoalScope = 'recent' | 'month'

export interface LedgerEntity {
  id: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface OrderType extends LedgerEntity {
  name: string
  icon: string
  color: string
  sortOrder: number
}

export interface OrderRecord extends LedgerEntity {
  typeId: string
  amountCents: number
  date: string
  title: string
  note: string
  client: string
  status: OrderStatus
}

export interface AppSettings extends LedgerEntity {
  theme: ThemeId
  recentDays: number
  goalCents: number
  goalScope: GoalScope
}

export type OrderInput = Pick<OrderRecord, 'typeId' | 'amountCents' | 'date' | 'title' | 'note' | 'client' | 'status'>
export interface OrderTemplate extends LedgerEntity, Omit<OrderInput, 'date'> {
  name: string
  sortOrder: number
}
export type TemplateInput = Omit<OrderInput, 'date'> & { name: string; sortOrder?: number }
export type TypeInput = Pick<OrderType, 'name' | 'icon' | 'color'> & Partial<Pick<OrderType, 'sortOrder'>>
export type SettingsPatch = Partial<Pick<AppSettings, 'theme' | 'recentDays' | 'goalCents' | 'goalScope'>>

export interface LedgerSnapshot {
  orderTypes: OrderType[]
  orders: OrderRecord[]
  templates: OrderTemplate[]
  settings: AppSettings
}
