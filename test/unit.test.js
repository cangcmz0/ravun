// Birim testleri: veritabanı gerektirmez.  Çalıştırma: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanText, safeImageSrc, safeUrl, sanitizeProduct, sanitizeReviewInput } from '../server/sanitize.js'
import { applyCoupon, couponCode, sanitizeCoupons } from '../server/coupons.js'
import { pinProblem } from '../server/auth.js'
import { renderPage, productPageOptions, escapeHtml } from '../server/seo-page.js'
import { orderStatusEmail, EMAIL_STATUSES } from '../server/mailer.js'
import { looksLikeBot, imageMatchesType } from '../server/routes.js'

test('cleanText: kontrol karakterlerini ve fazla boşluğu temizler, uzunluğu sınırlar', () => {
  assert.equal(cleanText('  merhaba\u0000\n\tdünya  '), 'merhaba dünya')
  assert.equal(cleanText('x'.repeat(500), 10), 'xxxxxxxxxx')
  assert.equal(cleanText(null), '')
})

test('safeImageSrc / safeUrl: tehlikeli adresleri reddeder', () => {
  assert.equal(safeImageSrc('javascript:alert(1)'), '')
  assert.equal(safeUrl('javascript:alert(1)'), '')
  assert.ok(safeImageSrc('/api/images/0123456789abcdef01234567.webp'))
})

test('sanitizeProduct: geçersiz ürünü reddeder, fiyatı sınırlar, başlığı temizler', () => {
  assert.equal(sanitizeProduct(null), null)
  assert.equal(sanitizeProduct({ id: 0 }), null)
  const p = sanitizeProduct({ id: 7, title: '  Raf\n<b>', price: -50, gallery: ['javascript:x', '/assets/a.webp'] })
  assert.equal(p.id, 7)
  assert.equal(p.price, 0)
  assert.ok(!p.title.includes('\n'))
  assert.ok(!p.gallery.some((g) => g.startsWith('javascript')))
})

test('sanitizeReviewInput: HTML işaretlerini atar, puanı 1–5 aralığında tutar', () => {
  const r = sanitizeReviewInput({ name: '<script>Ali</script>', text: 'güzel <img>', rating: 99 })
  assert.ok(!/[<>]/.test(r.name + r.text))
  assert.equal(r.rating, 5)
})

test('kupon kodu Türkçe harf ve büyük/küçük harf farkı gözetmez', () => {
  assert.equal(couponCode('hoşgeldin10'), 'HOSGELDIN10')
  assert.equal(couponCode('İndirim'), couponCode('INDIRIM'))
})

test('applyCoupon: yüzde, sabit tutar, en az sepet, süre ve kullanım sınırı', () => {
  const list = sanitizeCoupons([
    { code: 'YUZDE10', type: 'percent', value: 10 },
    { code: 'TL200', type: 'amount', value: 200, minTotal: 1000 },
    { code: 'ESKI', type: 'percent', value: 10, expiresAt: '2020-01-01' },
    { code: 'KAPALI', type: 'percent', value: 10, active: false },
    { code: 'BITTI', type: 'percent', value: 10, maxUses: 1 },
  ], [{ code: 'BITTI', used: 1 }])
  assert.equal(applyCoupon(list, 'yuzde10', 1000).discount, 100)
  assert.equal(applyCoupon(list, 'TL200', 1500).discount, 200)
  assert.equal(applyCoupon(list, 'TL200', 500).ok, false)
  assert.equal(applyCoupon(list, 'ESKI', 1000).ok, false)
  assert.equal(applyCoupon(list, 'KAPALI', 1000).ok, false)
  assert.equal(applyCoupon(list, 'BITTI', 1000).ok, false)
  assert.equal(applyCoupon(list, 'YOK', 1000).ok, false)
})

test('applyCoupon: indirim sepet tutarını aşamaz', () => {
  const list = sanitizeCoupons([{ code: 'BUYUK', type: 'amount', value: 5000 }])
  const r = applyCoupon(list, 'BUYUK', 800)
  assert.ok(r.discount <= 800)
})

test('pinProblem: kolay PIN\'leri reddeder', () => {
  assert.ok(pinProblem('12345'))
  assert.ok(pinProblem('000000'))
  assert.ok(pinProblem('123456'))
  assert.ok(pinProblem('654321'))
  assert.ok(pinProblem('12ab56'))
  assert.equal(pinProblem('482917'), '')
})

