// Minimal shapes of the gobit admin API responses we consume. Only the fields
// the panel actually uses are typed; everything else is left loose on purpose.

export interface Paginated<T> {
  count: number
  offset: number
  limit: number
  [key: string]: T[] | number
}

export interface OrderAddress {
  first_name?: string
  last_name?: string
  address_1?: string
  address_2?: string
  city?: string
  province?: string
  postal_code?: string
  country_code?: string
  phone?: string
  company?: string
}

export interface OrderItem {
  id: string
  title: string
  quantity: number
  unit_price?: number
  thumbnail?: string | null
  variant_title?: string | null
  product_title?: string | null
}

export interface Fulfillment {
  id: string
  provider_id?: string | null
  shipped_at?: string | null
  delivered_at?: string | null
  canceled_at?: string | null
}

export interface Order {
  id: string
  display_id: number
  email?: string
  status?: string
  payment_status?: string
  fulfillment_status?: string
  currency_code?: string
  /** Iade/değişiklik SONRASI kalan tutar (sipariş güncel toplamı). İade varsa kalemlerden düşük olabilir. */
  total?: number
  /** Sipariş değişiklik/iade ÖNCESİ tutar — kalemlerin orijinal fiyatlarıyla tutarlı. */
  original_total?: number
  summary?: OrderSummary
  created_at?: string
  items?: OrderItem[]
  shipping_address?: OrderAddress | null
  fulfillments?: Fulfillment[]
}

export interface OrderSummary {
  paid_total?: number
  refunded_total?: number
  current_order_total?: number
  original_order_total?: number
}

export interface MoneyAmount {
  id: string
  amount: number
  currency_code: string
}

export interface ProductVariant {
  id: string
  title?: string
  sku?: string | null
  barcode?: string | null
  manage_inventory?: boolean
  inventory_quantity?: number
  prices?: MoneyAmount[]
}

export interface Product {
  id: string
  title: string
  handle?: string
  status?: string
  thumbnail?: string | null
  created_at?: string
  variants?: ProductVariant[]
  description?: string | null
  weight?: number | null
  seller?: { id: string; name: string; handle: string } | null
}

export interface InventoryLevel {
  id: string
  location_id: string
  stocked_quantity: number
  reserved_quantity: number
}

export interface InventoryItem {
  id: string
  sku?: string | null
  location_levels?: InventoryLevel[]
}

export interface StockLocation {
  id: string
  name: string
}

export interface Customer {
  id: string
  email: string
  first_name?: string | null
  last_name?: string | null
  phone?: string | null
  created_at?: string
  orders?: Order[]
}


// ─── gobit core shapes (amounts in kuruş) ────────────────────────────

/** One line of a gobit order (GET /admin/v1/orders/{id} → items). */
export interface OrderLine {
  id: string
  variant_id?: string | null
  /** The variant's title; product_title carries the product's. */
  title: string
  product_title?: string | null
  quantity: number
  unit_price: number
  total?: number
}

/** A gobit order as the list and the detail return it. */
export interface OrderView {
  id: string
  display_id: number
  status: string
  email?: string
  currency_code: string
  subtotal?: number
  discount_total?: number
  tax_total?: number
  shipping_total?: number
  total: number
  placed_at?: string
  created_at: string
  customer_id?: string | null
  /** Detail only. */
  summary?: { paid_total: number; refunded_total: number; credited_total: number; outstanding: number }
  items?: OrderLine[]
  shipping_address?: OrderAddress | null
  shipping_methods?: { id: string; name: string; amount: number }[]
}

/** A gobit customer (GET /admin/v1/customers). */
export interface CustomerView {
  id: string
  email: string
  first_name: string
  last_name: string
  phone: string
  has_account: boolean
  created_at: string
  updated_at: string
}

/**
 * A search list of the backbone (ScanPage): `truncated` = the search stopped at
 * its limit before the oldest records, so older ones were not searched.
 */
