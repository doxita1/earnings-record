export type OrderStatus = 'paid' | 'pending'
export type ThemeId = 'miku-light' | 'miku-dark' | 'minimal'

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
}

export type OrderInput = Pick<OrderRecord, 'typeId' | 'amountCents' | 'date' | 'title' | 'note' | 'client' | 'status'>
export type TypeInput = Pick<OrderType, 'name' | 'icon' | 'color'> & Partial<Pick<OrderType, 'sortOrder'>>
export type SettingsPatch = Partial<Pick<AppSettings, 'theme' | 'recentDays'>>

export interface LedgerSnapshot {
  orderTypes: OrderType[]
  orders: OrderRecord[]
  settings: AppSettings
}
