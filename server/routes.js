// ── API YÖNLENDİRİCİ ──
// Çerçeveden bağımsız: { method, path, query, body, headers, ip, secure }
// alır, { status, headers, body } döner. Vercel fonksiyonu, Vite geliştirme
// sunucusu ve VPS'teki bağımsız Node sunucusu aynı fonksiyonu kullanır.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { productPageOptions, renderPage } from './seo-page.js'
import { EMAIL_STATUSES, mailConfigured, orderStatusEmail, sendMail } from './mailer.js'
import crypto from 'crypto'
import { db, tx } from './db.js'
import {
  adminConfigured, verifyPin, isAuthed, createSessionCookie, clearSessionCookie,
  rateLimit, clearRateLimit, LOGIN_MAX_FAILS, LOGIN_LOCK_MS,
  pinInfo, pinProblem, setPanelPin, clearPanelPin,
} from './auth.js'
import {
  cleanText, cleanMultiline, safeNumber, sanitizeProduct, sanitizeSettings, sanitizeReviewInput,
  sanitizeContactInput, categoryKey, ORDER_STATUS_KEYS,
} from './sanitize.js'
import {
  googleConfigured, startLogin, finishLogin, clearStateCookie, customerCookie, clearCustomerCookie,
  customerId, loadCustomer, publicCustomer,
} from './customer.js'
import {
  loadNotify, saveNotify, sanitizeNotify, publicNotify, sendTelegram, detectChats,
  notifyEvent, orderMessage, reviewMessage, contactMessage, siteOrigin,
} from './notify.js'
import { couponCode, sanitizeCoupons, loadCoupons, saveCoupons, applyCoupon, couponLabel } from './coupons.js'

const json = (status, body, headers = {}) => ({ status, headers, body })
const fail = (status, error, extra = {}) => json(status, { error, ...extra })
const NO_STORE = { 'Cache-Control': 'no-store' }

const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
function monthLabel(d) {
  const date = new Date(d)
  return `${MONTHS_TR[date.getMonth()]} ${date.getFullYear()}`
}

function reviewRow(r) {
  return {
    id: Number(r.id),
    productId: r.product_id,
    name: r.name,
    avatar: (r.name || 'R').charAt(0).toLocaleUpperCase('tr-TR'),
    rating: r.rating,
    date: r.date_label || monthLabel(r.created_at),
    text: r.text,
    helpful: r.helpful,
    approved: r.approved,
    createdAt: r.created_at,
    reply: r.reply || '',
    replyAt: r.reply_at || null,
    photos: reviewPhotos(r.photos),
  }
}

// Yorum fotoğrafları yalnızca sitenin kendi görsel adresleri olabilir.
const IMAGE_PATH = /^\/api\/images\/[a-f0-9]{24}\.(webp|jpg|png|gif)$/
function reviewPhotos(v) {
  return (Array.isArray(v) ? v : []).filter((u) => typeof u === 'string' && IMAGE_PATH.test(u)).slice(0, 3)
}

function groupReviews(rows) {
  const out = {}
  for (const r of rows) (out[r.product_id] ||= []).push(reviewRow(r))
  return out
}

function orderRow(r) {
  return {
    ...r.data,
    id: Number(r.id),
    orderNo: r.order_no,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

// Yasal metinlerin sürümü: metinler değişince güncellenir, siparişe onaylanan sürüm yazılır.
const LEGAL_VERSION = '2026-10'

// ── SİTE HARİTASI (veritabanından; panelden eklenen ürünler de girer) ──
async function sitemap(req) {
  const p = await db()
  const { rows } = await p.query('SELECT id, data, updated_at FROM products ORDER BY id')
  const origin = siteOrigin(req)
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const day = (d) => new Date(d).toISOString().slice(0, 10)
  const today = day(Date.now())
  const urls = [
    ['/', '1.0', today], ['/koleksiyon', '0.9', today], ['/hikaye', '0.6', today], ['/iletisim', '0.6', today],
    ...rows.filter((r) => r.data?.visible !== false).map((r) => [`/urun/${r.id}`, '0.8', day(r.updated_at)]),
  ]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    urls.map(([u, pr, lm]) => `  <url><loc>${esc(origin + u)}</loc><lastmod>${lm}</lastmod><priority>${pr}</priority></url>`).join('\n')
  }\n</urlset>\n`
  return { status: 200, headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }, body: Buffer.from(xml) }
}

// ── BOT ÖNLEMİ ──
// Site formları görünmez bir tuzak alan (website) ve sayfanın açık kalma süresini (_t, ms)
// gönderir. Tuzak doluysa ya da form 2 saniyeden kısa sürede gönderildiyse istek bir
// bottan gelmiştir: kayıt yapılmaz. (_t göndermeyen eski önbellekli sayfalar etkilenmez.)
export function looksLikeBot(body) {
  if (typeof body?.website === 'string' && body.website.trim()) return true
  const t = Number(body?._t)
  return Number.isFinite(t) && t >= 0 && t < 2000
}

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i

// Üye olmadan sipariş veren müşterinin isteğe bağlı e-postası (durum bildirimleri için)
function guestEmail(value) {
  const e = String(value || '').trim().toLowerCase().slice(0, 120)
  return EMAIL_RE.test(e) ? e : ''
}

function makeOrderNo() {
  const d = new Date()
  const ymd = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  return `RVN-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
}

function productOrderable(p) {
  if (!p || p.visible === false) return false
  const st = String(p.status || '').toLowerCase()
  return !['sold', 'similar', 'draft'].includes(st)
}

async function loadSettings(client) {
  const { rows } = await client.query("SELECT data FROM settings WHERE key = 'site'")
  return rows[0]?.data || {}
}

// Google Search Console "HTML dosyası" doğrulaması: panelde yazılan dosya adı
// sitenin kökünde (/googleXXXX.html) beklenen içerikle sunulur.
async function googleVerify(name) {
  const p = await db()
  const file = (await loadSettings(p)).googleVerifyFile
  if (!file || file !== name) return fail(404, 'Bulunamadı')
  return { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' }, body: Buffer.from(`google-site-verification: ${file}`) }
}

// ── MÜŞTERİYE DURUM E-POSTASI ──
// Siparişte e-posta varsa ve panelde kapatılmadıysa gönderilir; sonuç
// siparişin emailLog alanına yazılır (panelde sipariş geçmişinde görünür).
// Hata asla yukarı taşınmaz: durum değişikliği her durumda kaydedilmiş olur.
async function emailCustomerOnStatus(p, row, req) {
  try {
    const order = orderRow(row)
    const to = guestEmail(order.customerEmail)
    if (!to || !EMAIL_STATUSES.includes(order.status) || !mailConfigured()) return null
    const cfg = await loadNotify(p)
    if (cfg.emailCustomers === false) return null
    const site = await loadSettings(p)
    const mail = orderStatusEmail(order, order.status, { origin: siteOrigin(req), cargoCompany: cfg.cargoCompany, cargoTrackUrl: cfg.cargoTrackUrl })
    let entry
    try {
      await sendMail({ to, ...mail, replyTo: guestEmail(site.sellerEmail) || undefined })
      entry = { status: order.status, at: new Date().toISOString(), ok: true }
    } catch (err) {
      console.warn('[mail] durum e-postası gönderilemedi:', err.message)
      entry = { status: order.status, at: new Date().toISOString(), ok: false, error: cleanText(err.message, 200) }
    }
    const { rows } = await p.query(
      `UPDATE orders SET data = jsonb_set(data, '{emailLog}', COALESCE(data->'emailLog', '[]'::jsonb) || $2::jsonb) WHERE id = $1 RETURNING *`,
      [row.id, JSON.stringify([entry])],
    )
    return rows[0] || null
  } catch (err) {
    console.warn('[mail] durum e-postası atlandı:', err.message)
    return null
  }
}

// ── ÜRÜN SAYFASI (paylaşım önizlemesi) ──
// /urun/:id, sitenin index.html'i alınıp <head> kısmı veritabanındaki güncel
// ürün bilgisiyle doldurularak sunulur. Gerçek ziyaretçi için sayfa aynıdır
// (aynı JS/CSS yüklenir); WhatsApp/Instagram/Google ise ürünün kendi başlık,
// açıklama ve fotoğrafını görür.
let templateCache = { html: '', at: 0 }
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url))

