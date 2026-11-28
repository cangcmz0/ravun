import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { ThemeSwitch } from '@/components/theme-switch'
import { RavunLogo } from '@/assets/ravun-logo'

type HeaderProps = React.HTMLAttributes<HTMLElement> & {
  fixed?: boolean
  ref?: React.Ref<HTMLElement>
}

// Üst bar: masaüstünde kenar çubuğu düğmesi, telefonda logo (gezinme alttaki menüde).
// Sağda yalnızca iki şey: siteyi aç ve tema.
export function Header({ className, fixed = true, children, ...props }: HeaderProps) {
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const onScroll = () => setOffset(document.body.scrollTop || document.documentElement.scrollTop)
    document.addEventListener('scroll', onScroll, { passive: true })
    return () => document.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header
      className={cn(
        'z-40 h-14 md:h-16',
        fixed && 'sticky top-0 w-[inherit]',
        className
      )}
      {...props}
    >
      <div
        className={cn(
          'relative flex h-full items-center gap-2 px-4 transition-shadow',
          offset > 10 && 'bg-background/80 shadow-[0_1px_0_var(--border)] backdrop-blur-lg'
        )}
      >
        <SidebarTrigger variant='ghost' className='max-md:hidden' />
        <Link to='/' className='md:hidden' aria-label='Panel ana sayfa'>
          <RavunLogo className='h-7 w-[92px]' />
        </Link>
        {children}
        <div className='ms-auto flex items-center gap-1'>
          <Button variant='ghost' size='sm' className='text-muted-foreground px-2' asChild>
            <a href='/' target='_blank' rel='noreferrer' title='Siteyi yeni sekmede aç'>
              <ExternalLink className='size-4' /> <span className='max-sm:hidden'>Siteyi aç</span>
            </a>
          </Button>
          <ThemeSwitch />
        </div>
      </div>
    </header>
  )
}
