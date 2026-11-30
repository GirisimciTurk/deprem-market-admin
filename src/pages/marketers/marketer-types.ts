// Pazarlamacılar ekranının yanıt tipleri ve yardımcıları. Tipler gobit'in
// dtm/marketers.go ve dtm/pazarlamaci.go yapılarının json etiketleriyle birebir.
// Tutarlar kuruş, oranlar baz puan (5000 = %50).
import type { StatusMeta } from '../../lib/statusLabels'

/** Marketer (marketers.go): operatör listesi, oluşturma, düzenleme ve ayrıntı. */
export interface Marketer {
  id: string
  email: string
  name: string
  ref_code: string
  rate_bps: number
  link_months: number
  active: boolean
  has_password: boolean
  created_at: string
  updated_at: string
  /** Satıcı başvuru bağlantısı: STOREFRONT_URL + /firma-ol?ref=KOD */
  invite_url: string
  /** Alıcı bağlantısı: STOREFRONT_URL + /account?ref=KOD */
  buyer_invite_url: string
}

/** GET /admin/v1/marketplace/marketers öğesi. */
export interface MarketerRow extends Marketer {
  sellers: number
  settled: number
  pending: number
  paid: number
  balance: number
}

export interface LinkedSeller {
  seller_id: string
  name: string
  handle: string
  source: 'application' | 'operator'
  /** null: pazarlamacının varsayılan payı */
  rate_bps: number | null
  linked_at: string
  expires_at: string
  orders: number
  earned: number
}

/** MarketerMonth: orders/commission yalnız mağaza referansı; earned/settled tüm türler. */
export interface MarketerMonth {
  month: string
  orders: number
  commission: number
  earned: number
  settled: number
  gmv: number
  /** Ayın kademe payı; 0: kademe yok */
  tier_rate_bps: number
  seller_earned: number
  tier_top_up: number
  buyer_earned: number
  bonus: number
}

export interface MarketerPayment {
  id: string
  amount: number
  note: string
  created_at: string
}

export interface MarketerTier {
  min_gmv: number
  rate_bps: number
}

/** GET/PUT /admin/v1/marketplace/marketer-program */
export interface MarketerProgram {
  activation_threshold: number
  activation_bonus: number
  tiers: MarketerTier[]
  buyer_rate_bps: number
  buyer_link_months: number
  updated_at: string
}

/** PUT gövdesi (updated_at sunucuda yok sayılır, gönderilmez). */
export type MarketerProgramInput = Omit<MarketerProgram, 'updated_at'>

export interface MarketerProgramStatus extends MarketerProgram {
  current_month: string
  current_month_gmv: number
  current_tier_rate_bps: number
  next_tier: MarketerTier | null
}

export interface MarketerBonus {
  seller_id: string
  seller_name: string
  kind: 'activation'
  amount: number
  earned_at: string
}

/** Pazarlamacının ekstresindeki alıcı (e-posta maskeli). */
export interface StatementBuyer {
  label: string
  source: BuyerSource
  linked_at: string
  expires_at: string
  in_force: boolean
  orders: number
  earned: number
}

export type EarningKind = 'seller' | 'buyer' | 'tier'
export type BuyerSource = 'account' | 'checkout' | 'operator'

export interface PendingItem {
  display_id: number
  seller_name: string
  kind: EarningKind
  earned: number
  /** null: teslimat bekleniyor */
  eligible_at: string | null
  stage: 'awaiting_delivery' | 'return_window'
  created_at: string
}

export interface MarketerStatement {
  settled: number
  pending: number
  paid: number
  balance: number
  months: MarketerMonth[]
  sellers: LinkedSeller[]
  payments: MarketerPayment[]
  seller_earned: number
  tier_top_up: number
  buyer_earned: number
  bonus: number
  bonuses: MarketerBonus[]
  buyers: StatementBuyer[]
  program: MarketerProgramStatus
  pending_items: PendingItem[]
}

/** MarketerOrder: bir satıcı siparişi iki türle iki kez görünebilir. */
export interface MarketerOrder {
  seller_order_id: string
  kind: 'seller' | 'buyer'
  display_id: number
  seller_name: string
  created_at: string
  commission: number
  returned_commission: number
  rate_bps: number
  earned: number
  tier_top_up: number
  fulfillment_status: string
  payout_status: string
  settled: boolean
}

/** GET /admin/v1/marketplace/marketers/{id} */
export interface MarketerDetail {
  marketer: Marketer
  statement: MarketerStatement
  orders: MarketerOrder[]
}

export type FunnelStage =
  | 'applied'
  | 'rejected'
  | 'approved'
  | 'payment_ready'
  | 'product_listed'
  | 'first_sale'
  | 'active'

/** GET /admin/v1/marketplace/marketers/{id}/funnel öğesi. */
export interface FunnelRow {
  application_id: string | null
  seller_id: string | null
  name: string
  applied_at: string | null
  linked_until: string | null
  stage: FunnelStage
  payment_ready: boolean
  products: number
  first_sale_at: string | null
  last_sale_at: string | null
  sales_30d: number
}

/** GET/POST /admin/v1/marketplace/marketers/{id}/buyers öğesi (e-posta açık). */
export interface MarketerBuyer {
  id: string
  customer_id: string | null
  email: string
  source: BuyerSource
  linked_at: string
  expires_at: string
  in_force: boolean
  orders: number
  earned: number
}

/** POST .../buyers gövdesi: customer_id ya da email; months 0 = programın süresi. */
export interface BuyerLinkInput {
  customer_id?: string
  email?: string
  months: number
}

// --- react-query anahtarları ---------------------------------------------------------
// ['marketers'] öneki liste, ayrıntı, huni ve alıcıları birlikte tazeler.
export const marketerKeys = {
  all: ['marketers'] as const,
  detail: (id: string) => ['marketers', id] as const,
  funnel: (id: string) => ['marketers', id, 'funnel'] as const,
  buyers: (id: string) => ['marketers', id, 'buyers'] as const,
  program: ['marketer-program'] as const,
}

// --- biçim ve girdi ------------------------------------------------------------------

export const pct = (bps: number) => '%' + (bps / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })
export const pctInput = (bps: number) => String(bps / 100).replace('.', ',')
/** Kuruşu lira girdisine: 150000 → "1500", 12345 → "123,45". */
export const liraInput = (kurus: number) => String(kurus / 100).replace('.', ',')

/** "50" / "12,5" → 5000 / 1250; geçersizse null. */
export function toBps(raw: string): number | null {
  const n = Number(raw.trim().replace(',', '.'))
  if (raw.trim() === '' || Number.isNaN(n) || n < 0 || n > 100) return null
  return Math.round(n * 100)
}

export function toMonths(raw: string): number | null {
  const n = Number(raw.trim())
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : null
}

/** "1.500,50" / "1500" → 150050 / 150000 kuruş; boş, negatif ya da geçersizse null. */
export function liraToKurus(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, '')
  if (t === '') return null
  // Virgül ondalık, nokta binlik ayırıcı ("1.500,50"); virgülsüz "1.500" de binliktir.
  const thousandsOnly = !t.includes(',') && /^\d{1,3}(\.\d{3})+$/.test(t)
  const n = Number(t.includes(',') || thousandsOnly ? t.replace(/\./g, '').replace(',', '.') : t)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100)
}

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`

export const activeBadge = (a: boolean): StatusMeta => (a ? { label: 'Etkin', variant: 'success' } : { label: 'Çıkarıldı', variant: 'neutral' })
