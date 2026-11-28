import { useState } from 'react'
import { Link, useLocation } from '@tanstack/react-router'
import {
  BarChart3,
  BellRing,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Star,
  TicketPercent,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useInbox, useNavBadge } from '@/stores/inbox-store'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { SignOutDialog } from '@/components/sign-out-dialog'
import { isActivePath } from './nav-group'

const TABS = [
  { url: '/', title: 'Panel', icon: LayoutDashboard },
  { url: '/orders', title: 'Siparişler', icon: ShoppingBag },
  { url: '/products', title: 'Ürünler', icon: Package },
  { url: '/reviews', title: 'Yorumlar', icon: Star },
] as const

const MORE = [
  { url: '/messages', title: 'Mesajlar', icon: Mail },
  { url: '/coupons', title: 'Kuponlar', icon: TicketPercent },
  { url: '/reports', title: 'Raporlar', icon: BarChart3 },
  { url: '/settings', title: 'Site ayarları', icon: Settings },
  { url: '/notifications', title: 'Bildirimler', icon: BellRing },
  { url: '/security', title: 'Güvenlik & yedek', icon: ShieldCheck },
] as const

function Count({ n, className }: { n: number; className?: string }) {
  if (!n) return null
  return (
    <span className={cn('bg-primary text-primary-foreground grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] leading-none font-bold', className)}>
      {n > 99 ? '99+' : n}
    </span>
  )
}

function Tab({ url, title, icon: Icon, href }: { url: string; title: string; icon: React.ElementType; href: string }) {
  const active = isActivePath(href, url)
  const n = useNavBadge(url)
  return (
    <Link
      to={url}
      className={cn(
        'relative flex flex-1 flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-semibold transition-colors',
        active ? 'text-foreground' : 'text-muted-foreground'
      )}
      aria-current={active ? 'page' : undefined}
    >
      <span className={cn('relative grid h-8 w-12 place-items-center rounded-full transition-colors', active && 'bg-primary/15 text-primary')}>
        <Icon className='size-5' />
        <Count n={n} className='absolute -end-0.5 -top-1' />
      </span>
      {title}
    </Link>
  )
}

// Telefonda alt menü: en sık kullanılan dört sayfa + "Daha fazla" çekmecesi
export function MobileTabBar() {
  const href = useLocation({ select: (l) => l.href })
  const [open, setOpen] = useState(false)
  const [signOut, setSignOut] = useState(false)
  const unread = useInbox((s) => s.unreadMessages)
  const moreActive = MORE.some((m) => isActivePath(href, m.url))

  return (
    <>
      <nav
        className='bg-card/95 fixed inset-x-0 bottom-0 z-40 flex border-t px-2 pt-1 pb-[max(env(safe-area-inset-bottom),6px)] shadow-[0_-8px_24px_-16px_rgba(43,33,21,.35)] backdrop-blur-md md:hidden'
        aria-label='Panel menüsü'
      >
        {TABS.map((t) => <Tab key={t.url} {...t} href={href} />)}
        <button
          type='button'
          onClick={() => setOpen(true)}
          className={cn('relative flex flex-1 flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-semibold', moreActive ? 'text-foreground' : 'text-muted-foreground')}
        >
          <span className={cn('relative grid h-8 w-12 place-items-center rounded-full', moreActive && 'bg-primary/15 text-primary')}>
            <Menu className='size-5' />
            <Count n={unread} className='absolute -end-0.5 -top-1' />
          </span>
          Daha fazla
        </button>
      </nav>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side='bottom' className='rounded-t-2xl pb-[max(env(safe-area-inset-bottom),16px)]'>
          <SheetHeader className='pb-0'>
            <SheetTitle>Diğer sayfalar</SheetTitle>
          </SheetHeader>
          <div className='grid grid-cols-3 gap-2 px-4'>
            {MORE.map((m) => {
              const active = isActivePath(href, m.url)
              return (
                <Link
                  key={m.url}
                  to={m.url}
                  onClick={() => setOpen(false)}
                  className={cn(
                    'relative flex flex-col items-center gap-2 rounded-xl border p-3 text-center text-xs font-medium',
                    active ? 'border-primary bg-primary/10' : 'bg-card'
                  )}
                >
                  <m.icon className='text-muted-foreground size-5' />
                  {m.title}
                  {m.url === '/messages' && <Count n={unread} className='absolute end-2 top-2' />}
                </Link>
              )
            })}
          </div>
          <div className='grid grid-cols-2 gap-2 px-4'>
            <a href='/' target='_blank' rel='noreferrer' className='flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium'>
              <ExternalLink className='size-4' /> Siteyi aç
            </a>
            <button type='button' onClick={() => { setOpen(false); setSignOut(true) }} className='text-destructive flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium'>
              <LogOut className='size-4' /> Çıkış yap
            </button>
          </div>
        </SheetContent>
      </Sheet>
      <SignOutDialog open={signOut} onOpenChange={setSignOut} />
    </>
  )
}
