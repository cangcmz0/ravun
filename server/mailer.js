// ── MÜŞTERİYE E-POSTA (sipariş durumu bildirimleri) ──
// Sipariş durumu panelden değiştirildiğinde, siparişte e-posta varsa
// (Google ile giriş yapan müşteri ya da sepette e-postasını yazan misafir)
// müşteriye kısa bir bilgilendirme e-postası gider.
//
// Gönderim Resend (https://resend.com) üzerinden yapılır; ücretsiz katman
// ayda 3.000 e-postaya kadar yeterlidir. Ortam değişkenleri:
//   RESEND_API_KEY  — Resend → API Keys
//   MAIL_FROM       — "Ravun Atölye <siparis@alanadiniz.com>" (alan adı Resend'de doğrulanmış olmalı)
// İkisi de tanımlı değilse hiçbir e-posta gönderilmez; sipariş akışı etkilenmez.
// Gönderilemezse durum yine kaydedilir; sonuç siparişin geçmişine yazılır.

const SEND_TIMEOUT_MS = 6000
const API = () => (process.env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/+$/, '')

export function mailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM)
}
export function mailFrom() {
  return process.env.MAIL_FROM || ''
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  if (!mailConfigured()) {
    const e = new Error('E-posta gönderimi kurulmamış (RESEND_API_KEY ve MAIL_FROM).')
    e.status = 400
    throw e
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS)
  try {
    const res = await fetch(`${API()}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: ctrl.signal,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      const e = new Error(`E-posta gönderilemedi: ${data?.message || data?.error || res.status}`)
      e.status = 400
      throw e
    }
    return data
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('E-posta servisi yanıt vermedi (zaman aşımı).')
      e.status = 400
      throw e
    }
    if (err.status) throw err
    const e = new Error('E-posta servisine ulaşılamadı.')
    e.status = 400
    throw e
  } finally {
    clearTimeout(timer)
  }
}

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const tl = (n) => `${Math.round(Number(n) || 0).toLocaleString('tr-TR')} TL`

// Hangi durumda ne yazılır (WhatsApp şablonlarıyla aynı dil)
const STATUS_COPY = {
  approved: { subject: 'Siparişiniz onaylandı', lead: 'Siparişiniz onaylandı. Kısa süre içinde atölyede hazırlamaya başlıyoruz.' },
  production: { subject: 'Siparişiniz üretimde', lead: 'Siparişinizin üretimine başladık. Her parça atölyemizde elde hazırlandığı için özenle ilerliyoruz; hazır olduğunda size haber vereceğiz.' },
  packing: { subject: 'Siparişiniz paketleniyor', lead: 'Siparişiniz hazır, şu anda özenle paketleniyor. Kargoya verdiğimizde takip kodunu ileteceğiz.' },
  cargo: { subject: 'Siparişiniz kargoya verildi', lead: 'Siparişiniz kargoya verildi.' },
  delivered: { subject: 'Siparişiniz teslim edildi', lead: 'Siparişiniz size ulaştı, umarız parçanızı çok seversiniz. Deneyiminizi kısa bir yorumla paylaşırsanız bizi çok mutlu edersiniz.' },
  cancelled: { subject: 'Siparişiniz iptal edildi', lead: 'Siparişiniz iptal edildi. Bir sorunuz ya da yeni bir talebiniz olursa bu e-postayı yanıtlayabilirsiniz.' },
}

export const EMAIL_STATUSES = Object.keys(STATUS_COPY)

export function orderStatusEmail(order, status, { origin, cargoCompany = '', cargoTrackUrl = '' } = {}) {
  const copy = STATUS_COPY[status]
  if (!copy) return null
  const name = String(order.customerName || '').trim().split(/\s+/)[0] || ''
  const track = `${origin}/siparis-takip?no=${encodeURIComponent(order.orderNo)}`
  const cargoCode = String(order.cargoCode || '').trim()
  const cargoUrl = cargoCode && cargoTrackUrl ? cargoTrackUrl.replace(/\{kod\}/g, encodeURIComponent(cargoCode)) : ''
  const firstProduct = (order.items || []).find((it) => it.baseId)?.baseId
  const reviewUrl = firstProduct ? `${origin}/urun/${firstProduct}#yorumlar` : origin
  const items = (order.items || []).map((it) => {
    const variant = [it.selectedSize, it.selectedColor].filter(Boolean).join(', ')
    return `${it.qty} × ${it.title}${variant ? ` (${variant})` : ''}`
  })

  const extra = []
  if (status === 'cargo') {
    if (cargoCompany) extra.push(['Kargo firması', cargoCompany])
    if (cargoCode) extra.push(['Takip kodu', cargoCode])
  }

  const subject = `${copy.subject} · ${order.orderNo}`
  const text = [
    `Merhaba${name ? ` ${name}` : ''},`,
    '',
    copy.lead,
    '',
    `Sipariş no: ${order.orderNo}`,
    ...items.map((i) => `• ${i}`),
    `Toplam: ${tl(order.total)}`,
    ...extra.map(([k, v]) => `${k}: ${v}`),
    cargoUrl ? `Kargo takibi: ${cargoUrl}` : '',
    '',
    status === 'delivered' ? `Yorum yazın: ${reviewUrl}` : `Siparişinizi takip edin: ${track}`,
    '',
    'Sevgiler,',
    'Ravun Atölye',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')

  const button = status === 'delivered'
    ? { href: reviewUrl, label: 'Yorum yaz' }
    : { href: cargoUrl || track, label: cargoUrl ? 'Kargoyu takip et' : 'Siparişi takip et' }

  const html = `<!doctype html><html lang="tr"><body style="margin:0;background:#F6F1E7;font-family:Helvetica,Arial,sans-serif;color:#2B2115">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F1E7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FBF6EC;border:1px solid #DED3C3;border-radius:16px">
<tr><td style="padding:24px 28px 8px;font:600 22px Georgia,serif;letter-spacing:2px;color:#AB7A55">RAVUN</td></tr>
<tr><td style="padding:8px 28px 0;font-size:15px;line-height:1.6">
<p style="margin:0 0 12px">Merhaba${name ? ` ${esc(name)}` : ''},</p>
<p style="margin:0 0 16px">${esc(copy.lead)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1E8DA;border-radius:12px;font-size:14px">
<tr><td style="padding:14px 16px 4px;color:#8B765F">Sipariş no</td><td align="right" style="padding:14px 16px 4px;font-family:monospace">${esc(order.orderNo)}</td></tr>
${items.map((i) => `<tr><td colspan="2" style="padding:2px 16px">${esc(i)}</td></tr>`).join('')}
${extra.map(([k, v]) => `<tr><td style="padding:2px 16px;color:#8B765F">${esc(k)}</td><td align="right" style="padding:2px 16px">${esc(v)}</td></tr>`).join('')}
<tr><td style="padding:6px 16px 14px;font-weight:bold">Toplam</td><td align="right" style="padding:6px 16px 14px;font-weight:bold">${esc(tl(order.total))}</td></tr>
</table>
<p style="margin:20px 0 8px"><a href="${esc(button.href)}" style="display:inline-block;background:#0E5A47;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:bold">${esc(button.label)}</a></p>
</td></tr>
<tr><td style="padding:16px 28px 24px;font-size:13px;color:#8B765F">Sevgiler,<br>Ravun Atölye</td></tr>
</table></td></tr></table></body></html>`

  return { subject, text, html }
}
