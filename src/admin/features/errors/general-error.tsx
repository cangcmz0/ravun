import { useNavigate } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'

// Beklenmeyen bir hata olursa panel beyaz ekranda kalmaz; yenileme seçeneği sunulur.
export function GeneralError() {
  const navigate = useNavigate()
  return (
    <div className='flex h-svh flex-col items-center justify-center gap-2 px-6 text-center'>
      <h1 className='text-2xl font-bold'>Bir şeyler ters gitti</h1>
      <p className='text-muted-foreground'>Sayfayı yenilemeyi deneyin. Sorun sürerse birkaç dakika sonra tekrar bakın.</p>
      <div className='mt-6 flex gap-3'>
        <Button variant='outline' onClick={() => window.location.reload()}>Sayfayı yenile</Button>
        <Button onClick={() => navigate({ to: '/' })}>Panele git</Button>
      </div>
    </div>
  )
}
