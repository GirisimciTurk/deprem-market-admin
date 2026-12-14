type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

interface StatusMeta {
  label: string
  variant: BadgeVariant
}

const ORDER_STATUS: Record<string, StatusMeta> = {
  pending: { label: 'Beklemede', variant: 'warning' },
  completed: { label: 'Tamamlandı', variant: 'success' },
  archived: { label: 'Arşivlendi', variant: 'neutral' },
  canceled: { label: 'İptal Edildi', variant: 'danger' },
  requires_action: { label: 'Aksiyon Gerekli', variant: 'info' },
  draft: { label: 'Taslak', variant: 'neutral' },
}

const PAYMENT_STATUS: Record<string, StatusMeta> = {
  not_paid: { label: 'Ödenmedi', variant: 'neutral' },
  awaiting: { label: 'Bekliyor', variant: 'warning' },
  authorized: { label: 'Yetkilendirildi', variant: 'info' },
  partially_authorized: { label: 'Kısmi Yetki', variant: 'info' },
  captured: { label: 'Tahsil Edildi', variant: 'success' },
  partially_captured: { label: 'Kısmi Tahsil', variant: 'info' },
  refunded: { label: 'İade Edildi', variant: 'neutral' },
  partially_refunded: { label: 'Kısmi İade', variant: 'info' },
  canceled: { label: 'İptal', variant: 'danger' },
  requires_action: { label: 'Aksiyon Gerekli', variant: 'warning' },
}

const FULFILLMENT_STATUS: Record<string, StatusMeta> = {
  not_fulfilled: { label: 'Hazırlanmadı', variant: 'neutral' },
  partially_fulfilled: { label: 'Kısmi Hazır', variant: 'info' },
  fulfilled: { label: 'Hazırlandı', variant: 'info' },
  partially_shipped: { label: 'Kısmi Kargo', variant: 'info' },
  shipped: { label: 'Kargoda', variant: 'success' },
  partially_delivered: { label: 'Kısmi Teslim', variant: 'info' },
  delivered: { label: 'Teslim Edildi', variant: 'success' },
  canceled: { label: 'İptal', variant: 'danger' },
}

const PRODUCT_STATUS: Record<string, StatusMeta> = {
  published: { label: 'Yayında', variant: 'success' },
  draft: { label: 'Taslak', variant: 'neutral' },
  proposed: { label: 'Önerildi', variant: 'warning' },
  rejected: { label: 'Reddedildi', variant: 'danger' },
}

const SELLER_REVIEW_STATUS: Record<string, StatusMeta> = {
  pending: { label: 'Onay Bekliyor', variant: 'warning' },
  approved: { label: 'Yayında', variant: 'success' },
  spam: { label: 'Spam', variant: 'danger' },
  // gobit dtm satıcı değerlendirmesi: yayında / gizli / reddedildi (kesin).
  published: { label: 'Yayında', variant: 'success' },
  hidden: { label: 'Gizli', variant: 'warning' },
  rejected: { label: 'Reddedildi', variant: 'danger' },
}

const RETURN_STATUS: Record<string, StatusMeta> = {
  requested: { label: 'Talep Edildi', variant: 'warning' },
  received: { label: 'Teslim Alındı', variant: 'success' },
  partially_received: { label: 'Kısmi Teslim Alındı', variant: 'info' },
  canceled: { label: 'İptal', variant: 'danger' },
  // gobit dtm satıcı iadesi
  rejected: { label: 'Satıcı Reddetti', variant: 'danger' },
  refunded: { label: 'Ücret İade Edildi', variant: 'success' },
}

// Ürün yorumu (gobit review modülü): gönderildi → onaylandı / reddedildi.
const PRODUCT_REVIEW_STATUS: Record<string, StatusMeta> = {
  submitted: { label: 'Onay Bekliyor', variant: 'warning' },
  approved: { label: 'Yayında', variant: 'success' },
  rejected: { label: 'Reddedildi', variant: 'danger' },
}

// Ürün sorusu (gobit dtm).
const QUESTION_STATUS: Record<string, StatusMeta> = {
  pending: { label: 'Yanıt Bekliyor', variant: 'warning' },
  answered: { label: 'Yayında', variant: 'success' },
  rejected: { label: 'Gizlendi', variant: 'danger' },
}

// Promosyon (gobit promotion modülü).
const PROMOTION_STATUS: Record<string, StatusMeta> = {
  active: { label: 'Aktif', variant: 'success' },
  inactive: { label: 'Pasif', variant: 'neutral' },
  draft: { label: 'Taslak', variant: 'warning' },
}

// Blog yazısı (gobit dtm).
const POST_STATUS: Record<string, StatusMeta> = {
  published: { label: 'Yayında', variant: 'success' },
  draft: { label: 'Taslak', variant: 'warning' },
}

