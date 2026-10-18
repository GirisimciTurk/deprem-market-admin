import { formatMoney } from '../../lib/format'

// Bir kupon pazaryerinin promosyon ucundan (gobit'in panel yüzeyi) bütün
// okunur: satır + indirim (application_method) + kurallar + son kullanımlar.

export interface ApplicationMethod {
  type: 'percentage' | 'fixed'
  target_type: 'items' | 'shipping_methods' | 'order'
  allocation: 'each' | 'across'
  /** Yüzdede baz puan (1500 = %15), sabit tutarda kuruş. */
  value: number
  max_quantity: number | null
  buy_quantity: number | null
  apply_to_quantity: number | null
  currency_code: string
}

export interface PromotionRule {
  id: string
  type: 'context' | 'target' | 'buy'
  attribute: string
  operator: string
  values: string[]
}

export interface PromotionUse {
  reference: string
  amount: number
  currency_code: string
  created_at: string
  released_at: string | null
}

/** GET /admin/v1/marketplace/promotions(/{id}). */
export interface Promotion {
  id: string
  code: string
  is_automatic: boolean
  type: 'standard' | 'buyget'
  status: 'draft' | 'active' | 'inactive'
  usage_count: number
  usage_limit: number | null
  created_at: string
  campaign_id: string | null
  campaign: { id: string; name: string } | null
  /** null = kupon indirim vermiyor. */
  application_method: ApplicationMethod | null
  rules: PromotionRule[]
  latest_uses: PromotionUse[]
}

const TARGET_LABEL: Record<string, string> = {
  order: 'sipariş toplamı',
  items: 'ürünler',
  shipping_methods: 'kargo',
}

export const targetLabel = (t: string) => TARGET_LABEL[t] ?? t

/** İndirimi okunur metne çevirir: "%15" / "100,00 ₺". */
export function discountLabel(am: ApplicationMethod | null): string | null {
  if (!am) return null
  if (am.type === 'percentage') return `%${(am.value / 100).toLocaleString('tr-TR')}`
  return formatMoney(am.value, am.currency_code || 'TRY')
}

export const RULE_TYPE_LABEL: Record<string, string> = {
  context: 'Sepet bağlamı',
  target: 'İndirimli satırlar',
  buy: 'Alım koşulu',
}

export const OPERATOR_LABEL: Record<string, string> = {
  eq: 'eşittir',
  ne: 'eşit değil',
  in: 'şunlardan biri',
  nin: 'şunlardan hiçbiri',
  any_in: 'herhangi biri (liste)',
  gt: 'büyüktür',
  gte: 'büyük veya eşit',
  lt: 'küçüktür',
  lte: 'küçük veya eşit',
}

/** Kural türüne göre önerilen alanlar (serbest yazılabilir). */
export const ATTRIBUTE_SUGGESTIONS: Record<string, string[]> = {
  context: ['customer_group_id', 'customer_id', 'region_id', 'currency_code'],
  target: ['product_id', 'variant_id', 'category_ids', 'tag_ids'],
  buy: ['product_id', 'variant_id', 'category_ids', 'tag_ids'],
}
