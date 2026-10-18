// Katalog sayfalarının (ürünler, onaylar, kategoriler, envanter) ortak gobit
// çağrıları ve tipleri. Uçlar: gobit çekirdeği /admin/v1/... (ürün, fiyat,
// envanter, yükleme) ve pazaryeri /admin/v1/marketplace/... (satıcı ürünü).
import { api, type RequestOptions } from '../../lib/api'

// --- gobit çekirdeği: ürün --------------------------------------------------

export interface GobitOptionValue {
  id: string
  option_id: string
  value: string
  rank?: number
  option_title?: string
}

export interface GobitOption {
  id: string
  title: string
  rank?: number
  values?: { id: string; value: string; rank?: number }[]
}

export interface GobitVariant {
  id: string
  product_id: string
  title: string
  sku?: string | null
  barcode?: string | null
  manage_inventory?: boolean
  allow_backorder?: boolean
  weight?: number | null
  rank?: number
  metadata?: Record<string, unknown> | null
  option_values?: GobitOptionValue[]
}

export interface GobitImage {
  id: string
  url: string
  rank: number
  alt_text?: string
}

export interface GobitProduct {
  id: string
  handle: string
  title: string
  subtitle?: string | null
  description?: string | null
  thumbnail?: string | null
  status: string
  material?: string | null
  origin_country?: string | null
  weight?: number | null
  length?: number | null
  width?: number | null
  height?: number | null
  metadata?: Record<string, unknown> | null
  created_at?: string
  updated_at?: string
  version?: number
  variants?: GobitVariant[]
  options?: GobitOption[]
  images?: GobitImage[]
  categories?: { id: string; name: string }[]
}

export interface Category {
  id: string
  name: string
  handle: string
  description?: string | null
  parent_id?: string | null
  is_active: boolean
  is_internal?: boolean
  rank: number
}

export interface StockLocation {
  id: string
  name: string
}

export interface InventoryItem {
  id: string
  sku?: string | null
  title?: string | null
}

export interface InventoryLevel {
  id: string
  inventory_item_id: string
  location_id: string
  stocked_quantity: number
  reserved_quantity: number
  available_quantity: number
}

// --- pazaryeri: satıcı ürünü (katalog-API §3) --------------------------------

export interface SellerVariant {
  id: string
  title: string
  sku?: string | null
  price: number | null
  barcode?: string | null
  stock: number | null
  original_price?: number | null
  options?: Record<string, string>
}

export interface Rejection {
  reason?: string | null
  at?: string | null
}

/** Satıcı ürünü; `status` moderasyon durumudur (draft|proposed|published|rejected). */
export interface SellerProduct {
  id: string
  handle: string
  title: string
  status: string
  catalog_status?: string
  thumbnail?: string | null
  variants: SellerVariant[]
  rejection?: Rejection | null
  last_rejection?: Rejection | null
  submitted_at?: string | null
  created_at?: string
}

export interface SellerRef {
  id: string
  name: string
  handle: string
}

// --- yardımcılar --------------------------------------------------------------

const PAGE = 100

/** gobit çekirdeği listesini (limit en çok 100) sonuna kadar sayfalayarak okur. */
export async function fetchAll<T>(path: string, params: Record<string, string | number | boolean> = {}, cap = 1000): Promise<T[]> {
  const out: T[] = []
  for (let offset = 0; offset < cap; offset += PAGE) {
    const page = await api.list<T>(path, { ...params, limit: PAGE, offset })
    out.push(...page.items)
    if (page.items.length < PAGE || out.length >= page.count) break
  }
  return out
}

export const fetchAllCategories = () => fetchAll<Category>('/admin/v1/product-categories')

export const fetchStockLocations = () =>
  api.list<StockLocation>('/admin/v1/stock-locations', { limit: PAGE }).then((r) => r.items)

/**
 * Görselleri tek tek pazaryerinin operatör yükleme ucuna gönderir
 * (POST /admin/v1/marketplace/uploads, alan "file", en çok 8 MB; JPEG/PNG/GIF
 * WebP'ye çevrilir) ve adreslerini SUNUCUNUN VERDİĞİ GİBİ döner (yerelde
 * göreli "/files/…", üretimde mutlak): kayda bu biçim yazılır, ekranda
 * toReachableImageUrl ile gösterilir.
 */
export async function uploadImages(files: FileList | File[]): Promise<string[]> {
  const urls: string[] = []
  for (const file of Array.from(files)) {
    const form = new FormData()
    form.append('file', file)
    const up = await api.upload<{ id: string; url: string }>('/admin/v1/marketplace/uploads', form)
    if (up?.url) urls.push(up.url)
  }
  return urls
}

export interface VariantLinks {
  price_set_id?: string | null
  inventory_item_id?: string | null
}

export const variantLinks = (variantId: string) => api.get<VariantLinks>(`/admin/v1/variants/${variantId}/links`)