// Özel hizmet talebi durum makinesi (keşif → teklif → montaj).
const SERVICE_REQUEST_STATUS: Record<string, StatusMeta> = {
  talep: { label: 'Yeni Talep', variant: 'warning' },
  kesif_planlandi: { label: 'Keşif Planlandı', variant: 'info' },
  kesif_yapildi: { label: 'Keşif Yapıldı', variant: 'info' },
  teklif_gonderildi: { label: 'Teklif Gönderildi', variant: 'warning' },
  onaylandi: { label: 'Onaylandı', variant: 'success' },
  reddedildi: { label: 'Reddedildi', variant: 'danger' },
  tedarik: { label: 'Tedarikte', variant: 'info' },
  teslim_edildi: { label: 'Sahaya Teslim', variant: 'info' },
  montaj_planlandi: { label: 'Montaj Planlandı', variant: 'info' },
  montaj_yapildi: { label: 'Montaj Yapıldı', variant: 'info' },
  tamamlandi: { label: 'Tamamlandı', variant: 'success' },
  iptal: { label: 'İptal', variant: 'danger' },
}

// Hizmet talebi ödeme aşaması (escrow mantığı).
const SERVICE_PAYMENT_STATUS: Record<string, StatusMeta> = {
  none: { label: 'Ödeme Yok', variant: 'neutral' },
  survey_paid: { label: 'Keşif Ücreti Ödendi', variant: 'info' },
  deposit_paid: { label: 'Kapora Ödendi', variant: 'info' },
  paid: { label: 'Tamamı Ödendi', variant: 'success' },
}

// Müşterinin teklife verdiği karar.
const SERVICE_OFFER_DECISION: Record<string, StatusMeta> = {
  pending: { label: 'Müşteri Onayı Bekleniyor', variant: 'warning' },
  accepted: { label: 'Müşteri Onayladı', variant: 'success' },
  rejected: { label: 'Müşteri Reddetti', variant: 'danger' },
}

// Bayiye escrow'dan aktarım (payout) durumu.
const SERVICE_PAYOUT_STATUS: Record<string, StatusMeta> = {
  pending: { label: 'Hakediş Bekliyor', variant: 'neutral' },
  eligible: { label: 'Hakedişe Geldi', variant: 'warning' },
  paid: { label: 'Bayiye Aktarıldı', variant: 'success' },
}

// Hizmet işinin iyzico emanet (escrow) durumu: kartla ödenen tutar onaylanana dek iyzico'da durur.
const SERVICE_ESCROW_STATUS: Record<string, StatusMeta> = {
  none: { label: 'Kartla ödeme yok', variant: 'neutral' },
  held: { label: "iyzico'da tutuluyor (iş sürüyor)", variant: 'info' },
  waiting_window: { label: 'İş bitti, iptal/iade süresi işliyor', variant: 'warning' },
  releasing: { label: 'Onay işleniyor', variant: 'info' },
  released: { label: 'Onaylandı – satıcıya aktarılıyor', variant: 'success' },
  refunding: { label: 'İade ediliyor', variant: 'warning' },
  refunded: { label: 'Müşteriye iade edildi', variant: 'neutral' },
  failed: { label: 'Onay başarısız', variant: 'danger' },
}

// Uzman kartına bırakılan talep: uzman okur ve kapatır, gönderen geri çeker.
const EXPERT_REQUEST_STATUS: Record<string, StatusMeta> = {
  new: { label: 'Yeni', variant: 'info' },
  read: { label: 'Okundu', variant: 'warning' },
  closed: { label: 'Kapandı', variant: 'neutral' },
}

// HavarTek ön alım / ön kiralama talebi.
const HAVAR_REQUEST_STATUS: Record<string, StatusMeta> = {
  pending: { label: 'Bekliyor', variant: 'warning' },
  reviewed: { label: 'İncelendi', variant: 'info' },
  contacted: { label: 'İletişime Geçildi', variant: 'success' },
  closed: { label: 'Kapandı', variant: 'neutral' },
}

// Satıcı alt-siparişinin aşaması (gobit `stage`): müşterinin gördüğü 4 adım + iptal.
const SUB_ORDER_STAGE: Record<string, StatusMeta> = {
  received: { label: 'Sipariş Alındı', variant: 'neutral' },
  preparing: { label: 'Hazırlanıyor', variant: 'warning' },
  shipped: { label: 'Kargoya Verildi', variant: 'info' },
  delivered: { label: 'Teslim Edildi', variant: 'success' },
  canceled: { label: 'İptal', variant: 'danger' },
}

// Satıcı alt-siparişinin hakediş/ödeme durumu (gobit `payout_status`).
const SELLER_PAYOUT_STATUS: Record<string, StatusMeta> = {
  pending: { label: 'Hakediş Bekliyor', variant: 'warning' },
  eligible: { label: 'Ödenebilir', variant: 'info' },
  paying: { label: 'İşleniyor', variant: 'info' },
  paid: { label: 'Ödendi', variant: 'success' },
}

// Pazarlamacı programı (gobit dtm/pazarlamaci.go). Kazanç türü: mağaza (satıcı)
// referansı, alıcı referansı, kademe farkı; prim türü: aktivasyon.
const MARKETER_EARNING_KIND: Record<string, StatusMeta> = {
  seller: { label: 'Mağaza referansı', variant: 'info' },
  buyer: { label: 'Alıcı referansı', variant: 'success' },
  tier: { label: 'Kademe farkı', variant: 'warning' },
  activation: { label: 'Aktivasyon primi', variant: 'success' },
}