async function loadTemplate(req) {
  if (templateCache.html && Date.now() - templateCache.at < 5 * 60 * 1000) return templateCache.html
  let html = ''
  for (const f of [path.resolve(SERVER_DIR, '../dist/index.html'), path.resolve(process.cwd(), 'dist/index.html')]) {
    try { html = fs.readFileSync(f, 'utf8'); if (html) break } catch { /* sonraki aday */ }
  }
  if (!html) {
    // Vercel'de dosya fonksiyona dahil edilmediyse sitenin kendi statik index.html'i okunur.
    try {
      const res = await fetch(`${siteOrigin(req)}/index.html`, { headers: { 'User-Agent': 'ravun-page-renderer' } })
      if (res.ok) html = await res.text()
    } catch { /* aşağıda hata */ }
  }
  if (!html || !html.includes('</head>')) throw Object.assign(new Error('Sayfa şablonu bulunamadı.'), { status: 500 })
  templateCache = { html, at: Date.now() }
  return html
}

async function productPage(req, rawId) {
  const template = await loadTemplate(req)
  const id = Math.round(Number(rawId))
  let product = null
  if (Number.isFinite(id) && id > 0) {
    try {
      const p = await db()
      const { rows } = await p.query('SELECT data FROM products WHERE id = $1', [id])
      product = rows[0]?.data || null
    } catch (err) {
      // Veritabanına ulaşılamazsa site yine açılsın (genel önizlemeyle).
      console.error('[page] ürün okunamadı', err?.message)
      return { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, body: Buffer.from(template) }
    }
  }
  const html = product && product.visible !== false
    ? renderPage(template, productPageOptions({ ...product, id }, siteOrigin(req)))
    : renderPage(template, {
      title: 'Parça bulunamadı | Ravun',
      description: 'Bu parça artık koleksiyonda değil. Benzerini sipariş etmek için Ravun Atölye ile iletişime geçin.',
      url: `${siteOrigin(req)}/urun/${Number.isFinite(id) ? id : ''}`,
      image: `${siteOrigin(req)}/og-image.jpg`,
      noindex: true,
    })
  return {
    status: product && product.visible !== false ? 200 : 404,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // Kısa süre önbellekte kalır; panelde yapılan değişiklik en geç ~1 dk'da önizlemeye yansır.
      'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
    },
    body: Buffer.from(html),
  }
}

// ── HALKA AÇIK UÇLAR ──
async function getCatalog() {
  const p = await db()
  const [products, reviews, settings] = await Promise.all([
    p.query('SELECT data FROM products ORDER BY id'),
    p.query('SELECT * FROM reviews WHERE approved ORDER BY created_at DESC, id DESC'),
    loadSettings(p),
  ])
  return json(200, {
    products: products.rows.map((r) => r.data).filter((x) => x.visible !== false),
    reviews: groupReviews(reviews.rows),
    settings,
  }, {
    // Tarayıcı her açılışta güncel veriyi ister; yalnızca Vercel CDN'i kısa
    // süre önbelleğe alır (panel değişiklikleri en geç ~30 sn içinde yayına çıkar).
    'Cache-Control': 'no-cache',
    'Vercel-CDN-Cache-Control': 'max-age=30, stale-while-revalidate=300',
  })
}

