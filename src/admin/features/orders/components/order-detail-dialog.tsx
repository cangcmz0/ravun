import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Gift,
  Mail,
  MessageCircle,
  Phone,
  Printer,
  Send,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react'
import { money, orderStatusLabel, orderSubtotal, orderTotal } from '@/lib/ravun-data'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  type MessageConfig,
  TEMPLATE_FOR_STATUS,
  WA_TEMPLATES,
  buildMessage,
  cargoLink,
  normalizeTrPhone,
  printOrder,
  trackingLink,
  whatsappUrl,
} from '../order-tools'
import { FLOW, TONE_CLASS, fullDate } from '../order-status'

/* eslint-disable @typescript-eslint/no-explicit-any */

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: any
  focus?: 'cargo' | null
  onSave: (payload: any) => void | Promise<void>
  onDelete?: (order: any) => void | Promise<void>
  msgConfig?: MessageConfig | null
}

const SHORT: Record<string, string> = {
  pending: 'Bekliyor',
  approved: 'Onay',
  production: 'Üretim',
  packing: 'Paket',
  cargo: 'Kargo',
  delivered: 'Teslim',
}

export function OrderDetailDialog({ open, onOpenChange, order, focus, onSave, onDelete, msgConfig }: Props) {
  const [status, setStatus] = useState('pending')
  const [cargoCode, setCargoCode] = useState('')
  const [note, setNote] = useState('')
  const [tplKey, setTplKey] = useState('received')
  const [message, setMessage] = useState('')
  const [edited, setEdited] = useState(false)
  const [waOpen, setWaOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const cargoRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (order) {
      setStatus(order.status || 'pending')
      setCargoCode(order.cargoCode || '')
      setNote(order.note || '')
      setTplKey(TEMPLATE_FOR_STATUS[order.status] || 'received')
      setEdited(false)
      setWaOpen(false)
    }
    // Yalnızca başka bir sipariş açıldığında formu sıfırla
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, open])

  useEffect(() => {
    if (open && focus === 'cargo') {
      setStatus('cargo')
      setTplKey('cargo')
      const t = setTimeout(() => cargoRef.current?.focus(), 250)
      return () => clearTimeout(t)
    }
  }, [open, focus])

  // Durum seçimi değişince uygun hazır mesaj önerilir.
  const pickStatus = (value: string) => {
    setStatus(value)
    setTplKey(TEMPLATE_FOR_STATUS[value] || tplKey)
    setEdited(false)
    if (value === 'cargo') setTimeout(() => cargoRef.current?.focus(), 50)
  }

  // Mesaj, elle düzenlenmediği sürece şablondan ve güncel form değerlerinden üretilir.
  const generated = useMemo(
    () => (order ? buildMessage(tplKey, { ...order, status }, cargoCode.trim(), msgConfig || undefined) : ''),
    [order, status, tplKey, cargoCode, msgConfig]
  )
  useEffect(() => {
    if (!edited) setMessage(generated)
  }, [generated, edited])

  if (!order) return null

  const phone = normalizeTrPhone(order.customerPhone)
  const original = order.status || 'pending'
  const dirty = status !== original || cargoCode.trim() !== (order.cargoCode || '') || note.trim() !== (order.note || '')
  const template = WA_TEMPLATES.find((t) => t.key === tplKey)
  const cargoMissing = status === 'cargo' && !cargoCode.trim()
  const cargoUrl = cargoLink(cargoCode.trim(), msgConfig || undefined)
  const flowIndex = FLOW.indexOf(status as (typeof FLOW)[number])
  const history: { status: string; at: string }[] = Array.isArray(order.history) ? order.history : []
  const emailLog: { status: string; at: string; ok: boolean; error?: string }[] = Array.isArray(order.emailLog) ? order.emailLog : []
  // Durum geçmişi ve müşteriye giden e-postalar tek zaman çizelgesinde
  const timeline = [
    ...history.map((h) => ({ kind: 'status' as const, at: h.at, status: h.status })),
    ...emailLog.map((e) => ({ kind: 'mail' as const, at: e.at, status: e.status, ok: e.ok, error: e.error })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

  const save = async (extra: Record<string, unknown> = {}) => {
    if (cargoMissing) {
      cargoRef.current?.focus()
      toast.error('Kargoya vermek için takip kodunu yazın.')
      return false
    }
    setSaving(true)
    try {
      await onSave({ ...order, status, cargoCode: cargoCode.trim(), note: note.trim(), ...extra })
      return true
    } finally {
      setSaving(false)
    }
  }

  const sendWhatsApp = () => {
    if (cargoMissing && template?.needsCargo) {
      cargoRef.current?.focus()
      toast.error('Önce kargo takip kodunu yazın.')
      return
    }
    // Pencere, açılır pencere engelleyicisine takılmasın diye kaydetmeden ÖNCE açılır.
    window.open(whatsappUrl(phone, message), '_blank', 'noopener,noreferrer')
    if (dirty) save({ silent: true, keepOpen: true })
  }

  const handlePrint = () => {
    if (!printOrder({ ...order, status, cargoCode: cargoCode.trim(), note: note.trim() })) {
      toast.error('Yazdırma penceresi açılamadı. Tarayıcının açılır pencere iznini kontrol edin.')
    }
  }

  const copy = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(() => toast.success(`${label} kopyalandı`), () => {})
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className='gap-5 overflow-y-auto sm:max-h-[90vh] sm:max-w-2xl'>
          <DialogHeader className='text-start'>
            <div className='flex flex-wrap items-center gap-2 pe-8'>
              <DialogTitle className='font-mono text-lg'>{order.orderNo}</DialogTitle>
              <button type='button' onClick={() => copy(order.orderNo, 'Sipariş no')} className='text-muted-foreground hover:text-foreground' aria-label='Sipariş numarasını kopyala'>
                <Copy className='size-3.5' />
              </button>
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', TONE_CLASS[original] || TONE_CLASS.pending)}>{orderStatusLabel(original)}</span>
            </div>
            <DialogDescription>{fullDate(order.createdAt)} · <b className='text-foreground'>{money(orderTotal(order))}</b></DialogDescription>
          </DialogHeader>

          {/* ── Durum adımları ── */}
          <section aria-label='Sipariş durumu' className='space-y-2'>
            <div className='grid grid-cols-6 gap-1'>
              {FLOW.map((key, i) => {
                const done = status !== 'cancelled' && flowIndex >= i
                const current = status === key
                return (
                  <button
                    key={key}
                    type='button'
                    onClick={() => pickStatus(key)}
                    className='group flex flex-col items-center gap-1.5'
                    aria-pressed={current}
                    title={orderStatusLabel(key)}
                  >
                    <span className='flex w-full items-center'>
                      <span className={cn('h-0.5 flex-1', i === 0 ? 'bg-transparent' : done ? 'bg-primary' : 'bg-border')} />
                      <span
                        className={cn(
                          'grid size-7 shrink-0 place-items-center rounded-full border-2 text-[11px] font-bold transition-colors',
                          current ? 'border-primary bg-primary text-primary-foreground ring-primary/25 ring-4' : done ? 'border-primary bg-primary/15 text-primary' : 'bg-card text-muted-foreground group-hover:border-foreground/40'
                        )}
                      >
                        {done && !current ? <Check className='size-3.5' /> : i + 1}
                      </span>
                      <span className={cn('h-0.5 flex-1', i === FLOW.length - 1 ? 'bg-transparent' : status !== 'cancelled' && flowIndex > i ? 'bg-primary' : 'bg-border')} />
                    </span>
                    <span className={cn('text-[11px] leading-none', current ? 'text-foreground font-semibold' : 'text-muted-foreground')}>{SHORT[key]}</span>
                  </button>
                )
              })}
            </div>
            <div className='flex flex-wrap items-center justify-between gap-2 text-xs'>
              <span className='text-muted-foreground'>
                {status !== original ? <>Yeni durum: <b className='text-foreground'>{orderStatusLabel(status)}</b> (kaydedince geçerli olur)</> : 'Durumu değiştirmek için bir adıma dokunun.'}
              </span>
              {status === 'cancelled' ? (
                <button type='button' className='text-primary font-medium underline-offset-2 hover:underline' onClick={() => pickStatus(original === 'cancelled' ? 'pending' : original)}>İptali geri al</button>
              ) : (
                <button type='button' className='text-destructive inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline' onClick={() => pickStatus('cancelled')}>
                  <XCircle className='size-3.5' /> Siparişi iptal et
                </button>
              )}
            </div>
            {status === 'cancelled' && (
              <p className='rounded-lg bg-neutral-100 px-3 py-2 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'>Kaydedince sipariş iptal edilir ve cirodan düşülür. Kupon kullanıldıysa kullanım sayısı geri alınmaz.</p>
            )}
          </section>

          {/* ── Müşteri ── */}
          <section className='bg-muted/40 rounded-xl border p-3.5'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <div className='min-w-0'>
                <p className='text-muted-foreground text-xs'>Müşteri</p>
                <p className='truncate font-semibold'>{order.customerName || '—'}</p>
                <p className='text-muted-foreground text-sm tabular-nums'>{order.customerPhone || 'Telefon yok'}</p>
                {order.customerEmail && (
                  <p className='text-muted-foreground mt-0.5 inline-flex items-center gap-1 text-xs'><Mail className='size-3' /> {order.customerEmail}</p>
                )}
              </div>
              {order.customerPhone && (
                <div className='flex gap-2'>
                  <Button variant='outline' size='sm' asChild>
                    <a href={`tel:${order.customerPhone}`}><Phone className='size-4' /> Ara</a>
                  </Button>
                  <Button variant='outline' size='sm' asChild className='text-[#128C4B]'>
                    <a href={`https://wa.me/${phone}`} target='_blank' rel='noreferrer'><MessageCircle className='size-4' /> WhatsApp</a>
                  </Button>
                </div>
              )}
            </div>
          </section>

          {/* ── Ürünler ── */}
          <section className='space-y-2'>
            <h3 className='text-sm font-semibold'>Ürünler</h3>
            <div className='divide-y rounded-xl border'>
              {(order.items || []).map((item: any, i: number) => (
                <div key={i} className='flex gap-3 p-3'>
                  {item.image ? (
                    <img src={item.image} alt='' className='size-14 shrink-0 rounded-lg border object-cover' />
                  ) : (
                    <div className='bg-muted size-14 shrink-0 rounded-lg border' />
                  )}
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-start justify-between gap-2'>
                      <p className='text-sm font-medium'>{item.title}</p>
                      <p className='text-sm whitespace-nowrap tabular-nums'>{item.qty > 1 ? `${item.qty} × ` : ''}{money(item.price)}</p>
                    </div>
                    <p className='text-muted-foreground text-xs'>
                      {[item.selectedSize, item.selectedColor, item.certificateNo].filter(Boolean).join(' · ') || '—'}
                    </p>
                    {item.giftWrap && (
                      <div className='mt-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-900 dark:bg-rose-950/40 dark:text-rose-200'>
                        <p className='inline-flex items-center gap-1 font-semibold'><Gift className='size-3.5' /> Hediye paketi{item.giftStyle ? ` · ${item.giftStyle}` : ''}</p>
                        {item.giftRecipient && <p>Alıcı: {item.giftRecipient}</p>}
                        {item.giftNote && <p className='italic'>“{item.giftNote}”</p>}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {!(order.items || []).length && <div className='text-muted-foreground p-3 text-sm'>Ürün bilgisi yok.</div>}
              <div className='bg-muted/30 space-y-0.5 p-3 text-sm'>
                {Number(order.discount) > 0 && (
                  <>
                    <div className='text-muted-foreground flex justify-between'><span>Ara toplam</span><span className='tabular-nums'>{money(orderSubtotal(order))}</span></div>
                    <div className='text-muted-foreground flex justify-between'><span>Kupon <b>{order.coupon}</b></span><span className='tabular-nums'>−{money(order.discount)}</span></div>
                  </>
                )}
                <div className='flex justify-between font-semibold'><span>Toplam</span><span className='tabular-nums'>{money(orderTotal(order))}</span></div>
              </div>
            </div>
          </section>

          {/* ── Kargo ve not ── */}
          <section className='grid gap-3 sm:grid-cols-2'>
            <div className='space-y-1.5'>
              <Label htmlFor='cargo-code' className='flex items-center gap-1.5'><Truck className='size-4' /> Kargo takip kodu</Label>
              <Input
                id='cargo-code'
                ref={cargoRef}
                value={cargoCode}
                onChange={(e) => setCargoCode(e.target.value)}
                placeholder='Örn. 123456789'
                className={cn(cargoMissing && 'border-amber-500 ring-2 ring-amber-500/30')}
              />
              {cargoMissing ? (
                <p className='flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400'><AlertTriangle className='size-3.5' /> “Kargoda” için takip kodu gerekli.</p>
              ) : cargoUrl ? (
                <a className='text-primary inline-flex items-center gap-1 text-xs underline underline-offset-2' href={cargoUrl} target='_blank' rel='noreferrer'>Kargo takibini aç <ExternalLink className='size-3' /></a>
              ) : null}
            </div>
            <div className='space-y-1.5'>
              <Label htmlFor='order-note'>Not</Label>
              <Textarea id='order-note' value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder='Müşterinin notu ya da kendi notunuz…' className='min-h-[38px]' />
            </div>
          </section>

          {/* ── Müşteriye WhatsApp ── */}
          {phone && (
            <section className='rounded-xl border'>
              <button type='button' onClick={() => setWaOpen((v) => !v)} className='flex w-full items-center justify-between gap-2 px-3.5 py-3 text-start' aria-expanded={waOpen}>
                <span className='flex items-center gap-2 text-sm font-semibold'><MessageCircle className='size-4 text-[#128C4B]' /> Müşteriye hazır mesaj gönder</span>
                <span className='text-muted-foreground flex items-center gap-1 text-xs'>{template?.label}<ChevronDown className={cn('size-4 transition-transform', waOpen && 'rotate-180')} /></span>
              </button>
              {waOpen && (
                <div className='space-y-2.5 border-t px-3.5 pt-3 pb-3.5'>
                  <div className='-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]'>
                    {WA_TEMPLATES.map((t) => (
                      <button
                        key={t.key}
                        type='button'
                        onClick={() => { setTplKey(t.key); setEdited(false) }}
                        className={cn(
                          'shrink-0 rounded-full border px-3 py-1 text-xs transition-colors',
                          tplKey === t.key ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted'
                        )}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <Textarea value={message} onChange={(e) => { setMessage(e.target.value); setEdited(true) }} rows={7} className='text-sm' aria-label='Gönderilecek mesaj' />
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <p className='text-muted-foreground text-xs'>
                      {edited ? <>Elle düzenlendi · <button type='button' className='underline' onClick={() => setEdited(false)}>şablona dön</button></> : 'Göndermeden önce düzenleyebilirsiniz.'}
                      {!msgConfig?.paymentInfo && tplKey === 'payment' ? ' Ödeme bilgisini Bildirimler sayfasından ekleyin.' : ''}
                    </p>
                    <Button type='button' size='sm' className='bg-[#25D366] text-white hover:bg-[#1ebe5a]' onClick={sendWhatsApp} disabled={!message.trim()}>
                      <Send className='size-4' /> {dirty ? 'Kaydet ve gönder' : 'WhatsApp’ta gönder'}
                    </Button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ── Geçmiş ── */}
          <section className='space-y-2'>
            <h3 className='text-sm font-semibold'>Geçmiş</h3>
            <ol className='border-border relative ms-2 space-y-2.5 border-s ps-4'>
              {timeline.map((h, i) => (
                <li key={`${h.kind}-${h.at}-${i}`} className='relative text-sm'>
                  <span className={cn('absolute -start-[21px] top-1.5 size-2.5 rounded-full border-2 border-card', h.kind === 'mail' ? (h.ok ? 'bg-emerald-500' : 'bg-destructive') : i === 0 ? 'bg-primary' : 'bg-muted-foreground/40')} />
                  {h.kind === 'mail' ? (
                    <span className={cn(h.ok ? 'text-muted-foreground' : 'text-destructive')}>
                      <Mail className='me-1 inline size-3.5 align-[-2px]' />
                      {h.ok ? `Müşteriye “${orderStatusLabel(h.status)}” e-postası gönderildi` : `E-posta gönderilemedi${h.error ? `: ${h.error}` : ''}`}
                      <span className='text-muted-foreground'> · {fullDate(h.at)}</span>
                    </span>
                  ) : (
                    <>
                      <span className='font-medium'>{orderStatusLabel(h.status)}</span>
                      <span className='text-muted-foreground'> · {fullDate(h.at)}</span>
                    </>
                  )}
                </li>
              ))}
              {!history.length && <li className='text-muted-foreground text-sm'>Sipariş oluşturuldu · {fullDate(order.createdAt)}</li>}
            </ol>
            <div className='flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs'>
              <a className='text-primary inline-flex items-center gap-1 underline underline-offset-2' href={trackingLink(order.orderNo)} target='_blank' rel='noreferrer'>
                Müşterinin takip sayfası <ExternalLink className='size-3' />
              </a>
              {order.legal?.acceptedAt && <span className='text-muted-foreground'>Sözleşme onayı: {fullDate(order.legal.acceptedAt)}</span>}
            </div>
          </section>

          <DialogFooter className='gap-2 sm:items-center sm:justify-between'>
            <div className='flex gap-2 max-sm:order-last max-sm:justify-between'>
              {onDelete && (
                <Button variant='ghost' size='sm' className='text-destructive hover:text-destructive' onClick={() => setConfirmDelete(true)}>
                  <Trash2 className='size-4' /> Sil
                </Button>
              )}
              <Button variant='ghost' size='sm' onClick={handlePrint}><Printer className='size-4' /> Yazdır</Button>
            </div>
            <div className='flex gap-2'>
              <Button variant='outline' className='flex-1 sm:flex-none' onClick={() => onOpenChange(false)}>Kapat</Button>
              <Button className='flex-1 sm:min-w-32 sm:flex-none' onClick={() => save()} disabled={!dirty || saving}>
                {saving ? 'Kaydediliyor…' : status !== original && status === 'cargo' ? 'Kargoya ver' : 'Kaydet'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title='Siparişi sil'
        desc={`"${order.orderNo}" kalıcı olarak silinecek ve raporlardan da çıkar. Siparişi sadece durdurmak istiyorsanız “Siparişi iptal et”i kullanın.`}
        destructive
        confirmText='Kalıcı olarak sil'
        cancelBtnText='Vazgeç'
        handleConfirm={() => { setConfirmDelete(false); onDelete?.(order) }}
      />
    </>
  )
}