// Mağaza hunisi: satıcının ulaştığı en ileri aşama (FunnelRow.stage).
const MARKETER_FUNNEL_STAGE: Record<string, StatusMeta> = {
  applied: { label: 'Başvurdu', variant: 'neutral' },
  rejected: { label: 'Reddedildi', variant: 'danger' },
  approved: { label: 'Onaylandı', variant: 'info' },
  payment_ready: { label: 'Ödeme hesabı hazır', variant: 'info' },
  product_listed: { label: 'Ürün listeledi', variant: 'info' },
  first_sale: { label: 'İlk satış', variant: 'success' },
  active: { label: 'Aktif (30 günde satış)', variant: 'success' },
}

// Kesinleşmemiş kazanç satırının nerede beklediği (PendingItem.stage).
const MARKETER_PENDING_STAGE: Record<string, StatusMeta> = {
  awaiting_delivery: { label: 'Teslimat bekleniyor', variant: 'warning' },
  return_window: { label: 'İade süresinde', variant: 'info' },
}

// Alıcı bağının nasıl kurulduğu (source).
const MARKETER_BUYER_SOURCE: Record<string, StatusMeta> = {
  account: { label: 'Hesabından kod girdi', variant: 'neutral' },
  checkout: { label: 'Siparişte kodla', variant: 'neutral' },
  operator: { label: 'Elle bağlandı', variant: 'neutral' },
}

function lookup(map: Record<string, StatusMeta>, key?: string): StatusMeta {
  if (!key) return { label: '-', variant: 'neutral' }
  return map[key] ?? { label: key, variant: 'neutral' }
}

export const orderStatus = (s?: string) => lookup(ORDER_STATUS, s)
export const paymentStatus = (s?: string) => lookup(PAYMENT_STATUS, s)
export const fulfillmentStatus = (s?: string) => lookup(FULFILLMENT_STATUS, s)
export const productStatus = (s?: string) => lookup(PRODUCT_STATUS, s)
export const returnStatus = (s?: string) => lookup(RETURN_STATUS, s)
export const productReviewStatus = (s?: string) => lookup(PRODUCT_REVIEW_STATUS, s)
export const questionStatus = (s?: string) => lookup(QUESTION_STATUS, s)
export const promotionStatus = (s?: string) => lookup(PROMOTION_STATUS, s)
export const postStatus = (s?: string) => lookup(POST_STATUS, s)
export const sellerReviewStatus = (s?: string) => lookup(SELLER_REVIEW_STATUS, s)
export const serviceRequestStatus = (s?: string) => lookup(SERVICE_REQUEST_STATUS, s)
export const servicePaymentStatus = (s?: string) => lookup(SERVICE_PAYMENT_STATUS, s)
export const serviceOfferDecision = (s?: string) => lookup(SERVICE_OFFER_DECISION, s)
export const servicePayoutStatus = (s?: string) => lookup(SERVICE_PAYOUT_STATUS, s)
export const serviceEscrowStatus = (s?: string) => lookup(SERVICE_ESCROW_STATUS, s)
export const subOrderStage = (s?: string) => lookup(SUB_ORDER_STAGE, s)
export const sellerPayoutStatus = (s?: string) => lookup(SELLER_PAYOUT_STATUS, s)
export const expertRequestStatus = (s?: string) => lookup(EXPERT_REQUEST_STATUS, s)
export const havarRequestStatus = (s?: string) => lookup(HAVAR_REQUEST_STATUS, s)
export const marketerEarningKind = (s?: string) => lookup(MARKETER_EARNING_KIND, s)
export const marketerFunnelStage = (s?: string) => lookup(MARKETER_FUNNEL_STAGE, s)
export const marketerPendingStage = (s?: string) => lookup(MARKETER_PENDING_STAGE, s)
export const marketerBuyerSource = (s?: string) => lookup(MARKETER_BUYER_SOURCE, s)

/**
 * Satıcı alt-siparişinin 4 aşamalı takip aşaması — müşterinin gördüğüyle aynı dil.
 * Backend'deki src/lib/order-stage.ts ile AYNI mantık; değiştirirken ikisini
 * birlikte değiştirin. Daha önce seller-orders-tab.tsx ve Sellers.tsx içinde iki
 * ayrı kopya vardı ve ikisi de yalnız ham enum'a bakıp "Hazırlanıyor" ile
 * "Sipariş Alındı"yı ayırt edemiyordu.
 */
export const sellerOrderStage = (o: {
  fulfillment_status?: string | null
  preparing_at?: string | null
}): StatusMeta => {
  if (o.fulfillment_status === 'canceled') return { label: 'İptal', variant: 'danger' }
  if (o.fulfillment_status === 'fulfilled')
    return { label: 'Kargoya Verildi', variant: 'success' }
  if (o.preparing_at) return { label: 'Hazırlanıyor', variant: 'warning' }
  return { label: 'Sipariş Alındı', variant: 'neutral' }
}

export type { BadgeVariant, StatusMeta }
