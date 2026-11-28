import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Eye, EyeOff, MessageSquareOff, Reply, Search, Star, Trash2 } from 'lucide-react'
import { deleteReview, errorMessage, fetchProducts, fetchReviews, setReviewApproved, setReviewReply } from '@/lib/api'
import { ReplyDialog } from './components/reply-dialog'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useInbox } from '@/stores/inbox-store'

/* eslint-disable @typescript-eslint/no-explicit-any */

type FlatReview = {
  productId: string
  productTitle: string
  productImage: string
} & Record<string, any>

function Stars({ rating }: { rating: number }) {
  return (
    <div className='flex items-center gap-0.5'>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={n <= rating ? 'fill-amber-400 text-amber-400 size-3.5' : 'text-muted-foreground size-3.5'} />
      ))}
    </div>
  )
}

export function Reviews() {
  const [reviews, setReviews] = useState<Record<string, any[]>>({})
  const [productMap, setProductMap] = useState<Record<string, any>>({})
  const [loaded, setLoaded] = useState(false)
  const [query, setQuery] = useState('')
  const [productFilter, setProductFilter] = useState('Tümü')
  const [statusFilter, setStatusFilter] = useState('Tümü')
  const [deleteTarget, setDeleteTarget] = useState<FlatReview | null>(null)
  const [replyTarget, setReplyTarget] = useState<FlatReview | null>(null)

  const [loadError, setLoadError] = useState('')
  const refreshInbox = useInbox((st) => st.refresh)

  useEffect(() => {
    Promise.all([fetchReviews(), fetchProducts()])
      .then(([r, products]) => {
        setReviews(r)
        setProductMap(Object.fromEntries(products.map((p: any) => [String(p.id), p])))
      })
      .catch((err) => setLoadError(errorMessage(err, 'Yorumlar yüklenemedi.')))
      .finally(() => setLoaded(true))
  }, [])

  // Sunucu işlemi başarılı olunca yerel listeyi günceller.
  const applyLocal = (ids: Set<string>, fn: (r: any) => any | null) =>
    setReviews((prev) => {
      const next: Record<string, any[]> = {}
      for (const [pid, list] of Object.entries(prev)) {
        next[pid] = (list || []).map((r) => (ids.has(`${pid}:${r.id}`) ? fn(r) : r)).filter(Boolean)
      }
      return next
    })

  const flat = useMemo<FlatReview[]>(() => {
    const rows: FlatReview[] = []
    Object.entries(reviews).forEach(([productId, list]) => {
      const product = productMap[productId]
      ;(list || []).forEach((r) => rows.push({
        ...r,
        productId,
        productTitle: product?.title || `Ürün #${productId}`,
        productImage: product?.image || '',
      }))
    })
    return rows.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0))
  }, [reviews, productMap])

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR')
    return flat
      .filter((r) => productFilter === 'Tümü' || r.productId === productFilter)
      .filter((r) => statusFilter === 'Tümü' || (statusFilter === 'onayli' ? r.approved : !r.approved))
      .filter((r) => !q ||
        String(r.name || '').toLocaleLowerCase('tr-TR').includes(q) ||
        String(r.text || '').toLocaleLowerCase('tr-TR').includes(q)
      )
  }, [flat, query, productFilter, statusFilter])

  const key = (r: FlatReview) => `${r.productId}:${r.id}`


  const toggleApproved = async (r: FlatReview) => {
    try {
      await setReviewApproved(Number(r.id), !r.approved)
      applyLocal(new Set([key(r)]), (x) => ({ ...x, approved: !x.approved }))
      toast.success(r.approved ? 'Yorum gizlendi' : 'Yorum yayınlandı')
      refreshInbox()
    } catch (err) {
      toast.error(`Güncellenemedi: ${errorMessage(err)}`)
    }
  }

  const handleReply = async (reply: string, approve: boolean) => {
    if (!replyTarget) return false
    const target = replyTarget
    try {
      const saved = await setReviewReply(Number(target.id), reply)
      if (approve) await setReviewApproved(Number(target.id), true)
      applyLocal(new Set([key(target)]), (x) => ({ ...x, reply: saved.reply, replyAt: saved.replyAt, approved: approve ? true : x.approved }))
      refreshInbox()
      toast.success(reply.trim() ? (approve ? 'Yanıt kaydedildi, yorum yayında' : 'Yanıt kaydedildi') : 'Yanıt kaldırıldı')
      return true
    } catch (err) {
      toast.error(`Kaydedilemedi: ${errorMessage(err)}`)
      return false
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await deleteReview(Number(target.id))
      applyLocal(new Set([key(target)]), () => null)
      toast.success('Yorum silindi')
      refreshInbox()
    } catch (err) {
      toast.error(`Silinemedi: ${errorMessage(err)}`)
    }
  }


  const productOptions = useMemo(
    () => Object.entries(productMap).map(([id, p]: any) => ({ id, title: p.title })),
    [productMap]
  )
  const pendingCount = flat.filter((r) => !r.approved).length
  const approvedCount = flat.length - pendingCount

  // İlk açılışta onay bekleyen varsa doğrudan onlar gösterilir.
  const [autoPicked, setAutoPicked] = useState(false)
  useEffect(() => {
    if (!loaded || autoPicked) return
    setAutoPicked(true)
    if (pendingCount > 0) setStatusFilter('bekleyen')
  }, [loaded, autoPicked, pendingCount])

  const publishAllPending = async () => {
    const ids = new Set(flat.filter((r) => !r.approved).map(key))
    const done = new Set<string>()
    for (const k of ids) {
      try { await setReviewApproved(Number(k.split(':')[1]), true); done.add(k) } catch { /* aşağıda raporlanır */ }
    }
    applyLocal(done, (r) => ({ ...r, approved: true }))
    if (done.size) toast.success(`${done.size} yorum yayınlandı`)
    if (done.size < ids.size) toast.error(`${ids.size - done.size} yorum yayınlanamadı.`)
    refreshInbox()
  }

  const chips: [string, string, number][] = [
    ['bekleyen', 'Onay bekleyen', pendingCount],
    ['onayli', 'Yayında', approvedCount],
    ['Tümü', 'Tümü', flat.length],
  ]

  return (
    <>
      <Header />
      <Main className='space-y-4'>
        <div className='flex items-end justify-between gap-3'>
          <div>
            <h1 className='text-2xl font-bold tracking-tight'>Yorumlar</h1>
            <p className='text-muted-foreground text-sm'>{approvedCount} yayında · {pendingCount} onay bekliyor · müşteri yorumları onaylanana kadar sitede görünmez</p>
          </div>
          {statusFilter === 'bekleyen' && pendingCount > 1 && (
            <Button onClick={publishAllPending} className='shrink-0'><Eye className='size-4' /> Hepsini yayınla</Button>
          )}
        </div>

        <div className='flex flex-col gap-3 sm:flex-row'>
          <div className='relative flex-1'>
            <Search className='text-muted-foreground absolute start-3 top-1/2 size-4 -translate-y-1/2' />
            <Input placeholder='İsim veya yorum metni ara…' value={query} onChange={(e) => setQuery(e.target.value)} className='bg-card h-11 ps-9' />
          </div>
          <Select value={productFilter} onValueChange={setProductFilter}>
            <SelectTrigger className='bg-card h-11 w-full sm:w-56'><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value='Tümü'>Tüm ürünler</SelectItem>
              {productOptions.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className='-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]'>
          {chips.map(([k, label, n]) => {
            const on = statusFilter === k
            return (
              <button key={k} type='button' onClick={() => setStatusFilter(k)} className={cn('flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors', on ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-muted')}>
                {label}
                <span className={cn('rounded-full px-1.5 text-xs tabular-nums', on ? 'bg-background/20' : k === 'bekleyen' && n > 0 ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{n}</span>
              </button>
            )
          })}
        </div>

        {!loaded ? (
          <div className='grid gap-3'>{[0, 1, 2].map((i) => <div key={i} className='bg-card h-36 animate-pulse rounded-xl border' />)}</div>
        ) : loadError ? (
          <p className='text-destructive bg-destructive/10 rounded-xl px-4 py-6 text-center text-sm'>{loadError}</p>
        ) : filtered.length === 0 ? (
          <div className='text-muted-foreground bg-card flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-14 text-center text-sm'>
            <MessageSquareOff className='size-7' />
            {statusFilter === 'bekleyen' ? 'Onay bekleyen yorum yok.' : flat.length === 0 ? 'Henüz yorum yok.' : 'Aramaya uyan yorum yok.'}
          </div>
        ) : (
          <div className='grid gap-3 lg:grid-cols-2'>
            {filtered.map((r) => (
              <article key={key(r)} className={cn('bg-card flex flex-col rounded-xl border', !r.approved && 'border-amber-300 dark:border-amber-700')}>
                <div className='flex items-start gap-3 p-4 pb-3'>
                  {r.productImage ? <img src={r.productImage} alt='' className='size-11 shrink-0 rounded-lg border object-cover' /> : <div className='bg-muted size-11 shrink-0 rounded-lg border' />}
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center justify-between gap-2'>
                      <p className='truncate font-semibold'>{r.name}</p>
                      {r.approved ? (
                        <span className='rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200'>Yayında</span>
                      ) : (
                        <span className='rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'>Onay bekliyor</span>
                      )}
                    </div>
                    <p className='text-muted-foreground truncate text-xs'>{r.productTitle} · {r.date}</p>
                    <div className='mt-1'><Stars rating={Number(r.rating) || 0} /></div>
                  </div>
                </div>
                <p className='px-4 text-sm leading-relaxed whitespace-pre-line'>{r.text}</p>
                {Array.isArray(r.photos) && r.photos.length > 0 && (
                  <div className='flex gap-2 px-4 pt-3'>
                    {r.photos.map((u: string) => (
                      <a key={u} href={u} target='_blank' rel='noreferrer'><img src={u} alt='Müşteri fotoğrafı' className='size-16 rounded-lg border object-cover' /></a>
                    ))}
                  </div>
                )}
                {r.reply && (
                  <div className='bg-muted/60 mx-4 mt-3 rounded-lg px-3 py-2 text-sm'>
                    <p className='text-muted-foreground mb-0.5 text-xs font-semibold'>Yanıtınız</p>
                    <p className='whitespace-pre-line'>{r.reply}</p>
                  </div>
                )}
                <div className='mt-auto flex items-center gap-2 border-t px-4 py-2.5 pt-2.5 [margin-top:max(auto,12px)]'>
                  {!r.approved ? (
                    <Button size='sm' onClick={() => toggleApproved(r)}><Eye className='size-4' /> Yayınla</Button>
                  ) : (
                    <Button size='sm' variant='outline' onClick={() => toggleApproved(r)}><EyeOff className='size-4' /> Gizle</Button>
                  )}
                  <Button size='sm' variant='outline' onClick={() => setReplyTarget(r)}><Reply className='size-4' /> {r.reply ? 'Yanıtı düzenle' : 'Yanıtla'}</Button>
                  <Button size='icon' variant='ghost' className='text-destructive ms-auto' onClick={() => setDeleteTarget(r)} aria-label='Yorumu sil'><Trash2 className='size-4' /></Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </Main>

      <ReplyDialog review={replyTarget} onOpenChange={(o) => !o && setReplyTarget(null)} onSave={handleReply} />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title='Yorumu sil'
        desc={`"${deleteTarget?.name}" adlı kullanıcının yorumu kalıcı olarak silinecek. Bu işlem geri alınamaz.`}
        destructive
        confirmText='Sil'
        cancelBtnText='Vazgeç'
        handleConfirm={handleDelete}
      />
    </>
  )
}
