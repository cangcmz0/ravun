import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  DEFAULT_CATEGORIES,
  PRODUCT_STATUS,
  certificateNo as buildCertificateNo,
  compressImageFile,
} from '@/lib/ravun-data'
import { errorMessage, uploadImage } from '@/lib/api'
import { GalleryEditor } from './gallery-editor'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { cn } from '@/lib/utils'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

/* Durum seçenekleri — value'lar bilerek PRODUCT_STATUS[key].label ile aynı
   tutuluyor. site/admin'deki normalizeProductStatus() anahtar kelime eşleşmesi
   yapıyor (örn. "arşiv" -> similar, "satıldı" -> sold); bu etiketler o eşleşmeyi
   doğru tetikleyecek şekilde seçildi, sakın rastgele metinle değiştirme. */
const STATUS_OPTIONS = (['available', 'single', 'draft', 'sold', 'similar'] as const).map(
  (key) => ({ key, label: PRODUCT_STATUS[key].label as string })
)
/* loadProducts() zaten normalize edilmiş anahtarı (örn. "similar") döndürür,
   ama <Select> seçenekleri etiket (örn. "Arşiv") değeriyle çalışıyor. İkisini
   birbirine çevirmezsek: bir ürünü düzenleyip durumu hiç değiştirmeden
   kaydetmek, form.status'u ham anahtar olarak geri gönderir — "similar" ise
   normalizeProductStatus onu bir daha "arşiv/archive" olarak tanımadığından
   bir sonraki yüklemede sessizce "Satışta"ya döner. */
function keyToStatusLabel(value?: string) {
  const found = STATUS_OPTIONS.find((s) => s.key === value)
  return found ? found.label : value || ''
}

type ColorRow = { hex: string; name: string }

function toColorRows(colors?: string[], names?: string[]): ColorRow[] {
  const c = Array.isArray(colors) && colors.length ? colors : ['#1a6b4a']
  const n = Array.isArray(names) && names.length ? names : ['Zümrüt']
  return c.map((hex, i) => ({ hex, name: n[i] || '' }))
}

function emptyForm(nextId: number, nextSortOrder: number, category = DEFAULT_CATEGORIES[0]) {
  return {
    id: nextId,
    title: '',
    category,
    tag: 'ATÖLYE',
    price: 0,
    status: '',
    stock: 'Sipariş üzerine',
    delivery: '2–3 hafta',
    dimensions: '',
    weight: '',
    materials: [] as string[],
    sizes: ['Standart'] as string[],
    colorRows: [{ hex: '#1a6b4a', name: 'Zümrüt' }] as ColorRow[],
    gallery: [] as string[],
    desc: '',
    longDesc: '',
    story: '',
    craftTime: '',
    finish: 'Doğal yağ bitiş',
    repeatable: 'Aynı desen tekrarlanmaz',
    certificateNo: '',
    materialNote: '',
    careSummary: '',
    careTips: [] as string[],
    packageNote: '',
    visible: true,
    homeVisible: false,
    featured: false,
    giftEligible: true,
    sortOrder: nextSortOrder,
  }
}

type ProductFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  product: any | null // null = yeni ürün
  duplicateOf?: any | null // dolu ise: bu ürünün kopyası (yeni ürün olarak) açılır
  categories?: string[]
  nextId: number
  nextSortOrder: number
  onSave: (product: any) => Promise<boolean>
  allProducts?: any[]
}

