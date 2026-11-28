import { ExternalLink, LogOut } from 'lucide-react'
import useDialogState from '@/hooks/use-dialog-state'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { SignOutDialog } from '@/components/sign-out-dialog'

// Kenar çubuğunun altı: siteyi aç ve çıkış (şablondaki profil menüsü yerine iki net düğme)
export function NavUser() {
  const [open, setOpen] = useDialogState()
  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton asChild tooltip='Siteyi aç'>
            <a href='/' target='_blank' rel='noopener noreferrer'>
              <ExternalLink />
              <span>Siteyi aç</span>
            </a>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton tooltip='Çıkış yap' onClick={() => setOpen(true)} className='text-sidebar-foreground/70'>
            <LogOut />
            <span>Çıkış yap</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <SignOutDialog open={!!open} onOpenChange={setOpen} />
    </>
  )
}
