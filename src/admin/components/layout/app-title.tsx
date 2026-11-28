import { Link } from '@tanstack/react-router'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { RavunLogo } from '@/assets/ravun-logo'

export function AppTitle() {
  const { setOpenMobile } = useSidebar()
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          size='lg'
          className='gap-0 py-0 hover:bg-transparent active:bg-transparent'
          asChild
        >
          <div>
            <Link
              to='/'
              onClick={() => setOpenMobile(false)}
              className='flex min-w-0 flex-1 flex-col items-start leading-tight'
              aria-label='Ravun Yönetim Paneli — ana sayfa'
            >
              <RavunLogo className='-ms-1 h-8 w-[104px]' />
              <span className='text-sidebar-foreground/60 ps-0.5 text-[10px] font-semibold tracking-[0.22em] uppercase'>Atölye paneli</span>
            </Link>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