export interface ScanPage<T> {
  items: T[]
  total: number
  truncated: boolean
}

/** A store an order was split to. */
export interface SellerRef {
  id: string
  name: string
  handle: string
}

/** An order row of GET /admin/v1/marketplace/orders. */
export interface OperatorOrder {
  id: string
  display_id: number
  status: string
  email: string
  customer_id: string | null
  customer_name: string | null
  shipping_name: string | null
  currency_code: string
  total: number
  payment_status: string
  fulfillment_status: string
  sellers: SellerRef[]
  placed_at?: string
  created_at: string
}

/** A customer row of GET /admin/v1/marketplace/customers. */
export interface OperatorCustomer {
  id: string
  email: string
  first_name: string
  last_name: string
  phone: string
  has_account: boolean
  created_at: string
}

/** How a product / sub-order travels: the platform's cargo or the seller's own vehicle. */
export type DeliveryMode = 'cargo' | 'seller'

/** One il a seller delivers to and its fee (kuruş). */
export interface DeliveryFee {
  province: string
  fee: number
}

/** GET /admin/v1/marketplace/sellers/{id}/delivery — the seller's own delivery. */
export interface SellerDelivery {
  active: boolean
  /** Teslim süresi (gün). */
  lead_days: number
  /** Kuruş; null = her zaman ücretli. */
  free_threshold: number | null
  fees: DeliveryFee[]
}

/** GET/PUT /admin/v1/marketplace/products/{id}/delivery-mode. `fees` is empty for "cargo". */
export interface ProductDelivery {
  mode: DeliveryMode
  seller_name?: string
  active: boolean
  lead_days?: number
  free_threshold: number | null
  fees: DeliveryFee[]
}

/** Delivery fields every sub-order (gobit `SellerOrder`) carries. */
export interface SellerOrderDelivery {
  delivery_mode?: DeliveryMode | ''
  /** İl the seller delivers to (only for delivery_mode "seller"). */
  delivery_province?: string
  /** The seller's "Teslim ettim". */
  delivery_claimed_at?: string | null
  /** The shopper's "Teslim almadım". */
  delivery_disputed_at?: string | null
  delivery_dispute_note?: string
  /** Non-empty when the parcel was booked through a carrier's API. */
  carrier_shipment_id?: string
}

// --- Ödeme hesabı (iyzico pazaryeri alt üye kaydı) ---

/** iyzico alt üye tipi: şahıs, şahıs şirketi, limited/anonim şirket. */
export type PaymentAccountType = 'PERSONAL' | 'PRIVATE_COMPANY' | 'LIMITED_OR_JOINT_STOCK_COMPANY'

/**
 * iyzico kaydının durumu: missing (doldurulmadı), pending (kaydedildi, iyzico'ya
 * henüz gönderilmedi), ready (iyzico alt üye anahtarı var), error (iyzico reddetti).
 */
export type PaymentAccountStatus = 'missing' | 'pending' | 'ready' | 'error'

/** Satıcının ödeme hesabı (gobit dtm.PaymentAccount); PUT'ta yalnız form alanları gönderilir. */
export interface PaymentAccount {
  type: PaymentAccountType | ''
  legal_company_title: string
  tax_office: string
  tax_number: string
  identity_number: string
  contact_name: string
  contact_surname: string
  iban: string
  gsm_number: string
  email: string
  address: string
  status: PaymentAccountStatus
  submerchant_key: string
  /** iyzico'nun ret mesajı (status = error). */
  error: string
  synced_at: string | null
}

/** Formun düzenlediği alanlar (durum alanları sunucunundur). */
export type PaymentAccountInput = Pick<
  PaymentAccount,
  | 'type'
  | 'legal_company_title'
  | 'tax_office'
  | 'tax_number'
  | 'identity_number'
  | 'contact_name'
  | 'contact_surname'
  | 'iban'
  | 'gsm_number'
  | 'email'
  | 'address'
>
