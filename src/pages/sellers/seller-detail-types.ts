/** Satıcı ekranlarının (Sellers, SellerDetail ve sekmeleri) paylaştığı gobit veri tipleri.
 *  Tutarlar kuruş, oranlar baz puandır (`*_bps`, 1000 = %10). */

import type { SellerOrderDelivery } from '../../lib/types'
import type { MarketingConsentFields } from '../../lib/marketing-consent'

/** Karne & Analitik sekmesinin ve başlıktaki puanın varsayılan analitik penceresi (gün). */
export const PERFORMANCE_DAYS = 30

export type SellerStatus = 'pending' | 'active' | 'suspended'
export type CarrierCode = 'yurtici' | 'mng' | 'ptt'

/** GET /admin/v1/marketplace/sellers[/{id}] öğesi; ticari ileti izni salt okunurdur. */
export interface Seller extends MarketingConsentFields {
  /** iyzico ödeme hesabının durumu (dtm/iyzico.go): missing | pending | ready | error. */
  payment_status?: string
  id: string
  handle: string
  name: string
  legal_name: string
  description: string
  phone: string
  email: string
  status: SellerStatus
  commission_rate_bps: number
  is_house: boolean
  iban: string
  account_holder: string
  tax_number: string
  tax_office: string
  featured: boolean
  review_count: number
  logo: string
  default_carrier: '' | CarrierCode
  /** Kuruş; null = kargo ücretli, 0 = her zaman ücretsiz. */
  free_shipping_threshold: number | null
}

/** Satıcının hakediş özeti (gobit `Earnings`), tüm iptal edilmemiş alt-siparişler üzerinden. */
export interface Earnings {
  currency_code: string
  gross_sales: number
  total_commission: number
  total_returned: number
  total_shipping: number
  total_cargo_fee: number
  /** %1 e-ticaret stopajı (kesilen; total_earning/bakiye zaten bundan net). */
  total_stopaj?: number
  /** 0 = ana mağaza (stopajdan muaf), yoksa platform oranı (100 = %1). */
  stopaj_rate_bps?: number
  total_earning: number
  pending_balance: number
  eligible_balance: number
  paid_total: number
  transferred_amount: number
  debt: number
  order_count: number
}

/** GET /admin/v1/marketplace/sellers/{id}/overview */
export interface SellerOverview {
  seller: Seller
  account_count: number
  product_count: number
  orders: number
  returns: number
  earnings: Earnings
}

/** GET /admin/v1/marketplace/sellers/{id}/products öğesi (yalnız kullanılan alanlar). */
export interface SellerProduct {
  id: string
  title: string
  handle: string
  /** Moderasyon durumu: draft | proposed | published | rejected */
  status: string
  thumbnail: string | null
  created_at: string
}

/** GET /admin/v1/marketplace/sellers/{id}/returns öğesi. */
export interface SellerReturnRow {
  id: string
  return_id: string
  order_id: string
  seller_order_id: string
  status: 'requested' | 'received' | 'rejected' | 'refunded' | 'canceled'
  mixed: boolean
  quantity: number
  sold_for: number
  commission_share: number
  refunded_amount: number
  reject_reason: string
  created_at: string
}

/** Satıcının alt-siparişi (gobit `SellerOrder`); teslim şekli alanları `SellerOrderDelivery`'den. */
export interface SellerOrderRow extends SellerOrderDelivery {
  id: string
  order_id: string
  display_id: number
  currency_code: string
  subtotal: number
  commission_amount: number
  seller_earning: number
  cargo_fee: number
  shipping_allocated: number
  item_count: number
  returned_earning: number
  /** Satışta kesilen %1 e-ticaret stopajı. */
  stopaj_amount?: number
  /** İadeyle geri verilen stopaj; `due` zaten (stopaj_amount − returned_stopaj) kadar net. */
  returned_stopaj?: number
  /** Platformun satıcıya borcu (hakediş tutarı). */
  due: number
  fulfillment_status: string
  payout_status: string
  stage: string
  stage_label: string
  hold_reason: string
  eligible_at: string | null
  paid_at: string | null
  carrier: string
  tracking_number: string
  tracking_url: string
}

/** GET /admin/v1/marketplace/sellers/{id}/orders */
export interface SellerOrdersPage {
  items: SellerOrderRow[]
  total: number
  summary: Earnings
}

/** POST /admin/v1/marketplace/sellers/{id}/payouts yanıtı. */
export interface PayRun {
  paid_count: number
  paid_amount: number
  error_count: number
  pending: unknown[] | null
}

/** GET /admin/v1/marketplace/reviews öğesi. */
export interface SellerReviewRow {
  id: string
  seller_id: string
  order_id: string
  author_name: string
  rating: number
  body: string
  status: 'published' | 'hidden' | 'rejected'
  created_at: string
}

/** POST /admin/v1/marketplace/sellers/{id}/users (e-posta ile davet) yanıtı. */
export interface InviteResult {
  seller_admin_id: string
  created: boolean
  invited: boolean
  reset_link?: string
}

/** Baz puanı yüzde etiketine çevirir: 1250 → "%12,5". */
export function bpsLabel(bps: number | null | undefined): string {
  const v = (bps ?? 0) / 100
  return `%${v.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`
}
