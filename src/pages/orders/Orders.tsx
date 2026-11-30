import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { ShoppingCart, Eye, Search } from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import TruncatedNote from '../../components/ui/TruncatedNote'
import { useDebounce } from '../../lib/useDebounce'
import { api } from '../../lib/api'
import type { OperatorOrder, ScanPage } from '../../lib/types'
import { orderStatus, paymentStatus, fulfillmentStatus } from '../../lib/statusLabels'
import { formatMoney, formatDate } from '../../lib/format'
import OrderDetail from './OrderDetail'

const LIMIT = 20

const STATUS_OPTIONS = [
  { value: '', label: 'Tüm Durumlar' },
  { value: 'pending', label: 'Beklemede' },
  { value: 'completed', label: 'Tamamlandı' },
  { value: 'canceled', label: 'İptal Edildi' },
  { value: 'archived', label: 'Arşivlendi' },
]

// Siparişler pazaryerinin operatör listesinden gelir (en yeni önce): ödeme ve
// kargo durumu, mağazalar ve arama (sipariş no, e-posta, ad, telefon) dahil.
// Arama en yeni 10.000 siparişi tarar; sınıra takılırsa `truncated` gelir.
//
// Bildirim zili siparişe `?q=#1234&open=1` ile gelir: arama kutusu bu numarayla
// dolar ve `open=1` ise numarası tam eşleşen sipariş bir kez kendiliğinden açılır.
export default function Orders() {
  const [searchParams] = useSearchParams()
  const urlQ = searchParams.get('q') ?? ''
  const wantOpen = searchParams.get('open') === '1'
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState(urlQ)
  const [seenUrlQ, setSeenUrlQ] = useState(urlQ)
  // `open=1` isteğinin hangi arama için yerine getirildiği (bir kez açılır).
  const [openedFor, setOpenedFor] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Sayfa açıkken zilden yeni bir sipariş gelirse (aynı rota, yeni ?q=) aramayı ona çevir.
  if (urlQ !== seenUrlQ) {
    setSeenUrlQ(urlQ)
    setSearch(urlQ)
    setOffset(0)
    setOpenedFor(null)
  }

  const debouncedSearch = useDebounce(search)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['orders', offset, debouncedSearch, statusFilter],
    queryFn: () =>
      api.get<ScanPage<OperatorOrder>>('/admin/v1/marketplace/orders', {
        limit: LIMIT,
        offset,
        q: debouncedSearch.trim() || undefined,
        status: statusFilter || undefined,
      }),
    placeholderData: keepPreviousData,
  })

  const orders = data?.items ?? []

  // `open=1`: aranan numaranın sonucu gelince, numarası tam eşleşen siparişi bir kez aç.
  if (wantOpen && urlQ && openedFor !== urlQ && data && !isFetching && debouncedSearch === urlQ) {
    setOpenedFor(urlQ)
    const no = Number(urlQ.replace('#', '').trim())
    const hit = orders.find((o) => o.display_id === no)
    if (hit) setSelectedId(hit.id)
  }

  return (
    <>
      <Header title="Siparişler" subtitle="Tüm siparişleri izleyin; iade ve iptal işlemlerini yürütün (kargolama satıcı panelinde)" />
      <div style={{ padding: '24px' }}>
        {/* Toolbar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: 220 }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Sipariş no, e-posta, ad veya telefon ile ara..."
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
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: 180 }}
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
          <LoadingState label="Siparişler yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<ShoppingCart size={26} />}
            title="Sipariş bulunamadı"
            description={
              debouncedSearch || statusFilter
                ? 'Arama/filtre kriterlerinize uygun sipariş yok.'
                : 'Henüz hiç sipariş oluşturulmamış.'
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
                    <th>Sipariş</th>
                    <th>Müşteri</th>
                    <th>Mağaza</th>
                    <th>Tutar</th>
                    <th>Ödeme</th>
                    <th>Kargo</th>
                    <th>Tarih</th>
                    <th style={{ textAlign: 'right' }}>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="nowrap">
                        <strong>#{o.display_id}</strong>
                        <div style={{ marginTop: 4 }}>
                          <Badge status={orderStatus(o.status)} />
                        </div>
                      </td>
                      <td>
                        <div>{o.shipping_name || o.customer_name || <span className="muted">—</span>}</div>
                        <div className="muted" style={{ fontSize: '0.78rem' }}>
                          {o.email}
                          {!o.customer_id && ' · misafir'}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.85rem' }}>
                        {o.sellers.length > 0 ? o.sellers.map((s) => s.name).join(', ') : <span className="muted">—</span>}
                      </td>
                      <td className="nowrap">{formatMoney(o.total, o.currency_code)}</td>
                      <td>
                        <Badge status={paymentStatus(o.payment_status)} />
                      </td>
                      <td>
                        <Badge status={fulfillmentStatus(o.fulfillment_status)} />
                      </td>
                      <td className="nowrap muted" style={{ fontSize: '0.8rem' }}>
                        {formatDate(o.placed_at ?? o.created_at)}
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          <button className="btn btn--secondary btn--sm" onClick={() => setSelectedId(o.id)}>
                            <Eye size={15} /> Detay
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination offset={offset} limit={LIMIT} count={data?.total ?? 0} onChange={setOffset} />
          </>
        )}
      </div>

      {selectedId && <OrderDetail orderId={selectedId} onClose={() => setSelectedId(null)} />}
    </>
  )
}
