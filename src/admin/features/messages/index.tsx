import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Mail, MailOpen, MessageCircle, Phone, Trash2 } from 'lucide-react'
import { useInbox } from '@/stores/inbox-store'
import { cn } from '@/lib/utils'
import { deleteMessage, errorMessage, fetchMessages, setMessageRead } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'

/* eslint-disable @typescript-eslint/no-explicit-any */

const WA_NUMBER_RE = /\D/g

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

export function Messages() {
  const [messages, setMessages] = useState<any[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<any>(null)
  const refreshInbox = useInbox((st) => st.refresh)

  useEffect(() => {
    fetchMessages()
      .then(setMessages)
      .catch((err) => setLoadError(errorMessage(err, 'Mesajlar yüklenemedi.')))
      .finally(() => setLoaded(true))
  }, [])

  const unread = useMemo(() => messages.filter((m) => !m.read).length, [messages])

  const toggleRead = async (m: any) => {
    try {
      await setMessageRead(m.id, !m.read)
      setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, read: !m.read } : x)))
      refreshInbox()
    } catch (err) {
      toast.error(`Güncellenemedi: ${errorMessage(err)}`)
    }
  }

  // Müşteriye yanıt verilince mesaj okundu sayılır
  const markRead = (m: any) => { if (!m.read) toggleRead(m) }

  const handleDelete = async () => {
    const target = deleteTarget
    setDeleteTarget(null)
    if (!target) return
    try {
      await deleteMessage(target.id)
      setMessages((list) => list.filter((x) => x.id !== target.id))
      toast.success('Mesaj silindi')
      refreshInbox()
    } catch (err) {
      toast.error(`Silinemedi: ${errorMessage(err)}`)
    }
  }

  return (
    <>
      <Header />
      <Main>
        <div className='mb-4'>
          <h1 className='text-2xl font-bold tracking-tight'>Mesajlar</h1>
          <p className='text-muted-foreground text-sm'>
            Sitedeki iletişim formundan gelenler · {messages.length} mesaj{unread ? `, ${unread} okunmamış` : ''}
          </p>
        </div>
        {!loaded ? (
          <p className='text-muted-foreground py-10 text-center text-sm'>Yükleniyor…</p>
        ) : loadError ? (
          <p className='text-destructive py-10 text-center text-sm'>{loadError}</p>
        ) : messages.length === 0 ? (
          <p className='text-muted-foreground bg-card rounded-xl border border-dashed py-14 text-center text-sm'>Henüz mesaj yok. Sitedeki iletişim formundan gelenler burada görünür.</p>
        ) : (
          <div className='grid gap-3'>
            {messages.map((m) => {
              const phone = String(m.telefon || '').replace(WA_NUMBER_RE, '')
              return (
                <article key={m.id} className={cn('bg-card rounded-xl border p-4', !m.read && 'border-primary/60 shadow-[0_0_0_3px] shadow-primary/10')}>
                  <div className='flex flex-wrap items-center gap-2'>
                    {!m.read && <span className='bg-primary size-2 rounded-full' aria-label='Okunmamış' />}
                    <strong>{m.isim}</strong>
                    {m.parca && <Badge variant='outline'>{m.parca}</Badge>}
                    <span className='text-muted-foreground ms-auto text-xs'>{formatDate(m.createdAt)}</span>
                  </div>
                  <p className='text-muted-foreground mt-0.5 text-sm'>{[m.eposta, m.telefon].filter(Boolean).join(' · ')}</p>
                  {m.mesaj && <p className='mt-3 text-sm leading-relaxed whitespace-pre-line'>{m.mesaj}</p>}
                  <div className='mt-4 flex flex-wrap items-center gap-2 border-t pt-3'>
                    {phone.length >= 10 && (
                      <Button size='sm' variant='outline' asChild className='text-[#128C4B]'>
                        <a href={`https://wa.me/${phone.startsWith('0') ? `9${phone}` : phone.length === 10 ? `90${phone}` : phone}`} target='_blank' rel='noreferrer' onClick={() => markRead(m)}><MessageCircle className='size-4' /> WhatsApp</a>
                      </Button>
                    )}
                    {m.eposta && (
                      <Button size='sm' variant='outline' asChild>
                        <a href={`mailto:${m.eposta}?subject=${encodeURIComponent('Ravun Atölye — mesajınız hakkında')}`} onClick={() => markRead(m)}><Mail className='size-4' /> E-posta</a>
                      </Button>
                    )}
                    {m.telefon && (
                      <Button size='sm' variant='outline' asChild>
                        <a href={`tel:${m.telefon}`} onClick={() => markRead(m)}><Phone className='size-4' /> Ara</a>
                      </Button>
                    )}
                    <div className='ms-auto flex gap-1'>
                      <Button variant='ghost' size='sm' onClick={() => toggleRead(m)} className='text-muted-foreground'>
                        {m.read ? <><Mail className='size-4' /> Okunmadı yap</> : <><MailOpen className='size-4' /> Okundu</>}
                      </Button>
                      <Button variant='ghost' size='icon' onClick={() => setDeleteTarget(m)} aria-label='Mesajı sil'>
                        <Trash2 className='text-destructive size-4' />
                      </Button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </Main>
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title='Mesajı sil'
        desc={`${deleteTarget?.isim || ''} adlı kişinin mesajı kalıcı olarak silinecek.`}
        destructive
        confirmText='Sil'
        cancelBtnText='Vazgeç'
        handleConfirm={handleDelete}
      />
    </>
  )
}
