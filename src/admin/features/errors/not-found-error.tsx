import { useNavigate, useRouter } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'

export function NotFoundError() {
  const navigate = useNavigate()
  const { history } = useRouter()
  return (
    <div className='flex h-svh flex-col items-center justify-center gap-2 px-6 text-center'>
      <h1 className='text-[6rem] leading-tight font-bold'>404</h1>
      <p className='font-medium'>Sayfa bulunamadı</p>
      <p className='text-muted-foreground'>Aradığınız sayfa yok ya da taşınmış olabilir.</p>
      <div className='mt-6 flex gap-3'>
        <Button variant='outline' onClick={() => history.go(-1)}>Geri dön</Button>
        <Button onClick={() => navigate({ to: '/' })}>Panele git</Button>
      </div>
    </div>
  )
}
