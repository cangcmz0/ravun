// Uçtan uca API testleri: gerçek PostgreSQL ile.
// Çalıştırma: TEST_DATABASE_URL=postgres://.../ravun_test npm test
// GÜVENLİK: veritabanı adı "_test" ile bitmiyorsa testler çalışmaz (tablolar silinir).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TEST_DB = process.env.TEST_DATABASE_URL || ''
const SAFE = /_test(\?|$)/.test(TEST_DB)
const skip = SAFE ? false : 'TEST_DATABASE_URL (adı _test ile biten) tanımlı değil'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let route, pg, mailServer
const mails = []
const PIN = '482917'

before(async () => {
  if (!SAFE) return
  process.env.DATABASE_URL = TEST_DB
  process.env.ADMIN_PIN = PIN
  delete process.env.SESSION_SECRET
  delete process.env.VERCEL
  // Sahte e-posta servisi (Resend API'sini taklit eder)
  mailServer = http.createServer((req, res) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => {
      const j = JSON.parse(b || '{}')
      mails.push(j)
      const bad = j.to?.[0] === 'hata@example.com'
      res.writeHead(bad ? 422 : 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(bad ? { message: 'Invalid to' } : { id: 'em_1' }))
    })
  })
  await new Promise((r) => mailServer.listen(0, r))
  process.env.RESEND_API_BASE = `http://127.0.0.1:${mailServer.address().port}`
  process.env.RESEND_API_KEY = 're_test'
  process.env.MAIL_FROM = 'Ravun <test@ravun.test>'

  const pgmod = await import('pg')
  pg = new pgmod.default.Pool({ connectionString: TEST_DB })
  await pg.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  ;({ route } = await import('../server/routes.js'))
})

after(async () => {
  if (!SAFE) return
  await pg?.end()
  mailServer?.close()
  const { db } = await import('../server/db.js')
  await (await db()).end().catch(() => {})
})

let ipSeq = 0
const freshIp = () => `10.0.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`

async function call(method, p, { body, cookie, ip = freshIp(), admin = true } = {}) {
  const headers = { host: 'ravun.test' }
  if (cookie) headers.cookie = cookie
  if (admin) headers['x-ravun-admin'] = '1'
  const r = await route({ method, path: p, query: {}, body, headers, ip, secure: false })
  const isBuf = Buffer.isBuffer(r.body)
  return { status: r.status, headers: r.headers || {}, body: isBuf ? r.body.toString('utf8') : r.body }
}

async function adminCookie() {
  const r = await call('POST', 'admin/login', { body: { pin: PIN } })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  return r.headers['Set-Cookie'].split(';')[0]
}

const order = (extra = {}) => ({
  items: [{ id: 1, qty: 1, price: 1 }], // tarayıcının gönderdiği fiyat dikkate alınmamalı
  customerName: 'Ayşe Yılmaz',
  customerPhone: '0532 123 45 67',
  acceptedTerms: true,
  _t: 9000,
  ...extra,
})

test('sağlık kontrolü ve katalog (ilk kurulumda örnek ürünler yüklenir)', { skip }, async () => {
  const h = await call('GET', 'health')
  assert.equal(h.status, 200)
  assert.equal(h.body.admin, true)
  const c = await call('GET', 'catalog')
  assert.equal(c.status, 200)
  assert.ok(c.body.products.length > 0)
})

test('sipariş: ad/telefon/onay zorunlu, bot reddedilir, fiyat sunucuda hesaplanır', { skip }, async () => {
  assert.equal((await call('POST', 'orders', { body: order({ customerName: '' }) })).status, 400)
  assert.equal((await call('POST', 'orders', { body: order({ customerPhone: '123' }) })).status, 400)
  assert.equal((await call('POST', 'orders', { body: order({ acceptedTerms: false }) })).status, 400)
  assert.equal((await call('POST', 'orders', { body: order({ website: 'spam' }) })).status, 400)
  assert.equal((await call('POST', 'orders', { body: order({ items: [] }) })).status, 400)
  const { rows } = await pg.query('SELECT data FROM products WHERE id = 1')
  const r = await call('POST', 'orders', { body: order() })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.equal(r.body.order.total, rows[0].data.price)
  assert.match(r.body.order.orderNo, /^RVN-\d{6}-[0-9A-F]{6}$/)
})

