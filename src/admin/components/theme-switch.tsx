import { useEffect } from 'react'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from '@/context/theme-provider'
import { Button } from '@/components/ui/button'

// Tek dokunuşla açık/koyu tema
export function ThemeSwitch() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const dark = (resolvedTheme ?? theme) === 'dark'

  useEffect(() => {
    const metaThemeColor = document.querySelector("meta[name='theme-color']")
    if (metaThemeColor) metaThemeColor.setAttribute('content', dark ? '#1C140C' : '#EFE7DA')
  }, [dark])

  return (
    <Button
      variant='ghost'
      size='icon'
      className='rounded-full'
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      title={dark ? 'Açık temaya geç' : 'Koyu temaya geç'}
      aria-label={dark ? 'Açık temaya geç' : 'Koyu temaya geç'}
    >
      {dark ? <Sun className='size-[1.15rem]' /> : <Moon className='size-[1.15rem]' />}
    </Button>
  )
}