async function createOrder(req) {
  const rl = await rateLimit(`order:${req.ip}`, 10, 10 * 60 * 1000)
  if (!rl.ok) return fail(429, 'Çok fazla sipariş denemesi. Lütfen biraz sonra tekrar deneyin.', { retryAfter: rl.retryAfter })
  const body = req.body || {}
  const items = Array.isArray(body.items) ? body.items.slice(0, 50) : []
  if (!items.length) return fail(400, 'Sepet boş.')
  if (looksLikeBot(body)) return fail(400, 'Sipariş alınamadı. Sayfayı yenileyip tekrar deneyin.')
  // Müşteriye dönülebilmesi için ad ve telefon sunucuda da zorunlu.
  if (cleanText(body.customerName, 90).length < 2) return fail(400, 'Lütfen adınızı yazın.', { field: 'name' })
  if (String(body.customerPhone || '').replace(/\D/g, '').length < 10) return fail(400, 'Geçerli bir telefon numarası yazın.', { field: 'phone' })
  // Ön bilgilendirme formu ve mesafeli satış sözleşmesi siparişten önce onaylanmalı.
  if (body.acceptedTerms !== true) return fail(400, 'Siparişi tamamlamak için ön bilgilendirme formunu ve mesafeli satış sözleşmesini onaylayın.')
  const result = await tx(async (client) => {
    const ids = [...new Set(items.map((i) => Math.round(Number(i?.baseId ?? i?.id))).filter(Number.isFinite))]
    const { rows } = await client.query('SELECT id, data FROM products WHERE id = ANY($1::int[])', [ids])
    const byId = new Map(rows.map((r) => [r.id, r.data]))
    const settings = await loadSettings(client)
    const giftPrice = safeNumber(settings.giftPrice, 180, 0, 100000)
    const lines = []
    for (const it of items) {
      const prod = byId.get(Math.round(Number(it?.baseId ?? it?.id)))
      if (!productOrderable(prod)) continue
      const giftWrap = Boolean(it.giftWrap) && prod.giftEligible !== false
      const unit = safeNumber(prod.price, 0) + (giftWrap ? giftPrice : 0)
      lines.push({
        id: cleanText(it.id ?? prod.id, 80),
        baseId: prod.id,
        title: prod.title,
        price: unit,
        giftPrice: giftWrap ? giftPrice : 0,
        qty: Math.round(safeNumber(it.qty, 1, 1, 99)),
        image: prod.image,
        certificateNo: prod.certificateNo,
        status: prod.status,
        selectedSize: cleanText(it.selectedSize, 60),
        selectedColor: cleanText(it.selectedColor, 60),
        giftWrap,
        giftStyle: giftWrap ? cleanText(it.giftStyle, 80) : '',
        giftNote: giftWrap ? cleanText(it.giftNote, 300) : '',
        giftRecipient: giftWrap ? cleanText(it.giftRecipient, 80) : '',
        giftDelivery: giftWrap ? cleanText(it.giftDelivery, 80) : '',
      })
    }
    if (!lines.length) return fail(409, 'Sepetteki ürünler artık satışta değil.')
    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0)
    // Kupon: aynı işlemde doğrulanır ve kullanım sayısı artırılır.
    let discount = 0
    let coupon = ''
    if (couponCode(body.couponCode)) {
      const list = await loadCoupons(client, { lock: true })
      const applied = applyCoupon(list, body.couponCode, subtotal)
      if (!applied.ok) return fail(409, applied.error, { field: 'coupon' })
      discount = applied.discount
      coupon = applied.coupon.code
      await saveCoupons(client, list.map((c) => (c.code === coupon ? { ...c, used: (c.used || 0) + 1 } : c)))
    }
    const total = subtotal - discount
    // Giriş yapmış müşterinin siparişi hesabına bağlanır ("Hesabım → Siparişlerim").
    const cust = await loadCustomer(client, await customerId(req))
    if (cust && !cust.phone && cleanText(body.customerPhone, 30)) {
      await client.query('UPDATE customers SET phone = $2 WHERE id = $1', [cust.id, cleanText(body.customerPhone, 30)])
    }
    const data = {
      items: lines,
      total,
      ...(coupon ? { subtotal, discount, coupon } : {}),
      customerName: cleanText(body.customerName, 90),
      customerPhone: cleanText(body.customerPhone, 30),
      note: cleanText(body.note, 500),
      cargoCode: '',
      source: 'site',
      history: [{ status: 'pending', at: new Date().toISOString() }],
      legal: { acceptedAt: new Date().toISOString(), version: LEGAL_VERSION },
      ...(cust ? { customerId: String(cust.id), customerEmail: cust.email } : guestEmail(body.customerEmail) ? { customerEmail: guestEmail(body.customerEmail) } : {}),
    }
    let orderNo = makeOrderNo()
    for (let attempt = 0; attempt < 3; attempt++) {
      const ins = await client.query(
        'INSERT INTO orders (order_no, status, data) VALUES ($1, $2, $3) ON CONFLICT (order_no) DO NOTHING RETURNING *',
        [orderNo, 'pending', data],
      )
      if (ins.rowCount) return json(201, { order: orderRow(ins.rows[0]) })
      orderNo = makeOrderNo()
    }
    return fail(500, 'Sipariş numarası üretilemedi.')
  })
  // Bildirim, sipariş kesin olarak kaydedildikten sonra gönderilir.
  if (result.status === 201) await notifyEvent(await db(), 'orders', orderMessage(result.body.order, siteOrigin(req)))
  return result
}

// ── SİPARİŞ TAKİBİ (müşteri) ──
// Sipariş numarası + siparişte verilen telefonun son 4 hanesi ile sorgulanır.
// Müşterinin adı/telefonu/notu gibi kişisel bilgiler yanıtta yer almaz.
const compactNo = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

async function trackOrder(req) {
  const rl = await rateLimit(`track:${req.ip}`, 20, 10 * 60 * 1000)
  if (!rl.ok) return fail(429, 'Çok fazla sorgu yapıldı. Lütfen biraz sonra tekrar deneyin.', { retryAfter: rl.retryAfter })
  const no = compactNo(req.body?.orderNo).slice(0, 40)
  const phone = String(req.body?.phone || '').replace(/\D/g, '')
  if (no.length < 6 || phone.length < 4) return fail(400, 'Sipariş numarasını ve telefonunuzun son 4 hanesini yazın.')
  const p = await db()
  const { rows } = await p.query(
    "SELECT * FROM orders WHERE regexp_replace(upper(order_no), '[^A-Z0-9]', '', 'g') = $1 LIMIT 1",
    [no],
  )
  const row = rows[0]
  const stored = String(row?.data?.customerPhone || '').replace(/\D/g, '')
  if (!row || stored.length < 4 || stored.slice(-4) !== phone.slice(-4)) {
    return fail(404, 'Bu bilgilerle eşleşen sipariş bulunamadı. Sipariş numarasını ve telefonu kontrol edin.')
  }
  return json(200, { order: publicOrder(orderRow(row), await loadNotify(p)) }, NO_STORE)
}

// Müşteriye gösterilen sipariş bilgisi (ad/telefon/not gibi kişisel alanlar hariç).
function publicOrder(o, cfg) {
  const code = o.cargoCode || ''
  const tpl = cfg.cargoTrackUrl || ''
  return {
      orderNo: o.orderNo,
      status: o.status,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      history: Array.isArray(o.history) ? o.history.slice(-30) : [],
      firstName: String(o.customerName || '').trim().split(/\s+/)[0] || '',
      total: o.total,
      discount: Number(o.discount) || 0,
      coupon: o.coupon || '',
      cargoCode: code,
      cargoCompany: code ? cfg.cargoCompany || '' : '',
      cargoTrackUrl: code && tpl ? tpl.replace(/\{kod\}/g, encodeURIComponent(code)) : '',
      items: (o.items || []).map((it) => ({
        baseId: it.baseId,
        title: it.title,
        qty: it.qty,
        price: it.price,
        image: it.image,
        selectedSize: it.selectedSize,
        selectedColor: it.selectedColor,
        giftWrap: Boolean(it.giftWrap),
      })),
  }
}

// ── MÜŞTERİ HESABI ──
const redirect = (location, cookies = []) => ({ status: 302, headers: { Location: location, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) }, body: '' })