test('looksLikeBot: tuzak alan dolu ya da çok hızlı gönderim bot sayılır', () => {
  assert.equal(looksLikeBot({ website: 'http://spam' }), true)
  assert.equal(looksLikeBot({ _t: 500 }), true)
  assert.equal(looksLikeBot({ _t: 8000, website: '' }), false)
  assert.equal(looksLikeBot({}), false) // eski sayfalar (alan göndermeyen) engellenmez
})

test('imageMatchesType: dosya imzasını kontrol eder', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
  const webp = Buffer.from('RIFF0000WEBPVP8 ', 'latin1')
  const html = Buffer.from('<html><script>alert(1)</script>')
  assert.equal(imageMatchesType(png, 'image/png'), true)
  assert.equal(imageMatchesType(jpg, 'image/jpeg'), true)
  assert.equal(imageMatchesType(webp, 'image/webp'), true)
  assert.equal(imageMatchesType(html, 'image/png'), false)
  assert.equal(imageMatchesType(png, 'image/jpeg'), false)
})

const TEMPLATE = `<!doctype html><html><head>
  <title>Ravun</title>
  <meta name="description" content="genel"/>
  <link rel="canonical" href="https://x/"/>
  <meta property="og:type" content="website"/>
  <meta property="og:url" content="https://x/"/>
  <meta property="og:title" content="genel"/>
  <meta property="og:description" content="genel"/>
  <meta property="og:image" content="https://x/og.jpg"/>
  <meta property="og:image:width" content="1200"/>
  <meta property="og:image:height" content="630"/>
  <meta property="og:site_name" content="Ravun Atölye"/>
  <meta name="twitter:title" content="genel"/>
  <meta name="twitter:description" content="genel"/>
  <meta name="twitter:image" content="https://x/og.jpg"/>
</head><body><div id="root"></div></body></html>`

test('ürün sayfası önizlemesi: başlık, fiyat ve görsel ürüne göre yazılır', () => {
  const html = renderPage(TEMPLATE, productPageOptions({ id: 5, title: 'Yeşim Raf', desc: 'Ceviz raf', price: 4500, image: '/api/images/a.webp' }, 'https://ravun.test'))
  assert.match(html, /<title>Yeşim Raf \| Ravun<\/title>/)
  assert.match(html, /og:image" content="https:\/\/ravun\.test\/api\/images\/a\.webp"/)
  assert.match(html, /product:price:amount" content="4500"/)
  assert.doesNotMatch(html, /og:image:width/)
  assert.match(html, /application\/ld\+json/)
})

test('ürün sayfası önizlemesi: zararlı metin kaçışlanır ($ kalıpları ve </script> dahil)', () => {
  const evil = { id: 1, title: '"><script>alert(1)</script> $& $1', desc: '</script><script>x()</script>', price: 1 }
  const html = renderPage(TEMPLATE, productPageOptions(evil, 'https://ravun.test'))
  assert.ok(!html.includes('<script>alert(1)</script>'))
  assert.ok(!html.includes('</script><script>x()'))
  assert.ok(html.includes(escapeHtml('$& $1')))
})

test('durum e-postası: her durum için konu, metin ve takip bağlantısı', () => {
  const order = { orderNo: 'RVN-1', customerName: 'Ece Tan', items: [{ qty: 1, title: 'Raf', baseId: 3 }], total: 850, cargoCode: 'YK1' }
  for (const st of EMAIL_STATUSES) {
    const m = orderStatusEmail(order, st, { origin: 'https://ravun.test', cargoCompany: 'Yurtiçi', cargoTrackUrl: 'https://kargo.test/?k={kod}' })
    assert.ok(m.subject.includes('RVN-1'), st)
    assert.ok(m.text.startsWith('Merhaba Ece'), st)
    assert.ok(m.html.includes('RAVUN'), st)
  }
  assert.ok(orderStatusEmail(order, 'cargo', { origin: 'https://r', cargoTrackUrl: 'https://kargo.test/?k={kod}' }).text.includes('https://kargo.test/?k=YK1'))
  assert.equal(orderStatusEmail(order, 'pending', { origin: 'https://r' }), null)
})

test('durum e-postası: müşteri adındaki HTML kaçışlanır', () => {
  const m = orderStatusEmail({ orderNo: 'RVN-2', customerName: '<b>x</b>', items: [], total: 1 }, 'approved', { origin: 'https://r' })
  assert.ok(!m.html.includes('<b>x</b>'))
})
