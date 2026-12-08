import type { AppSettings } from '../src/domain/types'
type Goal = Pick<AppSettings, 'goalScope' | 'goalCents'>
export function withGoal(settings: Omit<AppSettings, keyof Goal> & Partial<Goal>, fallback?: Goal): AppSettings
export function valid(store: 'orderTypes' | 'orders' | 'settings' | 'templates', entity: unknown): boolean
export function iso(value: unknown): boolean