async function customerRoute(req, seg) {
  const m = req.method
  // /api/auth/google/start  ·  /api/auth/google/callback
  if (seg[0] === 'auth' && seg[1] === 'google' && m === 'GET') {
    if (!googleConfigured()) return redirect('/hesabim?giris=kapali')
    const origin = siteOrigin(req)
    if (seg[2] === 'start') {
      const { location, cookie } = startLogin(req, origin)
      return redirect(location, [cookie])
    }
    if (seg[2] === 'callback') {
      const r = await finishLogin(req, origin)
      if (!r.ok) return redirect(`${r.back || '/hesabim'}${(r.back || '').includes('?') ? '&' : '?'}giris=${r.reason}`, [clearStateCookie(req.secure)])
      return redirect(r.back, [await customerCookie(r.id, req.secure), clearStateCookie(req.secure)])
    }
  }
  if (seg[0] !== 'me') return null
  const p = await db()
  const id = await customerId(req)
  const cust = await loadCustomer(p, id)

  if (m === 'GET' && !seg[1]) {
    return json(200, { available: googleConfigured(), customer: publicCustomer(cust), favorites: cust ? cust.favorites : [] }, NO_STORE)
  }
  if (seg[1] === 'logout' && m === 'POST') return json(200, { ok: true }, { 'Set-Cookie': clearCustomerCookie(req.secure), ...NO_STORE })
  if (!cust) return json(401, { error: 'Giriş yapmanız gerekiyor.' }, { ...NO_STORE, ...(id ? { 'Set-Cookie': clearCustomerCookie(req.secure) } : {}) })

  if (seg[1] === 'favorites' && m === 'PUT') {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => Math.round(Number(x))).filter((n) => Number.isFinite(n) && n > 0))].slice(0, 200)
    await p.query('UPDATE customers SET favorites = $2 WHERE id = $1', [cust.id, JSON.stringify(ids)])
    return json(200, { favorites: ids }, NO_STORE)
  }
  if (seg[1] === 'orders' && m === 'GET') {
    const [{ rows }, cfg] = await Promise.all([
      p.query("SELECT * FROM orders WHERE data->>'customerId' = $1 ORDER BY created_at DESC LIMIT 100", [String(cust.id)]),
      loadNotify(p),
    ])
    return json(200, { orders: rows.map((r) => publicOrder(orderRow(r), cfg)) }, NO_STORE)
  }
  // Bu cihazdan verilmiş (sipariş no + telefonun son 4 hanesi bilinen) siparişleri hesaba bağlar.
  if (seg[1] === 'claim' && m === 'POST') {
    const rl = await rateLimit(`claim:${req.ip}`, 20, 10 * 60 * 1000)
    if (!rl.ok) return fail(429, 'Çok fazla deneme.', { retryAfter: rl.retryAfter })
    let claimed = 0
    for (const it of (Array.isArray(req.body?.orders) ? req.body.orders : []).slice(0, 10)) {
      const no = compactNo(it?.orderNo).slice(0, 40)
      const last4 = String(it?.last4 || '').replace(/\D/g, '').slice(-4)
      if (no.length < 6 || last4.length < 4) continue
      const r = await p.query(
        `UPDATE orders SET data = data || $3::jsonb
         WHERE regexp_replace(upper(order_no), '[^A-Z0-9]', '', 'g') = $1
           AND right(regexp_replace(coalesce(data->>'customerPhone', ''), '\\D', '', 'g'), 4) = $2
           AND coalesce(data->>'customerId', '') = ''`,
        [no, last4, { customerId: String(cust.id), customerEmail: cust.email }],
      )
      claimed += r.rowCount
    }
    return json(200, { claimed }, NO_STORE)
  }
  // Hesabı sil: müşteri kaydı silinir, siparişler kalır ama hesapla bağı kopar.
  if (seg[1] === 'delete' && m === 'POST') {
    if (req.body?.confirm !== true) return fail(400, 'Onay gerekli.')
    await tx(async (c) => {
      await c.query("UPDATE orders SET data = data - 'customerId' - 'customerEmail' WHERE data->>'customerId' = $1", [String(cust.id)])
      await c.query('DELETE FROM customers WHERE id = $1', [cust.id])
    })
    return json(200, { ok: true }, { 'Set-Cookie': clearCustomerCookie(req.secure), ...NO_STORE })
  }
  return fail(404, 'Bulunamadı')
}

async function createReview(req) {
  const productId = Math.round(Number(req.body?.productId))
  const { name, text, rating } = sanitizeReviewInput(req.body)
  if (!Number.isFinite(productId) || !name || !text) return fail(400, 'Ad ve yorum zorunludur.')
  if (looksLikeBot(req.body)) return json(201, { ok: true, pending: true }) // bot: kaydetmeden "tamam" de
  const rl = await rateLimit(`review:${req.ip}`, 5, 60 * 60 * 1000)
  if (!rl.ok) return fail(429, 'Çok fazla yorum gönderildi. Lütfen daha sonra tekrar deneyin.', { retryAfter: rl.retryAfter })
  const rawPhotos = Array.isArray(req.body?.photos) ? req.body.photos : []
  if (rawPhotos.length > 3) return fail(400, 'En fazla 3 fotoğraf eklenebilir.')
  const p = await db()
  const exists = await p.query("SELECT data->>'title' AS title FROM products WHERE id = $1", [productId])
  if (!exists.rowCount) return fail(404, 'Ürün bulunamadı.')
  // Fotoğraflar yorumla birlikte onaya düşer; onaylanana kadar sitede görünmez.
  const photos = await tx(async (c) => {
    const urls = []
    for (const d of rawPhotos) urls.push(await saveImage(c, d, REVIEW_IMAGE_BYTES))
    await c.query('INSERT INTO reviews (product_id, name, rating, text, approved, photos) VALUES ($1,$2,$3,$4,false,$5)', [productId, name, rating, text, JSON.stringify(urls)])
    return urls
  })
  await notifyEvent(p, 'reviews', reviewMessage({ productId, name, rating, text, photos: photos.length }, exists.rows[0].title, siteOrigin(req)))
  return json(201, { ok: true, pending: true })
}

async function checkCoupon(req) {
  const rl = await rateLimit(`coupon:${req.ip}`, 20, 10 * 60 * 1000)
  if (!rl.ok) return fail(429, 'Çok fazla deneme. Lütfen biraz sonra tekrar deneyin.', { retryAfter: rl.retryAfter })
  const subtotal = safeNumber(req.body?.subtotal, 0, 0, 100_000_000)
  const p = await db()
  const applied = applyCoupon(await loadCoupons(p), req.body?.code, subtotal)
  if (!applied.ok) return fail(400, applied.error)
  return json(200, { code: applied.coupon.code, discount: applied.discount, label: couponLabel(applied.coupon) }, NO_STORE)
}

async function markHelpful(req, id) {
  const reviewId = Math.round(Number(id))
  if (!Number.isFinite(reviewId)) return fail(400, 'Geçersiz yorum.')
  const rl = await rateLimit(`helpful:${req.ip}:${reviewId}`, 1, 30 * 24 * 60 * 60 * 1000)
  const p = await db()
  if (rl.ok) await p.query('UPDATE reviews SET helpful = helpful + 1 WHERE id = $1 AND approved', [reviewId])
  const { rows } = await p.query('SELECT helpful FROM reviews WHERE id = $1', [reviewId])
  return json(200, { helpful: rows[0]?.helpful ?? 0 })
}

async function createMessage(req) {
  const msg = sanitizeContactInput(req.body)
  if (!msg.isim || !msg.eposta) return fail(400, 'İsim ve e-posta zorunludur.')
  if (!EMAIL_RE.test(msg.eposta)) return fail(400, 'E-posta adresini kontrol edin.')
  if (looksLikeBot(req.body)) return json(201, { ok: true }) // bot: kaydetmeden "tamam" de
  const rl = await rateLimit(`message:${req.ip}`, 5, 60 * 60 * 1000)
  if (!rl.ok) return fail(429, 'Çok fazla mesaj gönderildi. Lütfen daha sonra tekrar deneyin.', { retryAfter: rl.retryAfter })
  const p = await db()
  await p.query('INSERT INTO messages (data) VALUES ($1)', [msg])
  await notifyEvent(p, 'messages', contactMessage(msg, siteOrigin(req)))
  return json(201, { ok: true })
}

