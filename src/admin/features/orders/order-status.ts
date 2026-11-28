// Sipariş durumlarının renkleri, sıradaki adımı ve tarih gösterimi (liste, detay ve panelde ortak)
/* eslint-disable @typescript-eslint/no-explicit-any */

export const FLOW = ['pending', 'approved', 'production', 'packing', 'cargo', 'delivered'] as const
export const ACTIVE_STATUSES = new Set(['pending', 'approved', 'production', 'packing', 'cargo'])

export const TONE_CLASS: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  approved: 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200',
  production: 'bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-200',
  packing: 'bg-orange-100 text-orange-900 dark:bg-orange-900/40 dark:text-orange-200',
  cargo: 'bg-cyan-100 text-cyan-900 dark:bg-cyan-900/40 dark:text-cyan-200',
  delivered: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200',
  cancelled: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
}

// Kartın sol kenarındaki renkli şerit
export const TONE_BAR: Record<string, string> = {
  pending: 'before:bg-amber-400',
  approved: 'before:bg-sky-400',
  production: 'before:bg-violet-400',
  packing: 'before:bg-orange-400',
  cargo: 'before:bg-cyan-500',
  delivered: 'before:bg-emerald-500',
  cancelled: 'before:bg-neutral-300',
}

// Bir sonraki adım düğmesi
export const NEXT_STEP: Record<string, { to: string; label: string; needsCargo?: boolean }> = {
  pending: { to: 'approved', label: 'Onayla' },
  approved: { to: 'production', label: 'Üretime al' },
  production: { to: 'packing', label: 'Paketlemeye al' },
  packing: { to: 'cargo', label: 'Kargoya ver', needsCargo: true },
  cargo: { to: 'delivered', label: 'Teslim edildi' },
}

export function timeAgo(iso?: string) {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return '—'
  const diff = Math.max(0, Date.now() - t)
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'az önce'
  if (min < 60) return `${min} dk önce`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} saat önce`
  const d = Math.floor(h / 24)
  if (d === 1) return 'dün'
  if (d < 7) return `${d} gün önce`
  return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined })
}

export function fullDate(iso?: string) {
  return iso ? new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
}

export function itemsSummary(order: any) {
  const items = order?.items || []
  if (!items.length) return 'Ürün bilgisi yok'
  const first = `${items[0].qty > 1 ? `${items[0].qty} × ` : ''}${items[0].title}`
  return items.length > 1 ? `${first} +${items.length - 1} ürün` : first
}

export function hasGift(order: any) {
  return (order?.items || []).some((i: any) => i.giftWrap)
}