test('sipariş: kupon sunucuda uygulanır ve kullanım sayısı artar', { skip }, async () => {
  const cookie = await adminCookie()
  const put = await call('PUT', 'admin/coupons', { cookie, body: { coupons: [{ code: 'TEST10', type: 'percent', value: 10, maxUses: 1 }] } })
  assert.equal(put.status, 200, JSON.stringify(put.body))
  const r = await call('POST', 'orders', { body: order({ couponCode: 'test10' }) })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.equal(r.body.order.discount, Math.round(r.body.order.subtotal * 0.1))
  const again = await call('POST', 'orders', { body: order({ couponCode: 'TEST10' }) })
  assert.equal(again.status, 409) // kullanım sınırı doldu
})

test('yönetici uçları oturumsuz ve CSRF başlıksız çalışmaz; sahte çerez reddedilir', { skip }, async () => {
  assert.equal((await call('GET', 'admin/orders')).status, 401)
  const cookie = await adminCookie()
  assert.equal((await call('GET', 'admin/orders', { cookie })).status, 200)
  assert.equal((await call('PUT', 'admin/coupons', { cookie, admin: false, body: { coupons: [] } })).status, 403)
  const [name, value] = cookie.split('=')
  const parts = value.split('.')
  const forged = `${name}=${Date.now() + 9e9}.${parts[1]}.${parts[2]}`
  assert.equal((await call('GET', 'admin/orders', { cookie: forged })).status, 401)
})

test('PIN: 5 hatalı denemeden sonra kilit; eş zamanlı denemeler sınırı aşamaz', { skip }, async () => {
  const ip = '203.0.113.7'
  const results = await Promise.all(Array.from({ length: 12 }, () => call('POST', 'admin/login', { ip, body: { pin: '000000' } })))
  const codes = results.map((r) => r.status)
  assert.ok(codes.filter((c) => c === 401).length <= 4, codes.join(','))
  assert.ok(codes.every((c) => c === 401 || c === 429), codes.join(','))
  // Kilitliyken doğru PIN de kabul edilmez
  assert.equal((await call('POST', 'admin/login', { ip, body: { pin: PIN } })).status, 429)
  // Başka IP'den giriş etkilenmez
  assert.equal((await call('POST', 'admin/login', { body: { pin: PIN } })).status, 200)
})

test('durum değişince geçmişe yazılır ve müşteriye e-posta gider; yalnız not değişince gitmez', { skip }, async () => {
  const cookie = await adminCookie()
  const created = await call('POST', 'orders', { body: order({ customerEmail: 'Ece@Example.com' }) })
  const id = created.body.order.id
  assert.equal(created.body.order.customerEmail, 'ece@example.com')
  const before = mails.length
  const a = await call('PATCH', `admin/orders/${id}`, { cookie, body: { status: 'approved' } })
  assert.equal(a.status, 200)
  assert.equal(a.body.order.history.at(-1).status, 'approved')
  assert.equal(a.body.order.emailLog.at(-1).ok, true)
  assert.equal(mails.length, before + 1)
  assert.equal(mails.at(-1).to[0], 'ece@example.com')
  await call('PATCH', `admin/orders/${id}`, { cookie, body: { note: 'not' } })
  assert.equal(mails.length, before + 1)
  assert.equal((await call('PATCH', `admin/orders/${id}`, { cookie, body: { status: 'uydurma' } })).status, 400)
})

test('e-posta gönderilemezse durum yine kaydedilir, hata geçmişe yazılır', { skip }, async () => {
  const cookie = await adminCookie()
  const created = await call('POST', 'orders', { body: order({ customerEmail: 'hata@example.com' }) })
  const r = await call('PATCH', `admin/orders/${created.body.order.id}`, { cookie, body: { status: 'production' } })
  assert.equal(r.status, 200)
  assert.equal(r.body.order.status, 'production')
  assert.equal(r.body.order.emailLog.at(-1).ok, false)
})