async function getImage(id) {
  if (!/^[a-f0-9]{24}\.(webp|jpg|png|gif)$/.test(id)) return fail(404, 'Bulunamadı')
  const p = await db()
  const { rows } = await p.query('SELECT mime, data FROM images WHERE id = $1', [id])
  if (!rows[0]) return fail(404, 'Bulunamadı')
  return {
    status: 200,
    headers: {
      'Content-Type': rows[0].mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      // Başka sitelerin fotoğrafları kendi sayfalarına gömmesini engeller
      // (WhatsApp/Google gibi önizleme botları doğrudan indirdiği için etkilenmez).
      'Cross-Origin-Resource-Policy': 'same-site',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
    body: rows[0].data,
  }
}

// ── ADMIN UÇLARI ──
const IMAGE_TYPES = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' }
const MAX_IMAGE_BYTES = 3 * 1024 * 1024
const REVIEW_IMAGE_BYTES = 900 * 1024 // müşteri fotoğrafları tarayıcıda küçültülüp gelir

export function imageMatchesType(buf, mime) {
  if (!buf || buf.length < 12) return false
  const ascii = (a, b) => buf.subarray(a, b).toString('latin1')
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  if (mime === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (mime === 'image/gif') return ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a'
  if (mime === 'image/webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
  return false
}

async function saveImage(client, dataUrl, maxBytes = MAX_IMAGE_BYTES) {
  const m = /^data:(image\/(?:webp|jpeg|png|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''))
  if (!m) { const e = new Error('Desteklenmeyen görsel biçimi (WebP, JPEG, PNG, GIF).'); e.status = 400; throw e }
  const buf = Buffer.from(m[2], 'base64')
  // Dosyanın gerçekten beyan edilen türde bir görsel olduğu içeriğinden kontrol edilir.
  if (!imageMatchesType(buf, m[1])) { const e = new Error('Dosya geçerli bir görsel değil.'); e.status = 400; throw e }
  if (!buf.length || buf.length > maxBytes) { const e = new Error(`Görsel çok büyük (en fazla ${Math.round(maxBytes / 1024 / 1024 * 10) / 10} MB).`); e.status = 413; throw e }
  const id = `${crypto.randomBytes(12).toString('hex')}.${IMAGE_TYPES[m[1]]}`
  await client.query('INSERT INTO images (id, mime, data) VALUES ($1, $2, $3)', [id, m[1], buf])
  return `/api/images/${id}`
}

// Hatalı PIN: IP başına 5 deneme / 15 dk. Ayrıca farklı IP'lerden toplu denemeye
// karşı tüm girişler için genel bir sınır vardır (100 hatalı deneme / 15 dk).
const LOGIN_GLOBAL_MAX = 100

async function login(req) {
  if (!(await adminConfigured())) return fail(503, 'Sunucuda ADMIN_PIN tanımlı değil. Kurulum adımlarına bakın.')
  const key = `login:${req.ip}`
  const locked = (retryAfter) => fail(429, 'Çok fazla hatalı deneme. Bir süre bekleyin.', { retryAfter: retryAfter || LOGIN_LOCK_MS / 1000 })
  // Deneme önce sayılır (aynı anda gönderilen istekler sınırı aşamasın), başarılı girişte sıfırlanır.
  const attempt = await rateLimit(key, LOGIN_MAX_FAILS, LOGIN_LOCK_MS)
  if (!attempt.ok) return locked(attempt.retryAfter)
  const global = await rateLimit('login:all', LOGIN_GLOBAL_MAX, LOGIN_LOCK_MS, { consume: false })
  if (!global.ok) return locked(global.retryAfter)
  if (await verifyPin(req.body?.pin)) {
    await clearRateLimit(key)
    return json(200, { ok: true }, { 'Set-Cookie': await createSessionCookie(req.secure), ...NO_STORE })
  }
  await rateLimit('login:all', LOGIN_GLOBAL_MAX, LOGIN_LOCK_MS)
  if (attempt.remaining <= 0) return locked(attempt.retryAfter)
  return fail(401, 'Hatalı PIN.', { remaining: attempt.remaining })
}

async function adminRoute(req, seg) {
  const [resource, id] = seg
  const m = req.method
  const p = await db()

  if (resource === 'products') {
    if (m === 'GET') {
      const { rows } = await p.query('SELECT data FROM products ORDER BY id')
      return json(200, { products: rows.map((r) => r.data) }, NO_STORE)
    }
    if (m === 'PUT') {
      const list = Array.isArray(req.body?.products) ? req.body.products.slice(0, 500) : null
      if (!list) return fail(400, 'Ürün listesi bekleniyor.')
      const clean = list.map(sanitizeProduct).filter(Boolean)
      const ids = [...new Set(clean.map((x) => x.id))]
      if (ids.length !== clean.length) return fail(400, 'Aynı ID ile birden fazla ürün var.')
      await tx(async (c) => {
        await c.query('DELETE FROM products WHERE NOT (id = ANY($1::int[]))', [ids])
        for (const prod of clean) {
          await c.query(
            `INSERT INTO products (id, data, updated_at) VALUES ($1, $2, now())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [prod.id, prod],
          )
        }
      })
      return json(200, { products: clean }, NO_STORE)
    }
  }

  if (resource === 'settings') {
    if (m === 'GET') return json(200, { settings: await loadSettings(p) }, NO_STORE)
    if (m === 'PUT') {
      const clean = sanitizeSettings(req.body?.settings)
      // Kategori yeniden adlandırmaları: o kategorideki ürünler de aynı işlemde güncellenir.
      const renames = (Array.isArray(req.body?.renames) ? req.body.renames : []).slice(0, 30)
        .map((r) => ({ from: categoryKey(r?.from), to: cleanText(r?.to, 40) }))
        .filter((r) => r.from && r.to && r.from !== 'tum' && categoryKey(r.to) !== r.from)
      let renamed = 0
      await tx(async (c) => {
        await c.query(
          `INSERT INTO settings (key, data, updated_at) VALUES ('site', $1, now())
           ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          [clean],
        )
        if (!renames.length) return
        const { rows } = await c.query('SELECT id, data FROM products')
        for (const row of rows) {
          const hit = renames.find((r) => r.from === categoryKey(row.data?.category))
          if (!hit) continue
          await c.query(
            `UPDATE products SET data = jsonb_set(data, '{category}', to_jsonb($2::text)), updated_at = now() WHERE id = $1`,
            [row.id, hit.to],
          )
          renamed++
        }
      })
      return json(200, { settings: clean, renamed }, NO_STORE)
    }
  }

  if (resource === 'coupons') {
    if (m === 'GET') return json(200, { coupons: await loadCoupons(p) }, NO_STORE)
    if (m === 'PUT') {
      const list = await tx(async (c) => {
        const clean = sanitizeCoupons(req.body?.coupons, await loadCoupons(c, { lock: true }))
        await saveCoupons(c, clean)
        return clean
      })
      return json(200, { coupons: list }, NO_STORE)
    }
  }

  if (resource === 'orders') {
    if (m === 'GET' && !id) {
      const { rows } = await p.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 5000')
      return json(200, { orders: rows.map(orderRow) }, NO_STORE)
    }
    const oid = Math.round(Number(id))
    if (!Number.isFinite(oid)) return fail(400, 'Geçersiz sipariş.')
    if (m === 'PATCH') {
      const b = req.body || {}
      const status = b.status !== undefined ? cleanText(b.status, 40) : undefined
      if (status !== undefined && !ORDER_STATUS_KEYS.includes(status)) return fail(400, 'Geçersiz durum.')
      const patch = {}
      if (b.cargoCode !== undefined) patch.cargoCode = cleanText(b.cargoCode, 80)
      if (b.note !== undefined) patch.note = cleanText(b.note, 500)
      const before = await p.query('SELECT status FROM orders WHERE id = $1', [oid])
      const prevStatus = before.rows[0]?.status
      // Durum değiştiyse müşterinin takip sayfasında görünen geçmişe eklenir.
      const { rows } = await p.query(
        `UPDATE orders SET
           data = CASE WHEN $2::text IS NOT NULL AND $2::text <> status
             THEN jsonb_set(data || $3::jsonb, '{history}',
               COALESCE(data->'history', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('status', $2::text, 'at', now())))
             ELSE data || $3::jsonb END,
           status = COALESCE($2, status),
           updated_at = now()
         WHERE id = $1 RETURNING *`,
        [oid, status ?? null, patch],
      )
      if (!rows[0]) return fail(404, 'Sipariş bulunamadı.')
      let row = rows[0]
      if (status && status !== prevStatus) row = (await emailCustomerOnStatus(p, row, req)) || row
      return json(200, { order: orderRow(row) }, NO_STORE)
    }
    if (m === 'DELETE') {
      await p.query('DELETE FROM orders WHERE id = $1', [oid])
      return json(200, { ok: true }, NO_STORE)
    }
  }

  if (resource === 'reviews') {
    if (m === 'GET' && !id) {
      const { rows } = await p.query('SELECT * FROM reviews ORDER BY created_at DESC, id DESC')
      return json(200, { reviews: groupReviews(rows) }, NO_STORE)
    }
    const rid = Math.round(Number(id))
    if (!Number.isFinite(rid)) return fail(400, 'Geçersiz yorum.')
    if (m === 'PATCH') {
      // Yalnızca gönderilen alanlar değişir: onay ve/veya atölye yanıtı.
      const b = req.body || {}
      const approved = typeof b.approved === 'boolean' ? b.approved : null
      const hasReply = typeof b.reply === 'string'
      const reply = hasReply ? cleanMultiline(b.reply, 1000).replace(/[<>]/g, '') : null
      const { rows } = await p.query(
        `UPDATE reviews SET
           approved = COALESCE($2, approved),
           reply = CASE WHEN $3 THEN NULLIF($4, '') ELSE reply END,
           reply_at = CASE WHEN $3 THEN (CASE WHEN $4 = '' THEN NULL ELSE now() END) ELSE reply_at END
         WHERE id = $1 RETURNING *`,
        [rid, approved, hasReply, reply ?? ''],
      )
      if (!rows[0]) return fail(404, 'Yorum bulunamadı.')
      return json(200, { review: reviewRow(rows[0]) }, NO_STORE)
    }
    if (m === 'DELETE') {
      // Yorumun fotoğrafları da silinir (veritabanında sahipsiz görsel kalmasın).
      const { rows } = await p.query('DELETE FROM reviews WHERE id = $1 RETURNING photos', [rid])
      const ids = (Array.isArray(rows[0]?.photos) ? rows[0].photos : [])
        .map((u) => String(u).replace(/^\/api\/images\//, ''))
        .filter((x) => /^[a-f0-9]{24}\.(webp|jpg|png|gif)$/.test(x))
      if (ids.length) await p.query('DELETE FROM images WHERE id = ANY($1::text[])', [ids])
      return json(200, { ok: true }, NO_STORE)
    }
  }

  if (resource === 'messages') {
    if (m === 'GET' && !id) {
      const { rows } = await p.query('SELECT * FROM messages ORDER BY created_at DESC LIMIT 2000')
      return json(200, { messages: rows.map((r) => ({ ...r.data, id: Number(r.id), read: r.is_read, createdAt: r.created_at })) }, NO_STORE)
    }
    const mid = Math.round(Number(id))
    if (!Number.isFinite(mid)) return fail(400, 'Geçersiz mesaj.')
    if (m === 'PATCH') {
      await p.query('UPDATE messages SET is_read = $2 WHERE id = $1', [mid, Boolean(req.body?.read)])
      return json(200, { ok: true }, NO_STORE)
    }
    if (m === 'DELETE') {
      await p.query('DELETE FROM messages WHERE id = $1', [mid])
      return json(200, { ok: true }, NO_STORE)
    }
  }

  if (resource === 'notify') {
    const cfg = await loadNotify(p)
    if (m === 'GET' && !id) return json(200, { notify: publicNotify(cfg) }, NO_STORE)
    if (m === 'PUT' && !id) {
      const next = sanitizeNotify(req.body?.notify, cfg)
      await saveNotify(p, next)
      return json(200, { notify: publicNotify(next) }, NO_STORE)
    }
    if (m === 'POST' && id === 'detect') {
      const chats = await detectChats(cfg, typeof req.body?.token === 'string' ? req.body.token : '')
      return json(200, { chats }, NO_STORE)
    }
    if (m === 'POST' && id === 'test-mail') {
      const to = guestEmail(req.body?.to)
      if (!to) return fail(400, 'Geçerli bir e-posta adresi yazın.')
      const site = await loadSettings(p)
      const sample = orderStatusEmail(
        { orderNo: 'RVN-ORNEK-001', customerName: 'Ravun', items: [{ qty: 1, title: 'Örnek ürün' }], total: 0, cargoCode: '' },
        'approved',
        { origin: siteOrigin(req) },
      )
      await sendMail({ to, subject: `Deneme: ${sample.subject}`, text: sample.text, html: sample.html, replyTo: guestEmail(site.sellerEmail) || undefined })
      return json(200, { ok: true }, NO_STORE)
    }
    if (m === 'POST' && id === 'test') {
      await sendTelegram(cfg, '✅ <b>Ravun bildirimleri çalışıyor.</b>\nYeni sipariş, yorum ve mesajlar buraya gelecek.')
      return json(200, { ok: true }, NO_STORE)
    }
  }

  // ── PIN DEĞİŞTİRME ──
  if (resource === 'pin') {
    if (m === 'GET') return json(200, { pin: await pinInfo() }, NO_STORE)
    // Mevcut PIN her değişiklikte yeniden sorulur; yanlış denemeler girişle aynı şekilde sınırlanır.
    const key = `pin:${req.ip}`
    const check = await rateLimit(key, LOGIN_MAX_FAILS, LOGIN_LOCK_MS)
    if (!check.ok) return fail(429, 'Çok fazla hatalı deneme. Bir süre bekleyin.', { retryAfter: check.retryAfter })
    if (!(await verifyPin(req.body?.current))) return fail(400, 'Mevcut PIN hatalı.')
    await clearRateLimit(key)
    if (m === 'POST') {
      const next = String(req.body?.next ?? '').trim()
      const problem = pinProblem(next)
      if (problem) return fail(400, problem)
      if (await verifyPin(next)) return fail(400, 'Yeni PIN mevcut PIN ile aynı.')
      await setPanelPin(next)
      // Tüm eski oturumlar kapandı; bu cihaz yeni oturumla devam eder.
      return json(200, { ok: true, pin: await pinInfo() }, { 'Set-Cookie': await createSessionCookie(req.secure), ...NO_STORE })
    }
    if (m === 'DELETE') {
      if (!(await pinInfo()).envAvailable) return fail(400, 'Sunucuda yedek PIN (ADMIN_PIN) tanımlı değil; panel PIN\'i kaldırılamaz.')
      await clearPanelPin()
      return json(200, { ok: true, pin: await pinInfo() }, { 'Set-Cookie': await createSessionCookie(req.secure), ...NO_STORE })
    }
  }

  // ── YEDEK ──
  // Ürünler, ayarlar, siparişler, yorumlar ve mesajlar tek JSON dosyasında.
  // Fotoğrafların kendisi dahil değildir (veritabanında kalır); Telegram token'ı
  // ve PIN asla yedeğe yazılmaz.
  if (resource === 'backup' && m === 'GET') {
    const [products, site, notify, orders, reviews, messages, coupons] = await Promise.all([
      p.query('SELECT data FROM products ORDER BY id'),
      loadSettings(p),
      loadNotify(p),
      p.query('SELECT * FROM orders ORDER BY created_at, id'),
      p.query('SELECT * FROM reviews ORDER BY created_at, id'),
      p.query('SELECT * FROM messages ORDER BY created_at, id'),
      loadCoupons(p),
    ])
    const { telegramToken: _omit, ...notifySafe } = notify
    return json(200, {
      backup: {
        format: 'ravun-backup',
        version: 1,
        createdAt: new Date().toISOString(),
        products: products.rows.map((r) => r.data),
        settings: { site, notify: notifySafe, coupons },
        orders: orders.rows.map((r) => ({ orderNo: r.order_no, status: r.status, data: r.data, createdAt: r.created_at, updatedAt: r.updated_at })),
        reviews: reviews.rows.map((r) => ({
          productId: r.product_id, name: r.name, rating: r.rating, text: r.text, helpful: r.helpful,
          approved: r.approved, dateLabel: r.date_label, reply: r.reply, replyAt: r.reply_at, photos: reviewPhotos(r.photos), createdAt: r.created_at,
        })),
        messages: messages.rows.map((r) => ({ data: r.data, read: r.is_read, createdAt: r.created_at })),
      },
    }, NO_STORE)
  }

  if (resource === 'restore' && m === 'POST') {
    if (req.body?.confirm !== 'GERİ YÜKLE') return fail(400, 'Onay metni hatalı.')
    const bk = req.body?.backup
    if (!bk || bk.format !== 'ravun-backup' || bk.version !== 1) return fail(400, 'Bu dosya bir Ravun yedeği değil.')
    const date = (v) => (Number.isFinite(Date.parse(v)) ? new Date(v) : new Date())
    const products = (Array.isArray(bk.products) ? bk.products : []).slice(0, 500).map(sanitizeProduct).filter(Boolean)
    if (new Set(products.map((x) => x.id)).size !== products.length) return fail(400, 'Yedekte aynı numaralı ürünler var.')
    const counts = { products: products.length, orders: 0, reviews: 0, messages: 0 }
    await tx(async (c) => {
      await c.query('DELETE FROM products')
      for (const prod of products) await c.query('INSERT INTO products (id, data) VALUES ($1, $2)', [prod.id, prod])
      if (bk.settings?.site && typeof bk.settings.site === 'object') {
        await c.query(
          `INSERT INTO settings (key, data, updated_at) VALUES ('site', $1, now())
           ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          [sanitizeSettings(bk.settings.site)],
        )
      }
      if (Array.isArray(bk.settings?.coupons)) {
        const prev = bk.settings.coupons
        await saveCoupons(c, sanitizeCoupons(prev, prev.map((x) => ({ code: couponCode(x?.code), used: Math.round(safeNumber(x?.used, 0, 0, 1_000_000)) }))))
      }
      if (bk.settings?.notify && typeof bk.settings.notify === 'object') {
        // Mevcut Telegram token'ı korunur (yedekte yoktur).
        const cur = await loadNotify(c)
        const { telegramToken: _t, ...rest } = bk.settings.notify
        try { await saveNotify(c, sanitizeNotify(rest, cur)) } catch { /* bozuk alan: mevcut ayar kalır */ }
      }
      await c.query('DELETE FROM orders')
      for (const o of (Array.isArray(bk.orders) ? bk.orders : []).slice(0, 20000)) {
        const orderNo = cleanText(o?.orderNo, 40)
        if (!orderNo || !o.data || typeof o.data !== 'object') continue
        const ins = await c.query(
          `INSERT INTO orders (order_no, status, data, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (order_no) DO NOTHING`,
          [orderNo, ORDER_STATUS_KEYS.includes(o.status) ? o.status : 'pending', o.data, date(o.createdAt), date(o.updatedAt || o.createdAt)],
        )
        counts.orders += ins.rowCount
      }
      await c.query('DELETE FROM reviews')
      for (const r of (Array.isArray(bk.reviews) ? bk.reviews : []).slice(0, 20000)) {
        const { name, text, rating } = sanitizeReviewInput(r)
        const pid = Math.round(Number(r?.productId))
        if (!name || !text || !Number.isFinite(pid)) continue
        const reply = cleanMultiline(r.reply, 1000).replace(/[<>]/g, '')
        await c.query(
          `INSERT INTO reviews (product_id, name, rating, text, helpful, approved, date_label, reply, reply_at, created_at, photos)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [pid, name, rating, text, Math.round(safeNumber(r.helpful, 0, 0, 99999)), r.approved !== false,
            cleanText(r.dateLabel, 60) || null, reply || null, reply ? date(r.replyAt) : null, date(r.createdAt), JSON.stringify(reviewPhotos(r.photos))],
        )
        counts.reviews++
      }
      await c.query('DELETE FROM messages')
      for (const msg of (Array.isArray(bk.messages) ? bk.messages : []).slice(0, 20000)) {
        const data = sanitizeContactInput(msg?.data)
        if (!data.isim) continue
        await c.query('INSERT INTO messages (data, is_read, created_at) VALUES ($1, $2, $3)', [data, Boolean(msg.read), date(msg.createdAt)])
        counts.messages++
      }
    })
    return json(200, { ok: true, restored: counts }, NO_STORE)
  }

  if (resource === 'images' && m === 'POST') {
    const url = await saveImage(p, req.body?.dataUrl)
    return json(201, { url }, NO_STORE)
  }

  // Tarayıcıda (localStorage) kalmış eski panel verilerini sunucuya aktarır.
  // Görseller istemci tarafında önce /admin/images ile yüklenmiş olmalıdır.
  if (resource === 'import' && m === 'POST') {
    const b = req.body || {}
    const result = { products: 0, orders: 0, reviews: 0, settings: false }
    await tx(async (c) => {
      if (Array.isArray(b.products)) {
        for (const prod of b.products.slice(0, 500).map(sanitizeProduct).filter(Boolean)) {
          await c.query(
            `INSERT INTO products (id, data, updated_at) VALUES ($1, $2, now())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [prod.id, prod],
          )
          result.products++
        }
      }
      if (b.settings && typeof b.settings === 'object') {
        await c.query(
          `INSERT INTO settings (key, data, updated_at) VALUES ('site', $1, now())
           ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          [sanitizeSettings(b.settings)],
        )
        result.settings = true
      }
      if (Array.isArray(b.orders)) {
        for (const o of b.orders.slice(0, 5000)) {
          const orderNo = cleanText(o?.orderNo, 40)
          if (!orderNo) continue
          const items = (Array.isArray(o.items) ? o.items : []).slice(0, 200).map((it) => ({
            id: cleanText(it?.id, 80),
            baseId: Math.round(safeNumber(it?.baseId ?? it?.id, 0)),
            title: cleanText(it?.title, 120),
            price: safeNumber(it?.price, 0),
            qty: Math.round(safeNumber(it?.qty, 1, 1, 99)),
            image: String(it?.image || '').startsWith('data:') ? '' : cleanText(it?.image, 1200),
            certificateNo: cleanText(it?.certificateNo, 40),
            selectedSize: cleanText(it?.selectedSize, 60),
            selectedColor: cleanText(it?.selectedColor, 60),
            giftWrap: Boolean(it?.giftWrap),
            giftStyle: cleanText(it?.giftStyle, 80),
            giftNote: cleanText(it?.giftNote, 300),
            giftRecipient: cleanText(it?.giftRecipient, 80),
            giftDelivery: cleanText(it?.giftDelivery, 80),
          }))
          const status = ORDER_STATUS_KEYS.includes(o.status) ? o.status : 'pending'
          const created = Number.isFinite(Date.parse(o.createdAt)) ? new Date(o.createdAt) : new Date()
          const ins = await c.query(
            `INSERT INTO orders (order_no, status, data, created_at) VALUES ($1, $2, $3, $4)
             ON CONFLICT (order_no) DO NOTHING`,
            [orderNo, status, {
              items,
              total: items.reduce((s, x) => s + x.price * x.qty, 0),
              customerName: cleanText(o.customerName, 90),
              customerPhone: cleanText(o.customerPhone, 30),
              note: cleanText(o.note, 500),
              cargoCode: cleanText(o.cargoCode || o.trackingCode, 80),
              source: 'import',
            }, created],
          )
          result.orders += ins.rowCount
        }
      }
      if (b.reviews && typeof b.reviews === 'object') {
        for (const [pid, list] of Object.entries(b.reviews).slice(0, 500)) {
          for (const r of (Array.isArray(list) ? list : []).slice(0, 500)) {
            const { name, text, rating } = sanitizeReviewInput(r)
            if (!name || !text) continue
            const ins = await c.query(
              `INSERT INTO reviews (product_id, name, rating, text, helpful, approved, date_label)
               SELECT $1, $2, $3, $4, $5, $6, $7
               WHERE NOT EXISTS (SELECT 1 FROM reviews WHERE product_id = $1 AND name = $2 AND text = $4)`,
              [Math.round(Number(pid)), name, rating, text, Math.round(safeNumber(r.helpful, 0, 0, 99999)), r.approved !== false, cleanText(r.date, 60) || null],
            )
            result.reviews += ins.rowCount
          }
        }
      }
    })
    return json(200, { ok: true, imported: result }, NO_STORE)
  }

  return fail(404, 'Bulunamadı')
}

// ── GİRİŞ NOKTASI ──
export async function route(req) {
  const seg = req.path.split('/').filter(Boolean)
  const m = req.method
  try {
    if (seg[0] === 'health') {
      const p = await db()
      await p.query('SELECT 1')
      // Gizli bilgi içermeyen teşhis alanları: hangi ortam/commit/bölgede çalışıldığı.
      return json(200, {
        ok: true,
        admin: await adminConfigured(),
        env: process.env.VERCEL_ENV || 'local',
        commit: String(process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || null,
        region: process.env.VERCEL_REGION || null,
      }, NO_STORE)
    }
    if (seg[0] === 'catalog' && m === 'GET') return await getCatalog()
    if (seg[0] === 'sitemap' && (m === 'GET' || m === 'HEAD')) return await sitemap(req)
    if (seg[0] === 'gverify' && seg[1] && (m === 'GET' || m === 'HEAD')) return await googleVerify(seg[1])
    if (seg[0] === 'page' && seg[1] === 'urun' && seg[2] && (m === 'GET' || m === 'HEAD')) return await productPage(req, seg[2])
    if (seg[0] === 'orders' && m === 'POST' && seg.length === 1) return await createOrder(req)
    if (seg[0] === 'orders' && seg[1] === 'track' && m === 'POST') return await trackOrder(req)
    if (seg[0] === 'auth' || seg[0] === 'me') {
      const r = await customerRoute(req, seg)
      if (r) return r
    }
    if (seg[0] === 'coupons' && seg[1] === 'check' && m === 'POST') return await checkCoupon(req)
    if (seg[0] === 'reviews' && m === 'POST' && seg.length === 1) return await createReview(req)
    if (seg[0] === 'reviews' && seg[2] === 'helpful' && m === 'POST') return await markHelpful(req, seg[1])
    if (seg[0] === 'messages' && m === 'POST' && seg.length === 1) return await createMessage(req)
    if (seg[0] === 'images' && (m === 'GET' || m === 'HEAD') && seg[1]) return await getImage(seg[1])

    if (seg[0] === 'admin') {
      // Durum değiştiren her admin isteği özel başlık taşımalı: başka bir
      // siteden form/fetch ile (CSRF) tetiklenemez.
      if (m !== 'GET' && req.headers['x-ravun-admin'] !== '1') return fail(403, 'Geçersiz istek.')
      if (seg[1] === 'login' && m === 'POST') return await login(req)
      if (seg[1] === 'logout' && m === 'POST') return json(200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req.secure), ...NO_STORE })
      if (seg[1] === 'session' && m === 'GET') return json(200, { authed: await isAuthed(req), configured: await adminConfigured() }, NO_STORE)
      if (!(await isAuthed(req))) return fail(401, 'Oturum gerekli.')
      return await adminRoute(req, seg.slice(1))
    }
    return fail(404, 'Bulunamadı')
  } catch (err) {
    if (err.status && err.status < 500) return fail(err.status, err.message)
    console.error('[api]', m, req.path, err)
    if (err.status === 503) return fail(503, 'Veritabanı yapılandırılmamış.')
    return fail(500, 'Sunucu hatası.')
  }
}
