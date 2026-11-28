// Panelin her yerinde görünen "bekleyen iş" sayaçları (menü rozetleri, alt menü, panel).
// Düzenli aralıkla ve bir işlem yapıldığında refresh() ile güncellenir.
import { create } from 'zustand'
import { fetchMessages, fetchOrders, fetchReviews } from '@/lib/api'

type InboxState = {
  pendingOrders: number
  activeOrders: number
  pendingReviews: number
  unreadMessages: number
  loaded: boolean
  refresh: () => Promise<void>
}

const ACTIVE = new Set(['pending', 'approved', 'production', 'packing', 'cargo'])

export const useInbox = create<InboxState>()((set) => ({
  pendingOrders: 0,
  activeOrders: 0,
  pendingReviews: 0,
  unreadMessages: 0,
  loaded: false,
  refresh: async () => {
    const [orders, reviews, messages] = await Promise.all([
      fetchOrders().catch(() => null),
      fetchReviews().catch(() => null),
      fetchMessages().catch(() => null),
    ])
    set((s) => ({
      loaded: true,
      pendingOrders: orders ? orders.filter((o) => (o.status || 'pending') === 'pending').length : s.pendingOrders,
      activeOrders: orders ? orders.filter((o) => ACTIVE.has(o.status || 'pending')).length : s.activeOrders,
      pendingReviews: reviews ? (Object.values(reviews).flat() as { approved?: boolean }[]).filter((r) => !r.approved).length : s.pendingReviews,
      unreadMessages: messages ? messages.filter((m) => !m.read).length : s.unreadMessages,
    }))
  },
}))

// Menüde hangi sayfanın yanında hangi sayaç görünür
export function useNavBadge(url: string) {
  return useInbox((s) => (url === '/orders' ? s.pendingOrders : url === '/reviews' ? s.pendingReviews : url === '/messages' ? s.unreadMessages : 0))
}
