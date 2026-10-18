import { useMemo, useState } from 'react'
import { toReachableImageUrl } from '../../lib/image-url'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Package, Search, AlertTriangle, Store } from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import TruncatedNote from '../../components/ui/TruncatedNote'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api } from '../../lib/api'
import type { ScanPage, SellerRef } from '../../lib/types'
import { productStatus } from '../../lib/statusLabels'
import { formatMoney } from '../../lib/format'
import { fetchSellers } from './catalog'

const LIMIT = 20
/** Kritik stok uyarısının eşiği (satılabilir adet). */
const CRITICAL_STOCK = 10

// Ürünler pazaryerinin operatör listesinden gelir (GET /admin/v1/marketplace/products):
// satıcısı, onay durumu, taban fiyat aralığı, kampanya fiyatı ve satılabilir
// stok (tüm lokasyonlarda stok − rezerve) her satırda hazırdır. Satıcı seçilince
// yalnız o mağazanın ürünleri (en yeni 5.000) aranır; sınıra takılırsa `truncated`.

interface MoneyRange {
  currency_code: string
  min: number
  max: number
}

interface OperatorProduct {
  id: string
  title: string
  handle: string
  status: string
  thumbnail: string | null
  created_at: string
  /** null = platformun kendi ürünü. */
  seller: SellerRef | null
  /** Satıcı ürününün pazaryeri onay durumu. */
  moderation_status?: string
  price: MoneyRange | null
  /** Süren kampanyanın (indirimli fiyat listesi) fiyatı. */
  sale_price: MoneyRange | null
  /** Stok takipli varyantların satılabilir adedi toplamı; hiç takip yoksa null. */
  stock: number | null
  variants: {
    id: string
    title: string
    sku: string | null
    manage_inventory: boolean
    inventory_item_id?: string
    price: number | null
    sale_price: number | null
    stock: number | null
  }[]
}

function priceRange(r: MoneyRange | null): string {
  if (!r) return '-'
  return r.min === r.max
    ? formatMoney(r.min, r.currency_code)
    : `${formatMoney(r.min, r.currency_code)} – ${formatMoney(r.max, r.currency_code)}`
}

const STATUS_OPTIONS = [
  { value: '', label: 'Tüm Durumlar' },
  { value: 'published', label: 'Yayında' },
  { value: 'proposed', label: 'Önerildi' },
  { value: 'draft', label: 'Taslak' },
  { value: 'rejected', label: 'Reddedildi' },
]

