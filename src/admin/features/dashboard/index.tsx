import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Hammer,
  Mail,
  MessageSquare,
  PackageCheck,
  Plus,
  ShoppingBag,
  Star,
  TicketPercent,
  Truck,
} from 'lucide-react'
import { money, orderStatusLabel, orderTotal } from '@/lib/ravun-data'
import { errorMessage, fetchMessages, fetchOrders, fetchProducts, fetchReviews } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'
import { TONE_CLASS, itemsSummary, timeAgo } from '@/features/orders/order-status'
import { LegacyImportCard } from './components/legacy-import-card'
import { Overview } from './components/overview'
import { InstallHint } from './components/install-hint'

/* eslint-disable @typescript-eslint/no-explicit-any */

function greeting(h: number) {
  if (h < 5) return 'İyi geceler'
  if (h < 12) return 'Günaydın'
  if (h < 18) return 'İyi günler'
  return 'İyi akşamlar'
}

function monthRange(offset: number) {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1)
  return [start.getTime(), end.getTime()] as const
}

export function Dashboard() {
  const [products, setProducts] = useState<any[]>([])
  const [orders, setOrders] = useState<any[]>([])
  const [reviews, setReviews] = useState<Record<string, any[]>>({})
  const [messages, setMessages] = useState<any[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')

  const load = () => {
    Promise.all([fetchProducts(), fetchOrders(), fetchReviews(), fetchMessages()])
      .then(([p, o, r, m]) => { setProducts(p); setOrders(o); setReviews(r); setMessages(m); setLoadError('') })
      .catch((err) => setLoadError(errorMessage(err, 'Panel verileri yüklenemedi.')))
      .finally(() => setLoaded(true))
  }
  useEffect(load, [])

  const stats = useMemo(() => {
    const live = orders.filter((o) => o.status !== 'cancelled')
    const sumIn = ([a, b]: readonly [number, number]) => {
      const list = live.filter((o) => { const t = new Date(o.createdAt || 0).getTime(); return t >= a && t < b })
      return { total: list.reduce((s, o) => s + orderTotal(o), 0), count: list.length }
    }
    const thisMonth = sumIn(monthRange(0))
    const lastMonth = sumIn(monthRange(-1))
    const change = lastMonth.total > 0 ? ((thisMonth.total - lastMonth.total) / lastMonth.total) * 100 : null
    const count = (st: string) => orders.filter((o) => (o.status || 'pending') === st).length
    const flat = Object.values(reviews).flat() as any[]
    const approved = flat.filter((r) => r.approved)
    return {
      thisMonth,
      change,
      pending: count('pending'),
      inWork: count('approved') + count('production'),
      packing: count('packing'),
      cargo: count('cargo'),
      active: count('pending') + count('approved') + count('production') + count('packing') + count('cargo'),
      reviewAvg: approved.length ? approved.reduce((s, r) => s + (Number(r.rating) || 0), 0) / approved.length : 0,
      reviewCount: approved.length,
      pendingReviews: flat.length - approved.length,
      unread: messages.filter((m) => !m.read).length,
      visibleProducts: products.filter((p) => p.visible !== false).length,
      hiddenProducts: products.filter((p) => p.visible === false).length,
    }
  }, [orders, reviews, messages, products])

  const recent = useMemo(
    () => [...orders].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()).slice(0, 6),
    [orders]
  )

  const todo = [
    { n: stats.pending, text: 'sipariş onayınızı bekliyor', to: '/orders', search: { status: 'pending' }, icon: ShoppingBag, tone: 'text-amber-600 bg-amber-100 dark:bg-amber-900/40' },
    { n: stats.packing, text: 'sipariş kargoya verilecek', to: '/orders', search: { status: 'packing' }, icon: PackageCheck, tone: 'text-orange-600 bg-orange-100 dark:bg-orange-900/40' },
    { n: stats.inWork, text: 'sipariş atölyede (onaylı / üretimde)', to: '/orders', search: { status: 'production' }, icon: Hammer, tone: 'text-violet-600 bg-violet-100 dark:bg-violet-900/40' },
    { n: stats.pendingReviews, text: 'yorum yayınlanmayı bekliyor', to: '/reviews', search: undefined, icon: MessageSquare, tone: 'text-sky-600 bg-sky-100 dark:bg-sky-900/40' },
    { n: stats.unread, text: 'okunmamış mesaj', to: '/messages', search: undefined, icon: Mail, tone: 'text-rose-600 bg-rose-100 dark:bg-rose-900/40' },
  ].filter((t) => t.n > 0)

  const now = new Date()
  const dayAgo = now.getTime() - 24 * 60 * 60 * 1000
  const fresh = orders.filter((o) => new Date(o.createdAt || 0).getTime() >= dayAgo).length

  return (
    <>
      <Header />
      <Main className='space-y-4'>
        {loadError && <p className='bg-destructive/10 text-destructive rounded-xl px-4 py-3 text-sm'>{loadError}</p>}

        {/* ── Karşılama ── */}
        <section className='flex flex-wrap items-end justify-between gap-3'>
          <div>
            <p className='text-muted-foreground text-xs font-semibold tracking-[0.18em] uppercase'>
              {now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
            <h1 className="font-['Cormorant_Garamond',Georgia,serif] text-[32px] leading-tight sm:text-4xl">
              {greeting(now.getHours())}, <em className='text-[#1B7A61] dark:text-[#7FD3B6]'>atölye.</em>
            </h1>
            <p className='text-muted-foreground text-sm'>
              {fresh > 0 ? `Son 24 saatte ${fresh} yeni sipariş geldi.` : 'Son 24 saatte yeni sipariş yok.'}
            </p>
          </div>
          <div className='flex gap-2'>
            <Link to='/products' search={{ new: '1' }} className='bg-primary text-primary-foreground inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium shadow-xs hover:opacity-90'>
              <Plus className='size-4' /> Yeni ürün
            </Link>
            <Link to='/coupons' className='bg-card inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-muted'>
              <TicketPercent className='size-4' /> Kupon
            </Link>
          </div>
        </section>

        <InstallHint />
        <LegacyImportCard onImported={load} />

        {/* ── Rakamlar ── */}
        <section className='grid grid-cols-2 gap-3 lg:grid-cols-4'>
          <Stat
            label='Bu ay ciro'
            value={loaded ? money(stats.thisMonth.total) : '…'}
            hint={
              stats.change == null ? `${stats.thisMonth.count} sipariş` : (
                <span className={cn('inline-flex items-center gap-0.5 font-medium', stats.change >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400')}>
                  {stats.change >= 0 ? <ArrowUpRight className='size-3.5' /> : <ArrowDownRight className='size-3.5' />}
                  %{Math.abs(stats.change).toFixed(0)} geçen aya göre
                </span>
              )
            }
            to='/reports'
          />
          <Stat label='Aktif sipariş' value={loaded ? String(stats.active) : '…'} hint={stats.pending ? `${stats.pending} onay bekliyor` : 'Onay bekleyen yok'} to='/orders' accent={stats.pending > 0} />
          <Stat label='Kargoda' value={loaded ? String(stats.cargo) : '…'} hint='Yolda olan siparişler' to='/orders' search={{ status: 'cargo' }} icon={Truck} />
          <Stat
            label='Müşteri puanı'
            value={loaded ? (stats.reviewCount ? stats.reviewAvg.toFixed(1) : '—') : '…'}
            hint={`${stats.reviewCount} yayında yorum`}
            to='/reviews'
            icon={Star}
          />
        </section>

        <div className='grid grid-cols-1 gap-4 lg:grid-cols-5'>
          {/* ── Yapılacaklar ── */}
          <section className='bg-card min-w-0 rounded-xl border lg:col-span-2'>
            <h2 className='px-4 pt-4 pb-2 font-semibold'>Yapılacaklar</h2>
            {!loaded ? (
              <div className='space-y-2 px-4 pb-4'>{[0, 1].map((i) => <div key={i} className='bg-muted h-12 animate-pulse rounded-lg' />)}</div>
            ) : todo.length === 0 ? (
              <div className='flex items-center gap-3 px-4 pb-5 text-sm'>
                <CheckCircle2 className='size-5 text-emerald-600' /> Bekleyen iş yok, her şey yolunda.
              </div>
            ) : (
              <ul className='divide-y pb-1'>
                {todo.map((t) => (
                  <li key={t.text}>
                    <Link to={t.to} search={t.search as never} className='hover:bg-muted/50 flex items-center gap-3 px-4 py-3 transition-colors'>
                      <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', t.tone)}><t.icon className='size-4' /></span>
                      <span className='flex-1 text-sm'><b className='text-base tabular-nums'>{t.n}</b> {t.text}</span>
                      <ChevronRight className='text-muted-foreground size-4' />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className='text-muted-foreground border-t px-4 py-3 text-xs'>
              {stats.visibleProducts} ürün sitede görünüyor{stats.hiddenProducts ? ` · ${stats.hiddenProducts} gizli` : ''}
            </div>
          </section>

          {/* ── Son siparişler ── */}
          <section className='bg-card min-w-0 rounded-xl border lg:col-span-3'>
            <div className='flex items-center justify-between px-4 pt-4 pb-2'>
              <h2 className='font-semibold'>Son siparişler</h2>
              <Link to='/orders' search={{ status: 'all' }} className='text-primary text-sm font-medium'>Tümü</Link>
            </div>
            {!loaded ? (
              <div className='space-y-2 px-4 pb-4'>{[0, 1, 2].map((i) => <div key={i} className='bg-muted h-12 animate-pulse rounded-lg' />)}</div>
            ) : recent.length === 0 ? (
              <p className='text-muted-foreground px-4 pb-6 text-sm'>Henüz sipariş yok. Siteden gelen siparişler burada görünecek.</p>
            ) : (
              <ul className='divide-y pb-1'>
                {recent.map((o) => (
                  <li key={o.id}>
                    <Link to='/orders' search={{ status: 'all', id: String(o.id) }} className='hover:bg-muted/50 flex items-center gap-3 px-4 py-2.5 transition-colors'>
                      {o.items?.[0]?.image ? (
                        <img src={o.items[0].image} alt='' className='size-10 shrink-0 rounded-md border object-cover' loading='lazy' />
                      ) : (
                        <span className='bg-muted size-10 shrink-0 rounded-md border' />
                      )}
                      <span className='min-w-0 flex-1'>
                        <span className='block truncate text-sm font-medium'>{o.customerName || 'Müşteri'}</span>
                        <span className='text-muted-foreground block truncate text-xs'>{itemsSummary(o)} · {timeAgo(o.createdAt)}</span>
                      </span>
                      <span className='flex flex-col items-end gap-1'>
                        <span className='text-sm font-semibold tabular-nums'>{money(orderTotal(o))}</span>
                        <span className={cn('rounded-full px-2 py-px text-[11px] font-semibold', TONE_CLASS[o.status || 'pending'])}>{orderStatusLabel(o.status)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* ── Ciro grafiği ── */}
        <section className='bg-card rounded-xl border p-4'>
          <div className='mb-2 flex items-center justify-between'>
            <h2 className='font-semibold'>Son 6 ay ciro</h2>
            <Link to='/reports' className='text-primary text-sm font-medium'>Raporlar</Link>
          </div>
          <Overview orders={orders} />
        </section>
      </Main>
    </>
  )
}

function Stat({
  label,
  value,
  hint,
  to,
  search,
  accent,
  icon: Icon,
}: {
  label: string
  value: string
  hint: React.ReactNode
  to: string
  search?: Record<string, string>
  accent?: boolean
  icon?: React.ElementType
}) {
  return (
    <Link
      to={to}
      search={search as never}
      className={cn(
        'bg-card hover:border-foreground/25 group relative rounded-xl border p-3.5 transition-colors sm:p-4',
        accent && 'border-amber-300 dark:border-amber-700'
      )}
    >
      <div className='text-muted-foreground flex items-center justify-between text-xs font-medium sm:text-sm'>
        {label}
        {Icon ? <Icon className='size-4' /> : <ChevronRight className='size-4 opacity-0 transition-opacity group-hover:opacity-100' />}
      </div>
      <div className='mt-1.5 text-xl font-bold tracking-tight tabular-nums sm:text-2xl'>{value}</div>
      <div className='text-muted-foreground mt-0.5 text-xs'>{hint}</div>
    </Link>
  )
}
