import { createFileRoute } from '@tanstack/react-router'
import { Orders } from '@/features/orders'

type OrdersSearch = { status?: string; id?: string }

export const Route = createFileRoute('/_authenticated/orders')({
  validateSearch: (s: Record<string, unknown>): OrdersSearch => ({
    status: typeof s.status === 'string' ? s.status : undefined,
    id: s.id !== undefined && s.id !== null ? String(s.id) : undefined,
  }),
  component: Orders,
})
