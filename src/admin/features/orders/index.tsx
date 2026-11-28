import { useEffect, useMemo, useState } from 'react'
import { useSearch } from '@tanstack/react-router'
import { toast } from 'sonner'
import { ChevronRight, Gift, MessageCircle, PackageSearch, RefreshCw, Search, Truck, X } from 'lucide-react'
import { ORDER_STATUSES, money, orderStatusLabel, orderTotal } from '@/lib/ravun-data'
import { type NotifySettings, deleteOrder, errorMessage, fetchNotify, fetchOrders, updateOrder } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useInbox } from '@/stores/inbox-store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'
import { OrderDetailDialog } from './components/order-detail-dialog'
import { TEMPLATE_FOR_STATUS, buildMessage, normalizeTrPhone, whatsappUrl } from './order-tools'
import { ACTIVE_STATUSES, NEXT_STEP, TONE_BAR, TONE_CLASS, hasGift, itemsSummary, timeAgo } from './order-status'

/* eslint-disable @typescript-eslint/no-explicit-any */

type Filter = 'active' | 'all' | string

export function Orders() {
  const search = useSearch({ strict: false }) as { status?: string; id?: string }
  const [orders, setOrders] = useState<any[]>([])
  const [loaded, setLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(search.status || 'active')
  const [detailId, setDetailId] = useState<number | null>(search.id ? Number(search.id) : null)
  const [detailFocus, setDetailFocus] = useState<'cargo' | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [loadError, setLoadError] = useState('')
  const [msgConfig, setMsgConfig] = useState<NotifySettings | null>(null)
  const refreshInbox = useInbox((s) => s.refresh)

  const reload = (manual = false) => {
    if (manual) setRefreshing(true)
    return fetchOrders()
      .then((list) => { setOrders(list); setLoadError('') })
      .catch((err) => setLoadError(errorMessage(err, 'Siparişler yüklenemedi.')))
      .finally(() => { setLoaded(true); setRefreshing(false) })
  }

  useEffect(() => {
    // Hazır WhatsApp mesajları için kargo/ödeme bilgileri (yoksa şablonlar yine çalışır).
    fetchNotify().then(setMsgConfig).catch(() => {})
    reload()
    // Yeni siparişler panel açıkken de görünsün diye düzenli yenile.
    const t = setInterval(() => reload(), 60_000)
    return () => clearInterval(t)
  }, [])

  // Panelden gelen bağlantılar (ör. /orders?status=pending veya ?id=12)
  useEffect(() => {
    if (search.status) setFilter(search.status)
    if (search.id) { setDetailFocus(null); setDetailId(Number(search.id)) }
  }, [search.status, search.id])

  const replaceOrder = (order: any) => setOrders((list) => list.map((o) => (o.id === order.id ? order : o)))

  const sorted = useMemo(
    () => [...orders].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime() || (Number(b.id) || 0) - (Number(a.id) || 0)),
    [orders]
  )

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: orders.length, active: 0 }
    for (const o of orders) {
      const st = o.status || 'pending'
      c[st] = (c[st] || 0) + 1
      if (ACTIVE_STATUSES.has(st)) c.active++
    }
    return c
  }, [orders])

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR')
    const qDigits = q.replace(/\D/g, '')
    return sorted
      .filter((o) => {
        const st = o.status || 'pending'
        if (q) return true // aramada tüm durumlar
        if (filter === 'all') return true
        if (filter === 'active') return ACTIVE_STATUSES.has(st)
        return st === filter
      })
      .filter((o) => !q ||
        String(o.orderNo || '').toLocaleLowerCase('tr-TR').includes(q) ||
        String(o.customerName || '').toLocaleLowerCase('tr-TR').includes(q) ||
        (qDigits.length >= 3 && String(o.customerPhone || '').replace(/\D/g, '').includes(qDigits)) ||
        (o.items || []).some((i: any) => String(i.title || '').toLocaleLowerCase('tr-TR').includes(q))
      )
  }, [sorted, query, filter])

  const activeRevenue = useMemo(
    () => orders.filter((o) => ACTIVE_STATUSES.has(o.status || 'pending')).reduce((s, o) => s + orderTotal(o), 0),
    [orders]
  )

  // Durum değişince müşteriye haber vermek için tek dokunuşluk kısayol
  const offerWhatsApp = (order: any) => {
    const phone = normalizeTrPhone(order.customerPhone)
    if (!phone) {
      const lm = Array.isArray(order.emailLog) ? order.emailLog[order.emailLog.length - 1] : null
      toast.success(`${order.orderNo} → ${orderStatusLabel(order.status)}`, lm && lm.status === order.status && lm.ok ? { description: 'Müşteriye e-posta gönderildi.' } : undefined)
      return
    }
    const text = buildMessage(TEMPLATE_FOR_STATUS[order.status] || 'received', order, order.cargoCode || '', msgConfig || undefined)
    const lastMail = Array.isArray(order.emailLog) ? order.emailLog[order.emailLog.length - 1] : null
    const mailed = lastMail && lastMail.status === order.status && lastMail.ok && Date.now() - new Date(lastMail.at).getTime() < 60_000
    toast.success(`${order.orderNo} → ${orderStatusLabel(order.status)}`, {
      description: mailed ? 'Müşteriye e-posta gönderildi. WhatsApp’tan da yazmak ister misiniz?' : 'Müşteriye haber vermek ister misiniz?',
      action: { label: 'WhatsApp’ta bildir', onClick: () => window.open(whatsappUrl(phone, text), '_blank', 'noopener,noreferrer') },
      duration: 8000,
    })
  }

  const advance = async (order: any) => {
    const step = NEXT_STEP[order.status || 'pending']
    if (!step) return
    if (step.needsCargo && !String(order.cargoCode || '').trim()) {
      setDetailFocus('cargo')
      setDetailId(order.id)
      toast.message('Kargo takip kodunu yazıp “Kargoya ver”e dokunun.')
      return
    }
    setBusyId(order.id)
    try {
      const updated = await updateOrder(order.id, { status: step.to })
      replaceOrder(updated)
      offerWhatsApp(updated)
      refreshInbox()
    } catch (err) {
      toast.error(`Güncellenemedi: ${errorMessage(err)}`)
    } finally {
      setBusyId(null)
    }
  }

  const handleSaveDetail = async (payload: any) => {
    const before = orders.find((o) => o.id === payload.id)
    try {
      const updated = await updateOrder(payload.id, { status: payload.status, cargoCode: payload.cargoCode, note: payload.note })
      replaceOrder(updated)
      if (before && before.status !== updated.status && !payload.silent) offerWhatsApp(updated)
      else toast.success(`${payload.orderNo} kaydedildi`)
      refreshInbox()
      if (!payload.keepOpen) setDetailId(null)
    } catch (err) {
      toast.error(`Kaydedilemedi: ${errorMessage(err)}`)
    }
  }

  const handleDelete = async (target: any) => {
    try {
      await deleteOrder(target.id)
      setOrders((list) => list.filter((o) => o.id !== target.id))
      setDetailId(null)
      toast.success(`${target.orderNo} silindi`)
      refreshInbox()
    } catch (err) {
      toast.error(`Silinemedi: ${errorMessage(err)}`)
    }
  }

  const detailOrder = detailId != null ? orders.find((o) => o.id === detailId) || null : null

  const chips: [Filter, string][] = [
    ['active', 'Aktif'],
    ...ORDER_STATUSES.map(([k, l]) => [k, l] as [string, string]),
    ['all', 'Tümü'],
  ]

  return (
    <>
      <Header />
      <Main className='space-y-4'>
        <div className='flex items-end justify-between gap-3'>
          <div>
            <h1 className='text-2xl font-bold tracking-tight'>Siparişler</h1>
            <p className='text-muted-foreground text-sm'>
              {counts.active} aktif · {money(activeRevenue)} · {counts.pending || 0} onay bekliyor
            </p>
          </div>
          <Button variant='outline' size='icon' onClick={() => reload(true)} aria-label='Yenile' title='Yenile'>
            <RefreshCw className={cn('size-4', refreshing && 'animate-spin')} />
          </Button>
        </div>

        <div className='relative'>
          <Search className='text-muted-foreground absolute start-3 top-1/2 size-4 -translate-y-1/2' />
          <Input
            placeholder='Sipariş no, müşteri, telefon veya ürün ara…'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className='bg-card h-11 ps-9 pe-9'
          />
          {query && (
            <button type='button' onClick={() => setQuery('')} className='text-muted-foreground absolute end-3 top-1/2 -translate-y-1/2' aria-label='Aramayı temizle'>
              <X className='size-4' />
            </button>
          )}
        </div>

        {!query && (
          <div className='-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]' role='tablist' aria-label='Durum filtresi'>
            {chips.map(([key, label]) => {
              const n = counts[key] || 0
              const on = filter === key
              return (
                <button
                  key={key}
                  type='button'
                  role='tab'
                  aria-selected={on}
                  onClick={() => setFilter(key)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors',
                    on ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-muted',
                    !on && n === 0 && 'opacity-55'
                  )}
                >
                  {label}
                  <span className={cn('rounded-full px-1.5 text-xs tabular-nums', on ? 'bg-background/20' : 'bg-muted')}>{n}</span>
                </button>
              )
            })}
          </div>
        )}

        {!loaded ? (
          <div className='grid gap-3'>
            {[0, 1, 2].map((i) => <div key={i} className='bg-card h-28 animate-pulse rounded-xl border' />)}
          </div>
        ) : loadError ? (
          <div className='text-destructive bg-destructive/10 rounded-xl px-4 py-6 text-center text-sm'>{loadError}</div>
        ) : filtered.length === 0 ? (
          <div className='text-muted-foreground bg-card flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-14 text-center text-sm'>
            <PackageSearch className='size-7' />
            {orders.length === 0 ? 'Henüz sipariş yok. Siteden gelen siparişler burada görünecek.' : query ? 'Aramaya uyan sipariş yok.' : 'Bu durumda sipariş yok.'}
          </div>
        ) : (
          <div className='grid gap-3'>
            {filtered.map((o) => (
              <OrderCard
                key={o.id}
                order={o}
                busy={busyId === o.id}
                onOpen={() => { setDetailFocus(null); setDetailId(o.id) }}
                onAdvance={() => advance(o)}
              />
            ))}
          </div>
        )}
      </Main>

      <OrderDetailDialog
        open={!!detailOrder}
        onOpenChange={(open) => { if (!open) setDetailId(null) }}
        order={detailOrder}
        focus={detailFocus}
        onSave={handleSaveDetail}
        onDelete={handleDelete}
        msgConfig={msgConfig}
      />
    </>
  )
}