export default function Products() {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounce(search)
  const [sellerFilter, setSellerFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [unpublishing, setUnpublishing] = useState<OperatorProduct | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['products', offset, debouncedSearch, sellerFilter, statusFilter],
    queryFn: () =>
      api.get<ScanPage<OperatorProduct>>('/admin/v1/marketplace/products', {
        limit: LIMIT,
        offset,
        q: debouncedSearch.trim() || undefined,
        seller_id: sellerFilter || undefined,
        status: statusFilter || undefined,
      }),
    placeholderData: keepPreviousData,
  })
  const products = useMemo(() => data?.items ?? [], [data])

  const { data: sellers } = useQuery({
    queryKey: ['catalog-sellers'],
    queryFn: fetchSellers,
    staleTime: 5 * 60_000,
  })

  // Satıcı ürünü onay kuyruğundan yayınlanır / reddedilir (gobit durumu ile
  // pazaryeri durumu birlikte değişir, satıcıya bildirim gider). Satıcısı
  // olmayan ürünün yalnız gobit durumu vardır.
  const statusMutation = useMutation({
    mutationFn: async ({ product, publish }: { product: OperatorProduct; publish: boolean }) => {
      if (product.seller) {
        await api.post(`/admin/v1/marketplace/product-approvals/${product.id}`, {
          action: publish ? 'publish' : 'reject',
          ...(publish ? {} : { reason: 'Ürün operatör tarafından yayından kaldırıldı.' }),
        })
      } else {
        await api.patch(`/admin/v1/products/${product.id}`, { status: publish ? 'published' : 'draft' })
      }
    },
    onSuccess: () => {
      notify('Ürün durumu güncellendi.')
      setUnpublishing(null)
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['product-approvals'] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  return (
    <>
      <Header
        title="Ürünler"
        subtitle="Tüm satıcıların kataloğunu izleyin ve moderasyon yapın"
      />
      <div style={{ padding: '24px' }}>
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: 220 }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Ürün ara..."
              className="header__search-input"
              style={{ width: '100%' }}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setOffset(0)
              }}
            />
          </div>
          <select
            value={sellerFilter}
            onChange={(e) => {
              setSellerFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: 180 }}
          >
            <option value="">Tüm Satıcılar</option>
            {(sellers ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: 160 }}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <TruncatedNote show={data?.truncated} />

        {isLoading ? (
          <LoadingState label="Ürünler yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : products.length === 0 ? (
          <EmptyState
            icon={<Package size={26} />}
            title="Ürün bulunamadı"
            description={
              debouncedSearch || sellerFilter || statusFilter
                ? 'Arama/filtre kriterlerinize uygun ürün yok.'
                : 'Henüz ürün eklenmemiş.'
            }
          />
        ) : (
          <>
            <div
              className="table-container"
              style={{ opacity: isFetching ? 0.6 : 1, transition: 'opacity 0.15s' }}
            >
              <table>
                <thead>
                  <tr>
                    <th>Ürün</th>
                    <th>Satıcı</th>
                    <th>Durum</th>
                    <th>Varyant</th>
                    <th>Fiyat</th>
                    <th>Stok</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => {
                    const status = p.moderation_status || p.status
                    const isPublished = status === 'published'
                    const stock = p.stock
                    const threshold = CRITICAL_STOCK
                    return (
                      <tr key={p.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            {p.thumbnail ? (
                              <img
                                src={toReachableImageUrl(p.thumbnail)}
                                alt={p.title}
                                style={{ width: 40, height: 40, borderRadius: 'var(--radius-sm)', objectFit: 'cover', border: '1px solid var(--border-primary)' }}
                              />
                            ) : (
                              <div style={{ width: 40, height: 40, borderRadius: 'var(--radius-sm)', background: 'var(--bg-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <Package size={16} style={{ color: 'var(--text-tertiary)' }} />
                              </div>
                            )}
                            <div>
                              <div>{p.title}</div>
                              <div className="muted" style={{ fontSize: '0.76rem' }}>{p.handle}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          {p.seller ? (
                            <Link
                              to={`/sellers/${p.seller.id}`}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.875rem' }}
                            >
                              <Store size={13} className="muted" /> {p.seller.name || 'Satıcı'}
                            </Link>
                          ) : (
                            <span className="muted">Platform</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Badge status={productStatus(status)} />
                            <button
                              className={`status-toggle-btn ${isPublished ? 'status-toggle-btn--active' : ''}`}
                              title={isPublished ? 'Yayından kaldır' : 'Yayınla'}
                              disabled={statusMutation.isPending}
                              onClick={() => {
                                if (isPublished) setUnpublishing(p)
                                else statusMutation.mutate({ product: p, publish: true })
                              }}
                            >
                              <span className="status-toggle-slider"></span>
                            </button>
                          </div>
                        </td>
                        <td className="muted">{p.variants.length}</td>
                        <td className="nowrap">
                          {p.sale_price ? (
                            <>
                              <div style={{ fontWeight: 600, color: 'var(--accent-danger)' }} title="Kampanya fiyatı">
                                {priceRange(p.sale_price)}
                              </div>
                              <div className="muted" style={{ fontSize: '0.76rem', textDecoration: 'line-through' }}>
                                {priceRange(p.price)}
                              </div>
                            </>
                          ) : (
                            priceRange(p.price)
                          )}
                        </td>
                        <td>
                          {stock === null ? (
                            <span className="muted" title="Stok bilgisi yok">—</span>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontWeight: 600 }}>{stock}</span>
                              {stock <= threshold && (
                                <span
                                  className="badge badge--danger"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    fontSize: '0.72rem',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    fontWeight: 600
                                  }}
                                  title={`Kritik Stok Limiti: ${threshold}`}
                                >
                                  <AlertTriangle size={11} /> Kritik
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination offset={offset} limit={LIMIT} count={data?.total ?? 0} onChange={setOffset} />
          </>
        )}
      </div>

      {unpublishing && (
        <ConfirmDialog
          title="Yayından kaldır"
          message={
            unpublishing.seller
              ? `"${unpublishing.title}" satıştan kaldırılacak ve reddedildi olarak işaretlenecek; satıcıya bildirim gider. Satıcı ürünü düzenlediğinde ürün yeniden onay kuyruğuna düşer.`
              : `"${unpublishing.title}" taslağa alınacak ve satıştan kalkacak.`
          }
          confirmLabel="Yayından Kaldır"
          danger
          loading={statusMutation.isPending}
          onConfirm={() => statusMutation.mutate({ product: unpublishing, publish: false })}
          onCancel={() => setUnpublishing(null)}
        />
      )}
    </>
  )
}