test('sipariş takibi telefon son 4 hanesini ister; yalnız ilk adı döndürür (soyad, telefon, e-posta, not yok)', { skip }, async () => {
  const created = await call('POST', 'orders', { body: order({ customerEmail: 'gizli@example.com', note: 'gizli not' }) })
  const no = created.body.order.orderNo
  assert.notEqual((await call('POST', 'orders/track', { body: { orderNo: no, phone: '0000' } })).status, 200)
  const ok = await call('POST', 'orders/track', { body: { orderNo: no, phone: '4567' } })
  assert.equal(ok.status, 200)
  const text = JSON.stringify(ok.body)
  assert.equal(ok.body.order.firstName, 'Ayşe')
  for (const secret of ['Yılmaz', '0532', '4567', 'gizli@example.com', 'gizli not']) assert.ok(!text.includes(secret), secret)
})

test('yorum: bot kaydedilmez; onaylanana kadar sitede görünmez; silinince fotoğrafı da silinir', { skip }, async () => {
  const cookie = await adminCookie()
  const fake = Buffer.from('<html></html>').toString('base64')
  assert.equal((await call('POST', 'reviews', { body: { productId: 1, name: 'Ali', text: 'güzel', _t: 9000, photos: [`data:image/png;base64,${fake}`] } })).status, 400)
  const botCount = (await pg.query('SELECT count(*)::int AS n FROM reviews')).rows[0].n
  await call('POST', 'reviews', { body: { productId: 1, name: 'Bot', text: 'spam', website: 'x' } })
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM reviews')).rows[0].n, botCount)
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108020000009077' + '53de0000000c4944415408d763f8ffff3f0005fe02fea7d6a4520000000049454e44ae426082', 'hex').toString('base64')
  const r = await call('POST', 'reviews', { body: { productId: 1, name: 'Selin', text: 'Harika bir parça', rating: 5, _t: 9000, photos: [`data:image/png;base64,${png}`] } })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const { rows } = await pg.query("SELECT id, photos FROM reviews WHERE name = 'Selin'")
  const rid = rows[0].id
  const inCatalog = async () => JSON.stringify((await call('GET', 'catalog')).body.reviews).includes('Harika bir parça')
  assert.equal(await inCatalog(), false)
  assert.equal((await call('PATCH', `admin/reviews/${rid}`, { cookie, body: { approved: true } })).status, 200)
  assert.equal(await inCatalog(), true)
  const imgId = rows[0].photos[0].split('/').pop()
  const img = await call('GET', `images/${imgId}`)
  assert.equal(img.status, 200)
  assert.equal(img.headers['Cross-Origin-Resource-Policy'], 'same-site')
  await call('DELETE', `admin/reviews/${rid}`, { cookie })
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM images WHERE id = $1', [imgId])).rows[0].n, 0)
})

test('iletişim formu: geçerli e-posta ister, saatte 5 mesajla sınırlıdır', { skip }, async () => {
  const ip = '198.51.100.9'
  assert.equal((await call('POST', 'messages', { ip, body: { isim: 'A', eposta: 'eposta-degil', _t: 9000 } })).status, 400)
  const codes = []
  for (let i = 0; i < 6; i++) codes.push((await call('POST', 'messages', { ip, body: { isim: 'A', eposta: 'a@example.com', mesaj: 'm', _t: 9000 } })).status)
  assert.deepEqual(codes, [201, 201, 201, 201, 201, 429])
})

test('ürün sayfası güncel ürün bilgisiyle üretilir; olmayan ürün 404 + noindex', { skip: skip || (!fs.existsSync(path.join(ROOT, 'dist/index.html')) && 'önce npm run build') }, async () => {
  await pg.query("UPDATE products SET data = jsonb_set(data, '{title}', '\"Test Rafı\"') WHERE id = 1")
  const r = await call('GET', 'page/urun/1')
  assert.equal(r.status, 200)
  assert.match(r.body, /<title>Test Rafı \| Ravun<\/title>/)
  assert.match(r.body, /og:url" content="http:\/\/ravun\.test\/urun\/1"/)
  const missing = await call('GET', 'page/urun/99999')
  assert.equal(missing.status, 404)
  assert.match(missing.body, /noindex/)
})

test('site haritası panelden eklenen ürünleri içerir', { skip }, async () => {
  const r = await call('GET', 'sitemap')
  assert.equal(r.status, 200)
  assert.match(r.body, /\/urun\/1</)
})