function OrderCard({ order, busy, onOpen, onAdvance }: { order: any; busy: boolean; onOpen: () => void; onAdvance: () => void }) {
  const st = order.status || 'pending'
  const step = NEXT_STEP[st]
  const phone = normalizeTrPhone(order.customerPhone)
  const img = (order.items || []).find((i: any) => i.image)?.image
  const extra = Math.max(0, (order.items || []).length - 1)

  return (
    <article
      className={cn(
        'bg-card relative overflow-hidden rounded-xl border shadow-[0_6px_18px_-14px_rgba(43,33,21,.45)] transition-shadow hover:shadow-[0_10px_24px_-14px_rgba(43,33,21,.5)]',
        'before:absolute before:inset-y-0 before:start-0 before:w-1',
        TONE_BAR[st] || TONE_BAR.pending,
        st === 'cancelled' && 'opacity-70'
      )}
    >
      <button type='button' onClick={onOpen} className='flex w-full items-start gap-3 p-3.5 ps-4 text-start sm:items-center sm:gap-4' aria-label={`${order.orderNo} detayını aç`}>
        <div className='relative shrink-0'>
          {img ? (
            <img src={img} alt='' className='size-16 rounded-lg border object-cover sm:size-14' loading='lazy' />
          ) : (
            <div className='bg-muted size-16 rounded-lg border sm:size-14' />
          )}
          {extra > 0 && (
            <span className='bg-foreground text-background absolute -end-1.5 -bottom-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold'>+{extra}</span>
          )}
        </div>

        <div className='min-w-0 flex-1 sm:grid sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-4'>
          <div className='min-w-0'>
            <div className='flex items-center gap-2'>
              <p className='truncate font-semibold'>{order.customerName || 'İsimsiz müşteri'}</p>
              {hasGift(order) && <Gift className='size-3.5 shrink-0 text-rose-500' aria-label='Hediye paketi var' />}
            </div>
            <p className='text-muted-foreground truncate text-sm'>{itemsSummary(order)}</p>
          </div>
          <div className='text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:mt-0'>
            <span className='font-mono'>{order.orderNo}</span>
            <span aria-hidden='true'>·</span>
            <span title={new Date(order.createdAt || 0).toLocaleString('tr-TR')}>{timeAgo(order.createdAt)}</span>
            {order.cargoCode && (
              <span className='inline-flex items-center gap-1'><Truck className='size-3' />{order.cargoCode}</span>
            )}
          </div>
          <div className='mt-2 flex items-center justify-between gap-2 sm:mt-0 sm:flex-col sm:items-end sm:gap-1'>
            <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', TONE_CLASS[st] || TONE_CLASS.pending)}>{orderStatusLabel(st)}</span>
            <span className='text-base font-bold tabular-nums'>{money(orderTotal(order))}</span>
          </div>
        </div>
        <ChevronRight className='text-muted-foreground mt-1 hidden size-4 shrink-0 sm:block' />
      </button>

      {(step || phone) && (
        <div className='flex items-center gap-2 border-t px-3.5 py-2.5 ps-4'>
          {phone && (
            <Button variant='outline' size='sm' asChild className='text-[#128C4B]'>
              <a href={`https://wa.me/${phone}`} target='_blank' rel='noreferrer' aria-label='WhatsApp ile yaz'>
                <MessageCircle className='size-4' /> <span className='max-sm:sr-only'>WhatsApp</span>
              </a>
            </Button>
          )}
          <Button variant='ghost' size='sm' onClick={onOpen} className='text-muted-foreground'>Detay</Button>
          {step && (
            <Button size='sm' className='ms-auto min-w-[128px]' onClick={onAdvance} disabled={busy}>
              {busy ? 'Kaydediliyor…' : step.label}
              {!busy && <ChevronRight className='size-4' />}
            </Button>
          )}
        </div>
      )}
    </article>
  )
}