export function ProductFormDialog({
  open,
  onOpenChange,
  product: editProduct,
  duplicateOf,
  categories = DEFAULT_CATEGORIES,
  nextId,
  nextSortOrder,
  onSave,
}: ProductFormDialogProps) {
  const [form, setForm] = useState(() => emptyForm(nextId, nextSortOrder, categories[0]))
  const [pendingUploads, setPendingUploads] = useState(0)
  const [initialJson, setInitialJson] = useState('')
  const uploading = pendingUploads > 0
  const isEdit = Boolean(editProduct)
  const isDuplicate = !editProduct && Boolean(duplicateOf)
  // Düzenlenen ya da kopyalanan ürün (form bunun bilgileriyle dolar)
  const product = editProduct || duplicateOf || null
  // Ürünün mevcut kategorisi listede yoksa (eski veri) seçenekler arasında yine görünsün.
  const categoryOptions = form.category && !categories.includes(form.category) ? [...categories, form.category] : categories

  useEffect(() => {
    if (!open) return
    if (product) {
      const next = {
        id: product.id,
        title: product.title || '',
        category: product.category || categories[0],
        tag: product.tag || 'ATÖLYE',
        price: Number(product.price) || 0,
        status: keyToStatusLabel(product.status),
        stock: product.stock || 'Sipariş üzerine',
        delivery: product.delivery || '2–3 hafta',
        dimensions: product.dimensions || '',
        weight: product.weight || '',
        materials: Array.isArray(product.materials) ? product.materials : [],
        sizes: Array.isArray(product.sizes) && product.sizes.length ? product.sizes : ['Standart'],
        colorRows: toColorRows(product.colors, product.colorNames),
        // Aynı fotoğraf galeride iki kez durmasın (sürükle-bırak fotoğrafları adresinden tanır)
        gallery: [...new Set<string>(Array.isArray(product.gallery) && product.gallery.length ? product.gallery : (product.image ? [product.image] : []))],
        desc: product.desc || '',
        longDesc: product.longDesc || '',
        story: product.story || '',
        craftTime: product.craftTime || '',
        finish: product.finish || 'Doğal yağ bitiş',
        repeatable: product.repeatable || 'Aynı desen tekrarlanmaz',
        certificateNo: product.certificateNo || '',
        materialNote: product.materialNote || '',
        careSummary: product.careSummary || '',
        careTips: Array.isArray(product.careTips) ? product.careTips : [],
        packageNote: product.packageNote || '',
        visible: product.visible !== false,
        homeVisible: Boolean(product.homeVisible),
        featured: Boolean(product.featured),
        giftEligible: product.giftEligible !== false,
        sortOrder: Number(product.sortOrder) || nextSortOrder,
        // Kopya: yeni numara, gizli başlar, listede aslının hemen arkasına yerleşir.
        ...(isDuplicate ? {
          id: nextId,
          title: `${product.title || 'Ürün'} (kopya)`,
          certificateNo: '',
          visible: false,
          homeVisible: false,
          featured: false,
          sortOrder: (Number(product.sortOrder) || nextSortOrder) + 5,
        } : {}),
      }
      setForm(next)
      setInitialJson(JSON.stringify(next))
    } else {
      const next = emptyForm(nextId, nextSortOrder, categories[0])
      setForm(next)
      setInitialJson(JSON.stringify(next))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editProduct, duplicateOf])

  const set = <K extends string>(key: K) => (value: any) =>
    setForm((f) => ({ ...f, [key]: value }))

  // Seçilen/bırakılan fotoğraflar sırayla sıkıştırılıp sunucuya yüklenir; her biri
  // bitince galerinin sonuna eklenir (yüklenirken yerinde bekleme kutusu görünür).
  const handleFiles = async (files: File[]) => {
    const list = files.slice(0, 12)
    if (!list.length) return
    setPendingUploads((n) => n + list.length)
    for (const file of list) {
      try {
        const url = await uploadImage(await compressImageFile(file, { pad: false }))
        setForm((f) => ({ ...f, gallery: f.gallery.includes(url) ? f.gallery : [...f.gallery, url] }))
      } catch (err) {
        toast.error(`${file.name} yüklenemedi: ${errorMessage(err)}`)
      } finally {
        setPendingUploads((n) => Math.max(0, n - 1))
      }
    }
  }

  const setColorRow = (idx: number, patch: Partial<ColorRow>) =>
    setForm((f) => ({
      ...f,
      colorRows: f.colorRows.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    }))
  const addColorRow = () =>
    setForm((f) => ({ ...f, colorRows: [...f.colorRows, { hex: '#1a6b4a', name: '' }] }))
  const removeColorRow = (idx: number) =>
    setForm((f) => ({ ...f, colorRows: f.colorRows.filter((_, i) => i !== idx) }))

  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [showDetails, setShowDetails] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setErrors({})
    setShowDetails(false)
  }, [open, editProduct, duplicateOf])
  // Form açıldığındaki hali saklanır; kaydedilmemiş değişiklikle kapatılırsa sorulur.
  const dirty = open && initialJson !== '' && JSON.stringify(form) !== initialJson

  const requestClose = (next: boolean) => {
    if (next) return onOpenChange(true)
    if (dirty && !saving) setConfirmClose(true)
    else onOpenChange(false)
  }

  const focusField = (id: string) => {
    const el = document.getElementById(id)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) setTimeout(() => el.focus(), 250)
  }

  const handleSubmit = async () => {
    if (saving || uploading) return
    const title = form.title.trim()
    const price = Number(form.price)
    const errs: Record<string, string> = {}
    if (!form.gallery.length) errs.gallery = 'En az bir fotoğraf ekleyin.'
    if (!title) errs.title = 'Ürün adını yazın.'
    if (!Number.isFinite(price) || price <= 0) errs.price = 'Geçerli bir fiyat yazın.'
    setErrors(errs)
    const first = Object.keys(errs)[0]
    if (first) {
      focusField(first === 'gallery' ? 'pf-gallery' : first === 'title' ? 'pf-title' : 'pf-price')
      toast.error(errs[first])
      return
    }
    const cleanColors = form.colorRows.filter((r) => r.hex)
    const materials = form.materials.filter(Boolean)
    const sizes = form.sizes.filter(Boolean)
    const careTips = form.careTips.filter(Boolean)
    const finalProduct = {
      ...(product || {}),
      id: form.id,
      title,
      category: form.category,
      tag: form.tag.trim() || 'ATÖLYE',
      price: Math.round(price),
      status: form.status,
      stock: form.stock.trim(),
      delivery: form.delivery.trim(),
      dimensions: form.dimensions.trim(),
      weight: form.weight.trim(),
      materials,
      sizes: sizes.length ? sizes : ['Standart'],
      colors: cleanColors.length ? cleanColors.map((r) => r.hex) : ['#1a6b4a'],
      colorNames: cleanColors.length ? cleanColors.map((r) => r.name || '') : ['Zümrüt'],
      gallery: form.gallery,
      image: form.gallery[0],
      desc: form.desc.trim(),
      longDesc: form.longDesc.trim() || form.desc.trim(),
      story: form.story.trim(),
      craftTime: form.craftTime.trim(),
      finish: form.finish.trim(),
      repeatable: form.repeatable.trim(),
      certificateNo: form.certificateNo.trim() || buildCertificateNo({ id: form.id }),
      materialNote: form.materialNote.trim(),
      careSummary: form.careSummary.trim(),
      careTips,
      packageNote: form.packageNote.trim(),
      visible: form.visible,
      homeVisible: form.homeVisible,
      featured: form.featured,
      giftEligible: form.giftEligible,
      sortOrder: form.sortOrder,
    }
    setSaving(true)
    const ok = await onSave(finalProduct)
    setSaving(false)
    if (ok) onOpenChange(false)
  }

  const err = (k: string) => errors[k] ? <p className='text-destructive text-xs font-medium'>{errors[k]}</p> : null
  const clearErr = (k: string) => errors[k] && setErrors((e) => { const n = { ...e }; delete n[k]; return n })

  return (
    <>
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent className='gap-0 overflow-y-auto p-0 sm:max-h-[92vh] sm:max-w-3xl max-sm:p-0' onPointerDownOutside={(e) => { if (dirty) e.preventDefault() }}>
        <DialogHeader className='bg-background/95 sticky top-0 z-10 border-b px-5 py-4 text-start backdrop-blur max-sm:px-4'>
          <DialogTitle className='pe-8'>{isEdit ? 'Ürünü düzenle' : isDuplicate ? 'Ürünü kopyala' : 'Yeni ürün'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `${form.certificateNo || `RVN-${String(form.id).padStart(3, '0')}`} · değişiklikler kaydedince sitede görünür`
              : isDuplicate
                ? 'Bilgiler ve fotoğraflar kopyalandı. Değiştirip kaydedin; kopya gizli olarak eklenir.'
                : 'Fotoğraf, ad ve fiyat yeterli; gerisini sonra da doldurabilirsiniz.'}
          </DialogDescription>
        </DialogHeader>

        <div ref={bodyRef} className='space-y-7 px-5 py-5 max-sm:px-4'>
          {/* ── 1. Fotoğraflar ── */}
          <section id='pf-gallery' className='space-y-2 scroll-mt-24'>
            <SectionTitle n={1} title='Fotoğraflar' hint='İlk fotoğraf kapak olur. Sürükleyerek sıralayın.' />
            <div className={cn('rounded-xl', errors.gallery && 'ring-destructive ring-2 ring-offset-2 ring-offset-background')}>
              <GalleryEditor
                images={form.gallery}
                onChange={(gallery) => { clearErr('gallery'); setForm((f) => ({ ...f, gallery })) }}
                onFiles={(files) => { clearErr('gallery'); return handleFiles(files) }}
                pending={pendingUploads}
              />
            </div>
            {err('gallery')}
            <p className='text-muted-foreground text-xs'>
              Fotoğraflar otomatik döndürülür ve sıkıştırılır. Sitedeki kartlar 4:3 oranındadır; ürünü kadrajın ortasında, yatay çekin.
            </p>
          </section>

          {/* ── 2. Temel bilgiler ── */}
          <section className='space-y-4'>
            <SectionTitle n={2} title='Temel bilgiler' />
            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='grid gap-1.5 sm:col-span-2'>
                <Label htmlFor='pf-title'>Ürün adı *</Label>
                <Input id='pf-title' value={form.title} onChange={(e) => { clearErr('title'); set('title')(e.target.value) }} placeholder='Örn. Yeşim Raf' aria-invalid={!!errors.title} />
                {err('title')}
              </div>
              <div className='grid gap-1.5'>
                <Label htmlFor='pf-price'>Fiyat *</Label>
                <div className='relative'>
                  <Input id='pf-price' type='number' inputMode='numeric' min={0} value={form.price === 0 && !isEdit ? '' : form.price} onChange={(e) => { clearErr('price'); set('price')(e.target.value) }} placeholder='0' className='pe-10' aria-invalid={!!errors.price} />
                  <span className='text-muted-foreground pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm'>TL</span>
                </div>
                {err('price')}
              </div>
              <div className='grid gap-1.5'>
                <Label>Kategori</Label>
                <Select value={form.category} onValueChange={set('category')}>
                  <SelectTrigger className='w-full'><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {categoryOptions.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className='grid gap-1.5 sm:col-span-2'>
                <Label>Satış durumu</Label>
                <div className='flex flex-wrap gap-2'>
                  {[{ key: '', label: 'Satışta' }, ...STATUS_OPTIONS.filter((s) => s.key !== 'available')].map((s) => {
                    const on = (form.status || '') === s.label || (!form.status && s.key === '') || (s.key === '' && form.status === PRODUCT_STATUS.available.label)
                    return (
                      <button
                        key={s.key || 'default'}
                        type='button'
                        onClick={() => set('status')(s.key === '' ? '' : s.label)}
                        className={cn('rounded-full border px-3 py-1.5 text-sm transition-colors', on ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-muted')}
                      >
                        {s.label}
                      </button>
                    )
                  })}
                </div>
                <p className='text-muted-foreground text-xs'>“Tek parça”: yalnızca bir adet var. “Satıldı / Arşiv”: sitede görünür ama sipariş verilemez.</p>
              </div>
              <div className='grid gap-1.5 sm:col-span-2'>
                <Label htmlFor='pf-desc'>Kısa açıklama</Label>
                <Textarea id='pf-desc' rows={2} value={form.desc} onChange={(e) => set('desc')(e.target.value)} placeholder='Ürün kartlarında görünen bir-iki cümle' />
              </div>
              <div className='grid gap-1.5'>
                <Label htmlFor='pf-delivery'>Teslim süresi</Label>
                <Input id='pf-delivery' value={form.delivery} onChange={(e) => set('delivery')(e.target.value)} placeholder='2–3 hafta' />
              </div>
              <div className='grid gap-1.5'>
                <Label htmlFor='pf-dimensions'>Ölçü</Label>
                <Input id='pf-dimensions' value={form.dimensions} onChange={(e) => set('dimensions')(e.target.value)} placeholder='40 × 20 × 4 cm' />
              </div>
            </div>
          </section>

          {/* ── 3. Seçenekler ── */}
          <section className='space-y-4'>
            <SectionTitle n={3} title='Seçenekler' hint='Müşterinin ürün sayfasında seçebileceği boyut ve renkler.' />
            <div className='grid gap-1.5'>
              <Label htmlFor='pf-sizes'>Boyutlar <span className='text-muted-foreground font-normal'>(virgülle ayırın)</span></Label>
              <Input id='pf-sizes' value={form.sizes.join(', ')} onChange={(e) => set('sizes')(e.target.value.split(',').map((x) => x.trimStart()))} placeholder='60 cm, 80 cm, Özel ölçü' />
              <div className='flex flex-wrap gap-1.5'>
                {form.sizes.map((x) => x.trim()).filter(Boolean).map((x, i) => <span key={`${x}-${i}`} className='bg-muted rounded-full px-2.5 py-0.5 text-xs'>{x}</span>)}
              </div>
            </div>
            <div className='space-y-2'>
              <Label>Renkler</Label>
              <div className='grid gap-2 sm:grid-cols-2'>
                {form.colorRows.map((row, i) => (
                  <div key={i} className='flex items-center gap-2'>
                    <input
                      type='color'
                      value={row.hex}
                      onChange={(e) => setColorRow(i, { hex: e.target.value })}
                      className='h-9 w-10 shrink-0 cursor-pointer rounded-md border'
                      aria-label='Renk seç'
                    />
                    <Input value={row.name} onChange={(e) => setColorRow(i, { name: e.target.value })} placeholder='Renk adı (ör. Zümrüt)' />
                    <Button type='button' variant='ghost' size='icon' onClick={() => removeColorRow(i)} disabled={form.colorRows.length <= 1} aria-label='Rengi sil'>
                      <Trash2 className='size-4' />
                    </Button>
                  </div>
                ))}
              </div>
              <Button type='button' variant='outline' size='sm' onClick={addColorRow}>
                <Plus className='size-4' /> Renk ekle
              </Button>
            </div>
          </section>

          {/* ── 4. Görünürlük ── */}
          <section className='space-y-3'>
            <SectionTitle n={4} title='Sitede görünürlük' />
            <div className='grid gap-2 sm:grid-cols-2'>
              <ToggleRow title='Sitede görünür' desc='Kapalıysa ürün koleksiyonda ve aramada çıkmaz.' checked={form.visible} onChange={set('visible')} />
              <ToggleRow title='Ana sayfada göster' desc='Ana sayfadaki seçkin parçalar bölümünde.' checked={form.homeVisible} onChange={set('homeVisible')} />
              <ToggleRow title='Öne çıkan' desc='Koleksiyonda başa alınır.' checked={form.featured} onChange={set('featured')} />
              <ToggleRow title='Hediye paketine uygun' desc='Ürün sayfasında hediye paketi seçeneği.' checked={form.giftEligible} onChange={set('giftEligible')} />
            </div>
          </section>

          {/* ── 5. Detaylar (isteğe bağlı) ── */}
          <section className='rounded-xl border'>
            <button type='button' onClick={() => setShowDetails((v) => !v)} className='flex w-full items-center justify-between gap-3 px-4 py-3.5 text-start' aria-expanded={showDetails}>
              <span>
                <span className='block text-sm font-semibold'>Detaylar ve hikâye <span className='text-muted-foreground font-normal'>(isteğe bağlı)</span></span>
                <span className='text-muted-foreground block text-xs'>Uzun açıklama, hikâye, malzeme, bakım, sertifika, etiket…</span>
              </span>
              <ChevronDown className={cn('text-muted-foreground size-4 shrink-0 transition-transform', showDetails && 'rotate-180')} />
            </button>
            {showDetails && (
              <div className='space-y-4 border-t px-4 pt-4 pb-5'>
                <div className='grid gap-1.5'>
                  <Label htmlFor='pf-longDesc'>Uzun açıklama</Label>
                  <Textarea id='pf-longDesc' rows={3} value={form.longDesc} onChange={(e) => set('longDesc')(e.target.value)} placeholder='Ürün sayfasındaki açıklama (boşsa kısa açıklama kullanılır)' />
                </div>
                <div className='grid gap-1.5'>
                  <Label htmlFor='pf-story'>Hikâye</Label>
                  <Textarea id='pf-story' rows={3} value={form.story} onChange={(e) => set('story')(e.target.value)} placeholder='“Bu parçanın hikayesi” bölümünde görünür' />
                </div>
                <div className='grid gap-4 sm:grid-cols-2'>
                  <div className='grid gap-1.5'>
                    <Label htmlFor='pf-tag'>Kart etiketi</Label>
                    <Input id='pf-tag' value={form.tag} onChange={(e) => set('tag')(e.target.value)} placeholder='ATÖLYE' />
                  </div>
                  <div className='grid gap-1.5'>
                    <Label htmlFor='pf-stock'>Stok notu</Label>
                    <Input id='pf-stock' value={form.stock} onChange={(e) => set('stock')(e.target.value)} placeholder='Sipariş üzerine' />
                  </div>
                  <div className='grid gap-1.5'>
                    <Label htmlFor='pf-weight'>Ağırlık</Label>
                    <Input id='pf-weight' value={form.weight} onChange={(e) => set('weight')(e.target.value)} placeholder='1.2 kg' />
                  </div>
                  <div className='grid gap-1.5'>
                    <Label htmlFor='pf-craftTime'>El işçiliği süresi</Label>
                    <Input id='pf-craftTime' value={form.craftTime} onChange={(e) => set('craftTime')(e.target.value)} placeholder='18 saat' />
                  </div>
                  <div className='grid gap-1.5'>
                    <Label htmlFor='pf-finish'>Yüzey bitişi</Label>
                    <Input id='pf-finish' value={form.finish} onChange={(e) => set('finish')(e.target.value)} />
                  </div>
                  <div className='grid gap-1.5'>
                    <Label htmlFor='pf-certNo'>Parça no <span className='text-muted-foreground font-normal'>(boşsa otomatik)</span></Label>
                    <Input id='pf-certNo' value={form.certificateNo} onChange={(e) => set('certificateNo')(e.target.value)} placeholder={`RVN-${String(form.id).padStart(3, '0')}`} />
                  </div>
                  <div className='grid gap-1.5 sm:col-span-2'>
                    <Label htmlFor='pf-repeatable'>Tekrar durumu</Label>
                    <Input id='pf-repeatable' value={form.repeatable} onChange={(e) => set('repeatable')(e.target.value)} placeholder='Aynı desen tekrarlanmaz' />
                  </div>
                  <div className='grid gap-1.5 sm:col-span-2'>
                    <Label htmlFor='pf-materials'>Malzemeler <span className='text-muted-foreground font-normal'>(her satıra bir tane)</span></Label>
                    <Textarea id='pf-materials' rows={3} value={form.materials.join('\n')} onChange={(e) => set('materials')(e.target.value.split('\n'))} placeholder={'Türk cevizi\nZümrüt epoksi'} />
                  </div>
                </div>
                <div className='grid gap-1.5'>
                  <Label htmlFor='pf-materialNote'>Malzeme notu</Label>
                  <Textarea id='pf-materialNote' rows={2} value={form.materialNote} onChange={(e) => set('materialNote')(e.target.value)} />
                </div>
                <div className='grid gap-1.5'>
                  <Label htmlFor='pf-careSummary'>Bakım özeti</Label>
                  <Textarea id='pf-careSummary' rows={2} value={form.careSummary} onChange={(e) => set('careSummary')(e.target.value)} />
                </div>
                <div className='grid gap-1.5'>
                  <Label htmlFor='pf-careTips'>Bakım önerileri <span className='text-muted-foreground font-normal'>(her satıra bir tane)</span></Label>
                  <Textarea id='pf-careTips' rows={3} value={form.careTips.join('\n')} onChange={(e) => set('careTips')(e.target.value.split('\n'))} />
                </div>
                <div className='grid gap-1.5'>
                  <Label htmlFor='pf-packageNote'>Paketleme notu</Label>
                  <Textarea id='pf-packageNote' rows={2} value={form.packageNote} onChange={(e) => set('packageNote')(e.target.value)} />
                </div>
              </div>
            )}
          </section>
        </div>

        <DialogFooter className='bg-background/95 sticky bottom-0 z-10 border-t px-5 py-3 backdrop-blur max-sm:mx-0 max-sm:mb-0 max-sm:px-4 max-sm:pb-[max(env(safe-area-inset-bottom),12px)] max-sm:flex-row sm:items-center'>
          {dirty && <span className='text-muted-foreground me-auto text-xs max-sm:hidden'>Kaydedilmemiş değişiklikler var</span>}
          <Button type='button' variant='outline' className='max-sm:flex-1' onClick={() => requestClose(false)}>Vazgeç</Button>
          <Button type='button' onClick={handleSubmit} disabled={saving || uploading} className='max-sm:flex-[2] sm:min-w-36'>
            {uploading ? 'Fotoğraf yükleniyor…' : saving ? 'Kaydediliyor…' : isEdit ? 'Kaydet' : isDuplicate ? 'Kopyayı kaydet' : 'Ürünü ekle'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ConfirmDialog
      open={confirmClose}
      onOpenChange={setConfirmClose}
      title='Değişiklikler kaydedilmedi'
      desc='Formu kapatırsanız yaptığınız değişiklikler kaybolur.'
      confirmText='Kaydetmeden kapat'
      cancelBtnText='Düzenlemeye dön'
      destructive
      handleConfirm={() => { setConfirmClose(false); onOpenChange(false) }}
    />
    </>
  )
}

function SectionTitle({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className='flex items-start gap-2.5'>
      <span className='bg-foreground text-background mt-px grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold'>{n}</span>
      <div>
        <h3 className='text-sm leading-5 font-semibold'>{title}</h3>
        {hint && <p className='text-muted-foreground text-xs'>{hint}</p>}
      </div>
    </div>
  )
}

function ToggleRow({ title, desc, checked, onChange }: { title: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className='bg-card flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3'>
      <span>
        <span className='block text-sm font-medium'>{title}</span>
        <span className='text-muted-foreground block text-xs'>{desc}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  )
}
