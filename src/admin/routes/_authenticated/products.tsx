import { createFileRoute } from '@tanstack/react-router'
import { Products } from '@/features/products'

type ProductsSearch = { new?: string }

export const Route = createFileRoute('/_authenticated/products')({
  validateSearch: (s: Record<string, unknown>): ProductsSearch => ({
    new: s.new !== undefined && s.new !== null ? String(s.new) : undefined,
  }),
  component: Products,
})
