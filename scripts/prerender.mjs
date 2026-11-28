// scripts/prerender.mjs
//
// Site istemci tarafında çizilir; WhatsApp/Instagram/Google botları JavaScript
// çalıştırmadan yalnızca HTML'i okur. Bu betik `vite build`den sonra sabit
// sayfalar (koleksiyon, hikaye, iletişim) için doğru başlık/açıklama/og:*
// etiketleriyle dist/<sayfa>/index.html kopyaları üretir.
//
// Ürün sayfaları (/urun/:id) artık burada ÜRETİLMEZ: sunucu her istekte
// veritabanındaki güncel ürünle üretir (server/seo-page.js + routes.js).
// Böylece panelden eklenen ya da düzenlenen ürünler de doğru önizleme alır.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { renderPage, structuredDataForSite } from '../server/seo-page.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const SITE_URL = (process.env.VITE_SITE_URL || 'https://ravun-tau.vercel.app').replace(/\/+$/, '')

if (!existsSync(DIST)) {
  console.error('[prerender] dist/ bulunamadı — önce `vite build` çalışmalı.')
  process.exit(1)
}

const template = readFileSync(path.join(DIST, 'index.html'), 'utf-8')

const STATIC_PAGES = [
  { slug: 'koleksiyon', title: 'Koleksiyon | Ravun', description: 'Ravun koleksiyonu: ahşap, epoksi ve özel üretim el yapımı tasarım parçaları.' },
  { slug: 'hikaye', title: 'Hikaye | Ravun', description: 'Ravun atölyesinin ahşap, epoksi ve el işçiliği hikayesi.' },
  { slug: 'iletisim', title: 'İletişim | Ravun', description: 'Ravun ile özel sipariş, teklif ve atölye iletişimi.' },
]

for (const p of STATIC_PAGES) {
  const html = renderPage(template, {
    title: p.title,
    description: p.description,
    url: `${SITE_URL}/${p.slug}`,
    image: `${SITE_URL}/og-image.jpg`,
    type: 'website',
    structuredData: structuredDataForSite(SITE_URL),
  })
  const outDir = path.join(DIST, p.slug)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(path.join(outDir, 'index.html'), html, 'utf-8')
  console.log(`[prerender] yazıldı: dist/${p.slug}/index.html`)
}

console.log(`[prerender] tamam — ${STATIC_PAGES.length} sabit sayfa üretildi (ürün sayfaları sunucuda üretilir).`)
