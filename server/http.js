// ── NODE HTTP ADAPTÖRÜ ──
// Node'un (req, res) arayüzünü routes.js'in sade istek/yanıt biçimine çevirir.
// Vercel fonksiyonu, Vite dev sunucusu ve VPS sunucusu bunu ortak kullanır.
import { route } from './routes.js'

const MAX_BODY = 4 * 1024 * 1024

async function readBody(req) {
  // Vercel, gövdeyi önceden ayrıştırıp req.body olarak verebilir.
  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) return parseJson(req.body.toString('utf8'))
    if (typeof req.body === 'string') return parseJson(req.body)
    return req.body
  }
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) {
      const e = new Error('İstek çok büyük.')
      e.status = 413
      throw e
    }
    chunks.push(chunk)
  }
  return parseJson(Buffer.concat(chunks).toString('utf8'))
}

function parseJson(text) {
  if (!text) return undefined
  try { return JSON.parse(text) } catch {
    const e = new Error('Geçersiz JSON.')
    e.status = 400
    throw e
  }
}

// İstemci IP'si istek sınırları için kullanılır. X-Forwarded-For başlığını herkes
// yazabildiği için yalnızca güvenilen bir vekilden geliyorsa okunur:
// • Vercel (başlığı kendisi yazar ve kullanıcının gönderdiğini ezer)
// • TRUST_PROXY=1 tanımlıysa
// • İstek aynı makinedeki / iç ağdaki bir vekilden (nginx, Caddy) geliyorsa
function fromTrustedProxy(req) {
  if (process.env.VERCEL || process.env.TRUST_PROXY === '1') return true
  if (process.env.TRUST_PROXY === '0') return false
  const remote = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '')
  return remote === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(remote)
}

function clientIp(req) {
  const direct = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '') || 'unknown'
  if (!fromTrustedProxy(req)) return direct
  const real = String(req.headers['x-real-ip'] || '').trim()
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  return (real || fwd || direct).slice(0, 64)
}

export async function handleNode(req, res) {
  const url = new URL(req.url, 'http://localhost')
  // Vercel'de /api/(.*) → /api/index?__path=$1 olarak yeniden yazılır.
  const path = url.searchParams.get('__path') ?? url.pathname.replace(/^\/api\/?/, '')
  url.searchParams.delete('__path')
  let result
  try {
    const body = await readBody(req)
    result = await route({
      method: req.method,
      path,
      query: Object.fromEntries(url.searchParams),
      body,
      headers: req.headers,
      ip: clientIp(req),
      secure: Boolean(req.socket?.encrypted) || (fromTrustedProxy(req) && req.headers['x-forwarded-proto'] === 'https'),
    })
  } catch (err) {
    result = { status: err.status || 500, headers: {}, body: { error: err.status ? err.message : 'Sunucu hatası.' } }
  }
  const headers = { 'X-Content-Type-Options': 'nosniff', ...result.headers }
  let payload = result.body
  if (!Buffer.isBuffer(payload)) {
    headers['Content-Type'] = 'application/json; charset=utf-8'
    payload = JSON.stringify(payload ?? {})
  }
  res.statusCode = result.status
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
  res.end(payload)
}
