import type { AppSettings } from '../src/domain/types'
export function withExpectedPayDate<T extends {expectedPayDate?: string | null}>(order: T, fallback?: {expectedPayDate?: string | null}): T & {expectedPayDate: string | null}
type Goal = Pick<AppSettings, 'goalScope' | 'goalCents'>
export function withGoal(settings: Omit<AppSettings, keyof Goal> & Partial<Goal>, fallback?: Goal): AppSettings
export function valid(store: 'orderTypes' | 'orders' | 'settings' | 'templates' | 'runaways', entity: unknown): boolean
export function iso(value: unknown): boolean
