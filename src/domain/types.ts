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
  expectedPayDate: string | null
  title: string
  note: string
  client: string
  status: OrderStatus
}

export interface RunawayRecord extends LedgerEntity {
  date: string
  amountCents: number
  typeId: string | null
  client: string
  note: string
}

export type RunawayInput = Pick<RunawayRecord, 'date' | 'amountCents' | 'typeId' | 'client' | 'note'>

export interface AppSettings extends LedgerEntity {
  theme: ThemeId
  recentDays: number
  goalCents: number
  goalScope: GoalScope
}

type OrderFields = Pick<OrderRecord, 'typeId' | 'amountCents' | 'title' | 'note' | 'client' | 'status'>
export type OrderInput = OrderFields & { date: string; expectedPayDate?: string | null }
export interface OrderTemplate extends LedgerEntity, OrderFields {
  name: string
  sortOrder: number
}
export type TemplateInput = OrderFields & { name: string; sortOrder?: number }
export type TypeInput = Pick<OrderType, 'name' | 'icon' | 'color'> & Partial<Pick<OrderType, 'sortOrder'>>
export type SettingsPatch = Partial<Pick<AppSettings, 'theme' | 'recentDays' | 'goalCents' | 'goalScope'>>

export interface LedgerSnapshot {
  orderTypes: OrderType[]
  orders: OrderRecord[]
  templates: OrderTemplate[]
  runaways: RunawayRecord[]
  settings: AppSettings
}
