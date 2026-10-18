import { useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { History, Search } from 'lucide-react'
import Header from '../../components/layout/Header'
import Pagination from '../../components/ui/Pagination'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { useDebounce } from '../../lib/useDebounce'
import { api } from '../../lib/api'
import { formatDate } from '../../lib/format'

const LIMIT = 25

// gobit'in birleşik stok defteri (operator-API §7). Satır ürün adını taşır;
// pazaryerinin stok düzeltme ucundan (stock-adjustments) yapılan düzeltme ve
// sayımlarda not ve işlemi yapanın adı da gelir. Diğer satırlarda (satış, iade,
// transfer…) bu alanlar yoktur; transferlerin gerekçesi transfer kaydında durur.
interface Movement {
  id: string
  inventory_item_id: string
  location_id: string
  location_name?: string | null
  reason: string
  from_admin_request: boolean
  reservation_id?: string | null
  reference?: string | null
  delta: number
  stocked_after: number
  created_at: string
  variant_id?: string | null
  sku?: string | null
  product_id?: string | null
  seller_id?: string | null
  product_title?: string | null
  /** Yalnız stock-adjustments ile yapılan düzeltme/sayım satırlarında. */
  note?: string
  actor_id?: string
  actor_name?: string
  adjustment_id?: string
}

interface Resp {
  items: Movement[]
  // Her defter sonuna kadar okunamadıysa null: o zaman has_more ile sayfalanır.
  total: number | null
  has_more: boolean
  truncated: boolean
  limit: number
  offset: number
}

const TYPE_META: Record<string, { label: string; color: string }> = {
  sale: { label: 'Satış', color: '#dc2626' },
  return_restock: { label: 'İade', color: '#16a34a' },
  adjustment: { label: 'Düzeltme / Transfer', color: '#F08C1A' },
  stock_count: { label: 'Sayım', color: '#7c3aed' },
  cancellation: { label: 'İptal', color: '#0891b2' },
  replacement: { label: 'Değişim', color: '#d97706' },
  supplier_receipt: { label: 'Tedarik Girişi', color: '#64748b' },
}

// Defter en çok ilk 1000 satıra kadar sayfalanabilir (offset + limit ≤ 1000).
const MAX_WINDOW = 1000

const TYPE_OPTIONS = [
  { value: '', label: 'Tüm türler' },
  ...Object.entries(TYPE_META).map(([value, m]) => ({ value, label: m.label })),
]

export default function StockMovements() {
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const debounced = useDebounce(search)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['stock-movements', offset, debounced, type],
    queryFn: () =>
      api.get<Resp>('/admin/v1/marketplace/stock-movements', {
        limit: LIMIT,
        offset,
        q: debounced || undefined,
        reason: type || undefined,
      }),
    placeholderData: keepPreviousData,
  })

  const movements = data?.items ?? []
  // Kesin toplam yoksa bir sonraki sayfanın varlığını sayıya katarak sayfalayıcıyı besle.
  const count = Math.min(
    data?.total ?? (data ? offset + movements.length + (data.has_more ? 1 : 0) : 0),
    MAX_WINDOW
  )

  return (
    <>
      <Header title="Stok Geçmişi" subtitle="Tüm stok hareketleri: satış, iade, manuel düzeltme, transfer ve sayım" />
      <div style={{ padding: 24 }}>
        <div className="card" style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="header__search" style={{ width: 280 }}>
            <Search size={14} />
            <input
              type="text"
              placeholder="Ürün adı veya SKU ara..."
              className="header__search-input"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setOffset(0) }}
            />
          </div>
          <select value={type} onChange={(e) => { setType(e.target.value); setOffset(0) }} style={{ minWidth: 160 }}>
            {TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>

        {data?.truncated && (
          <div className="card muted" style={{ marginBottom: 12, fontSize: '0.82rem' }}>
            Eşleşen kalem sayısı tek seferde okunabilecek sınırı aşıyor; liste eksik olabilir. Aramayı daraltın.
          </div>
        )}

        {isLoading ? (
          <LoadingState label="Hareketler yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : movements.length === 0 ? (
          <EmptyState
            icon={<History size={26} />}
            title="Stok hareketi yok"
            description="Bu filtreye uyan stok hareketi yok. Satış, iade, düzeltme, transfer ve sayımlar burada listelenir."
          />
        ) : (
          <>
            <div className="table-container" style={{ opacity: isFetching ? 0.6 : 1, transition: 'opacity 0.15s' }}>
              <table>
                <thead>
                  <tr>
                    <th>Tarih</th>
                    <th>Tür</th>
                    <th>Ürün / SKU</th>
                    <th>Lokasyon</th>
                    <th style={{ textAlign: 'center' }}>Değişim</th>
                    <th style={{ textAlign: 'center' }}>Sonraki</th>
                    <th>Kaynak</th>
                    <th>İşlemi yapan</th>
                    <th>Not</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((m) => {
                    const meta = TYPE_META[m.reason] ?? { label: m.reason, color: '#64748b' }
                    const up = m.delta > 0
                    return (
                      <tr key={m.id}>
                        <td className="nowrap muted" style={{ fontSize: '0.8rem' }}>{formatDate(m.created_at)}</td>
                        <td>
                          <span className="badge" style={{ background: `${meta.color}22`, color: meta.color, fontWeight: 600 }}>
                            {meta.label}
                          </span>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.875rem' }}>{m.product_title || '—'}</div>
                          <div className="muted" style={{ fontSize: '0.74rem' }}>{m.sku ?? m.inventory_item_id}</div>
                        </td>
                        <td className="muted" style={{ fontSize: '0.82rem' }}>{m.location_name ?? '—'}</td>
                        <td style={{ textAlign: 'center', fontWeight: 700, color: up ? 'var(--success,#16a34a)' : 'var(--danger,#dc2626)' }}>
                          {up ? '+' : ''}{m.delta}
                        </td>
                        <td style={{ textAlign: 'center' }}>{m.stocked_after}</td>
                        <td className="muted" style={{ fontSize: '0.78rem' }}>
                          {m.from_admin_request ? 'Panel' : 'Sistem'}
                          {m.reference && <div style={{ fontSize: '0.72rem' }}>{m.reference}</div>}
                        </td>
                        <td className="muted" style={{ fontSize: '0.8rem' }}>{m.actor_name || '—'}</td>
                        <td style={{ fontSize: '0.8rem', maxWidth: 260, wordBreak: 'break-word' }}>
                          {m.note || <span className="muted">—</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination offset={offset} limit={LIMIT} count={count} onChange={setOffset} />
          </>
        )}
      </div>
    </>
  )
}
