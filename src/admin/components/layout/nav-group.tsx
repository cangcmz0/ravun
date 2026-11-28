import { Link, useLocation } from '@tanstack/react-router'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { useNavBadge } from '@/stores/inbox-store'
import { type NavLink, type NavGroup as NavGroupProps } from './types'

export function NavGroup({ title, items }: NavGroupProps) {
  const href = useLocation({ select: (location) => location.href })
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{title}</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => (
          <SidebarMenuLink key={`${item.title}-${item.url}`} item={item as NavLink} href={href} />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}

function SidebarMenuLink({ item, href }: { item: NavLink; href: string }) {
  const { setOpenMobile } = useSidebar()
  const count = useNavBadge(String(item.url))
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActivePath(href, String(item.url))} tooltip={item.title}>
        <Link to={item.url} onClick={() => setOpenMobile(false)}>
          {item.icon && <item.icon />}
          <span>{item.title}</span>
        </Link>
      </SidebarMenuButton>
      {count > 0 && (
        <SidebarMenuBadge className='bg-sidebar-primary text-sidebar-primary-foreground rounded-full px-1.5 peer-hover/menu-button:text-sidebar-primary-foreground peer-data-[active=true]/menu-button:text-sidebar-primary-foreground'>
          {count}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  )
}

export function isActivePath(href: string, url: string) {
  const path = href.split('?')[0].replace(/\/$/, '') || '/'
  if (url === '/') return path === '/'
  return path === url || path.startsWith(`${url}/`)
}