interface PriceRow {
  price_list_id: string | null
  currency_code: string
  amount: number
  min_quantity: number
  max_quantity: number | null
  rules: { attribute: string; operator: string; values: string[] }[]
}

const isBaseTry = (p: PriceRow) =>
  p.price_list_id == null && p.currency_code.toLowerCase() === 'try' && (p.rules ?? []).length === 0

/** Fiyat setinin taban TRY fiyatı (kuruş); kampanya listelerinin fiyatları sayılmaz. */
export async function readBasePrice(priceSetId: string): Promise<number | undefined> {
  const rows = await api.get<PriceRow[]>(`/admin/v1/price-sets/${priceSetId}/prices`)
  return (rows ?? []).find(isBaseTry)?.amount
}

/**
 * Varyantın taban TRY fiyatını yazar. Set yoksa açar ve varyanta bağlar; varsa
 * setin diğer fiyatlarını (kampanya listeleri, kurallı fiyatlar) koruyarak
 * yalnız taban satırı değiştirir — gobit fiyatları bütün olarak yazar.
 */
export async function writeBasePrice(variantId: string, priceSetId: string | null | undefined, amount: number): Promise<void> {
  const base = { currency_code: 'try', amount, min_quantity: 1, max_quantity: null, price_list_id: null, rules: [] }
  if (!priceSetId) {
    const set = await api.post<{ id: string }>('/admin/v1/price-sets', { prices: [base] })
    await api.put(`/admin/v1/variants/${variantId}/price-set`, { price_set_id: set.id })
    return
  }
  const rows = (await api.get<PriceRow[]>(`/admin/v1/price-sets/${priceSetId}/prices`)) ?? []
  const kept = rows.filter((p) => !isBaseTry(p)).map((p) => ({
    currency_code: p.currency_code,
    amount: p.amount,
    min_quantity: p.min_quantity,
    max_quantity: p.max_quantity,
    price_list_id: p.price_list_id,
    rules: (p.rules ?? []).map((r) => ({ attribute: r.attribute, operator: r.operator, values: r.values })),
  }))
  await api.post(`/admin/v1/price-sets/${priceSetId}/prices`, { prices: [...kept, base] })
}

export const itemLevels = (itemId: string) => api.get<InventoryLevel[]>(`/admin/v1/inventory-items/${itemId}/levels`)

/** Lokasyondaki fiziksel adedi mutlak yazar (seviye yoksa açılır; defterde sayım olarak geçer). */
export const setStock = (itemId: string, locationId: string, stockedQuantity: number) =>
  api.post<InventoryLevel>(`/admin/v1/inventory-items/${itemId}/levels`, {
    location_id: locationId,
    stocked_quantity: stockedQuantity,
  })

// --- pazaryeri: notlu stok düzeltme / sayım (listeler-API §7) ---------------

export interface StockAdjustmentBody {
  inventory_item_id: string
  location_id: string
  /** Fark (≠0): gobit'in adjust'ı, defterde "düzeltme". */
  delta?: number
  /** Sayılan adet (≥0): mutlak yazılır, defterde "sayım". `delta` ile birlikte gönderilmez. */
  counted_quantity?: number
  note?: string
}

export interface StockAdjustment {
  id: string
  inventory_item_id: string
  location_id: string
  kind: 'adjustment' | 'count'
  delta: number
  stocked_before: number
  stocked_after: number
  note: string
  actor_id: string
  actor_name: string
  movement_id: string | null
  created_at: string
}

/** Notlu düzeltme/sayım; işlemi yapan operatörün adı kayda geçer. Idempotency-Key ile gönderin. */
export const postStockAdjustment = (body: StockAdjustmentBody, opts?: RequestOptions) =>
  api.post<{ adjustment: StockAdjustment; level: InventoryLevel }>(
    '/admin/v1/marketplace/stock-adjustments',
    body,
    opts
  )

/** Varyanta envanter kalemi açıp bağlar ve kalemin kimliğini döner. */
export async function createInventoryFor(variantId: string, sku: string, title: string): Promise<string> {
  const item = await api.post<{ id: string }>('/admin/v1/inventory-items', { sku, title })
  await api.put(`/admin/v1/variants/${variantId}/inventory-item`, { inventory_item_id: item.id })
  return item.id
}

/** Sınırlı eşzamanlılıkla eşler (onlarca seviye okumasını sunucuya bir anda yığmamak için). */
export async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/** Pazaryeri satıcı listesi (çıplak dizi; ileride sayfalı gelirse items okunur). */
export async function fetchSellers(): Promise<SellerRef[]> {
  const r = await api.get<SellerRef[] | { items: SellerRef[] }>('/admin/v1/marketplace/sellers', { limit: PAGE })
  return Array.isArray(r) ? r : (r?.items ?? [])
}
