// ── SAYFA ÖNİZLEMESİ (WhatsApp / Instagram / Google) ──
// Site istemci tarafında çizildiği için paylaşım botları yalnızca HTML'in
// <head> kısmını okur. Bu modül index.html şablonundaki başlık, açıklama,
// og:* / twitter:* etiketlerini ve JSON-LD verisini sayfaya göre değiştirir.
// • scripts/prerender.mjs: derleme anında sabit sayfalar (koleksiyon, hikaye, iletişim)
// • server/routes.js: /urun/:id her istekte veritabanındaki GÜNCEL ürünle üretilir
//   (panelden eklenen/düzenlenen ürünler de doğru önizleme alır)

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// JSON bir <script> etiketine gömülürken "</script>" ile erken kapanmasın
export function jsonForScript(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

export function certificateNo(product) {
  const id = Number(product?.id) || 1
  return product?.certificateNo || `RVN-${String(id).padStart(3, '0')}`
}

function isUnavailable(product) {
  const st = String(product?.status || '').toLocaleLowerCase('tr-TR')
  return ['sold', 'similar', 'draft'].includes(st) || /sat[ıi]ld|arşiv|arsiv/.test(st)
}

export function metaDescriptionForProduct(product) {
  const desc = String(product?.desc || '').trim()
  const raw = `${product.title}${desc ? ` — ${desc}` : ''} Parça No: ${certificateNo(product)}. Ravun atölyesinde el yapımı ahşap ve epoksi tasarım.`
  return raw.length > 300 ? `${raw.slice(0, 297)}…` : raw
}

export function structuredDataForSite(siteUrl) {
  const abs = (p) => `${siteUrl}${p}`
  return [
    { '@context': 'https://schema.org', '@type': 'Organization', name: 'Ravun', url: abs('/'), logo: abs('/assets/ravun-logo.webp'), sameAs: ['https://instagram.com/ravun.atolye'] },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Ravun', url: abs('/'), potentialAction: { '@type': 'SearchAction', target: abs('/koleksiyon?q={search_term_string}'), 'query-input': 'required name=search_term_string' } },
  ]
}

export function absoluteUrl(siteUrl, p = '/') {
  const s = String(p || '/')
  if (/^https?:\/\//i.test(s)) return s
  return `${siteUrl}${s.startsWith('/') ? '' : '/'}${s}`
}

export function productPageOptions(product, siteUrl) {
  const abs = (p) => absoluteUrl(siteUrl, p)
  const url = abs(`/urun/${product.id}`)
  const gallery = (Array.isArray(product.gallery) && product.gallery.length ? product.gallery : [product.image]).filter(Boolean)
  const images = gallery.slice(0, 6).map(abs)
  const description = metaDescriptionForProduct(product)
  const price = String(Math.round(Number(product.price) || 0))
  const structuredData = [
    { '@context': 'https://schema.org', '@type': 'Organization', name: 'Ravun', url: abs('/'), logo: abs('/assets/ravun-logo.webp'), sameAs: ['https://instagram.com/ravun.atolye'] },
    {
      '@context': 'https://schema.org', '@type': 'Product',
      name: product.title,
      description,
      image: images,
      sku: certificateNo(product),
      brand: { '@type': 'Brand', name: 'Ravun' },
      category: product.category,
      material: (product.materials || []).join(', '),
      offers: {
        '@type': 'Offer',
        url,
        priceCurrency: 'TRY',
        price,
        availability: isUnavailable(product) ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
        itemCondition: 'https://schema.org/NewCondition',
      },
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Ravun', item: abs('/') },
        { '@type': 'ListItem', position: 2, name: 'Koleksiyon', item: abs('/koleksiyon') },
        { '@type': 'ListItem', position: 3, name: product.title, item: url },
      ],
    },
  ]
  return {
    title: `${product.title} | Ravun`,
    description,
    url,
    image: images[0] || abs('/og-image.jpg'),
    type: 'product',
    structuredData,
    priceMeta: { amount: price },
  }
}

// index.html şablonundaki meta blokları değiştirilir. Tüm replace çağrıları
// fonksiyonla yapılır: metindeki "$&" gibi kalıplar özel anlam kazanmasın.
export function renderPage(template, { title, description, url, image, type = 'website', structuredData, priceMeta, noindex = false }) {
  const rep = (str) => () => str
  const a = escapeHtml
  let html = template
  html = html.replace(/<title>.*?<\/title>/s, rep(`<title>${a(title)}</title>`))
  html = html.replace(/<meta name="description" content="[^"]*"\s*\/?>/, rep(`<meta name="description" content="${a(description)}"/>`))
  html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, rep(`<link rel="canonical" href="${a(url)}"/>`))
  html = html.replace(/<meta property="og:type" content="[^"]*"\s*\/?>/, rep(`<meta property="og:type" content="${a(type)}"/>`))
  html = html.replace(/<meta property="og:url" content="[^"]*"\s*\/?>/, rep(`<meta property="og:url" content="${a(url)}"/>`))
  html = html.replace(/<meta property="og:title" content="[^"]*"\s*\/?>/, rep(`<meta property="og:title" content="${a(title)}"/>`))
  html = html.replace(/<meta property="og:description" content="[^"]*"\s*\/?>/, rep(`<meta property="og:description" content="${a(description)}"/>`))
  html = html.replace(/<meta property="og:image" content="[^"]*"\s*\/?>/, rep(`<meta property="og:image" content="${a(image)}"/>`))
  if (type === 'product') {
    // Ürün fotoğrafları og-image.jpg (1200×630) oranında olmayabilir; sabit ölçü önizlemeyi bozar.
    html = html.replace(/\s*<meta property="og:image:width" content="[^"]*"\s*\/?>/, '')
    html = html.replace(/\s*<meta property="og:image:height" content="[^"]*"\s*\/?>/, '')
    if (priceMeta) {
      html = html.replace(
        /<meta property="og:site_name" content="[^"]*"\s*\/?>/,
        (m) => `${m}\n  <meta property="product:price:amount" content="${a(priceMeta.amount)}"/>\n  <meta property="product:price:currency" content="TRY"/>`,
      )
    }
  }
  html = html.replace(/<meta name="twitter:title" content="[^"]*"\s*\/?>/, rep(`<meta name="twitter:title" content="${a(title)}"/>`))
  html = html.replace(/<meta name="twitter:description" content="[^"]*"\s*\/?>/, rep(`<meta name="twitter:description" content="${a(description)}"/>`))
  html = html.replace(/<meta name="twitter:image" content="[^"]*"\s*\/?>/, rep(`<meta name="twitter:image" content="${a(image)}"/>`))
  if (noindex) html = html.replace('</head>', rep('  <meta name="robots" content="noindex"/>\n</head>'))
  if (structuredData) {
    html = html.replace('</head>', rep(`  <script type="application/ld+json" id="ravun-structured-data">${jsonForScript(structuredData)}</script>\n</head>`))
  }
  return html
}
