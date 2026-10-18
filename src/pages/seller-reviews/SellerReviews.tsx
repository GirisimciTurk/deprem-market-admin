import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Star, Search, Check, EyeOff, Ban, Store, User, Calendar } from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api, type Page } from '../../lib/api'
import { sellerReviewStatus } from '../../lib/statusLabels'

const LIMIT = 20

// Satıcı değerlendirmesi doğrulanmış siparişten yazılır ve doğrudan yayına
// girer; operatör gizler, geri yayınlar ya da reddeder. Ret kesindir: kayıt
// kanıt olarak kalır, vitrinden ve satıcı puanından çıkar (silmenin karşılığı).

type ReviewStatus = 'published' | 'hidden' | 'rejected'

/** A seller review (GET /admin/v1/marketplace/reviews). */
interface SellerReview {
  id: string
  seller_id: string
  order_id: string
  author_name: string
  rating: number
  body: string
  status: ReviewStatus
  created_at: string
  seller: { id: string; name: string; handle: string } | null
}

export default function SellerReviews() {
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [rejectTarget, setRejectTarget] = useState<SellerReview | null>(null)
  const debounced = useDebounce(search)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['seller-reviews', offset, debounced, statusFilter],
    queryFn: () =>
      api.get<Page<SellerReview>>('/admin/v1/marketplace/reviews', {
        limit: LIMIT,
        offset,
        q: debounced.trim() || undefined,
        status: statusFilter || undefined,
      }),
    placeholderData: keepPreviousData,
  })

  const reviews = data?.items ?? []

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReviewStatus }) =>
      api.post(`/admin/v1/marketplace/reviews/${id}/status`, { status }),
    onSuccess: (_r, vars) => {
      notify(
        vars.status === 'published'
          ? 'Değerlendirme yayınlandı.'
          : vars.status === 'hidden'
          ? 'Değerlendirme gizlendi.'
          : 'Değerlendirme reddedildi.'
      )
      setRejectTarget(null)
      queryClient.invalidateQueries({ queryKey: ['seller-reviews'] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const renderStars = (rating: number) => {
    return Array.from({ length: 5 }).map((_, i) => (
      <Star
        key={i}
        size={14}
        style={{
          fill: i < rating ? 'var(--accent-warning)' : 'none',
          color: i < rating ? 'var(--accent-warning)' : 'var(--text-tertiary)',
          marginRight: '2px',
        }}
      />
    ))
  }

  return (
    <>
      <Header title="Satıcı Değerlendirmeleri" subtitle="Satıcılara yapılan değerlendirmeleri moderasyon edin" />

      <div style={{ padding: '24px' }}>
        {/* Filter bar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: '220px' }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Yazan veya yorum içeriği ara..."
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
            style={{ width: 'auto', minWidth: '160px' }}
          >
            <option value="">Tüm Durumlar</option>
            <option value="published">Yayında Olanlar</option>
            <option value="hidden">Gizlenenler</option>
            <option value="rejected">Reddedilenler</option>
          </select>
        </div>

        {/* Content list */}
        {isLoading ? (
          <LoadingState />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : reviews.length === 0 ? (
          <EmptyState
            icon={<Star size={26} />}
            title="Değerlendirme bulunamadı"
            description={debounced || statusFilter ? 'Filtreye uygun değerlendirme yok.' : 'Henüz hiç satıcı değerlendirmesi yapılmamış.'}
          />
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th style={{ width: '220px' }}>Satıcı</th>
                    <th style={{ width: '150px' }}>Müşteri</th>
                    <th style={{ width: '120px' }}>Puan</th>
                    <th>Yorum</th>
                    <th style={{ width: '120px' }}>Durum</th>
                    <th style={{ width: '140px' }}>Tarih</th>
                    <th style={{ width: '140px', textAlign: 'right' }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {reviews.map((review) => (
                    <tr key={review.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '0.85rem' }}>
                          <Store size={14} className="muted" /> {review.seller?.name ?? '—'}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 500 }}>
                          <User size={13} className="muted" /> {review.author_name || '—'}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center' }}>
                          {renderStars(review.rating)}
                        </div>
                      </td>
                      <td>
                        <p style={{
                          fontSize: '0.85rem',
                          lineHeight: '1.5',
                          color: review.status === 'rejected' ? 'var(--accent-danger)' : 'var(--text-primary)',
                          textDecoration: review.status === 'rejected' ? 'line-through' : 'none',
                          maxWidth: '400px',
                          wordBreak: 'break-word',
                        }}>
                          {review.body}
                        </p>
                      </td>
                      <td>
                        <Badge status={sellerReviewStatus(review.status)} />
                      </td>
                      <td className="muted" style={{ fontSize: '0.82rem' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Calendar size={13} /> {new Date(review.created_at).toLocaleDateString('tr-TR')}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          {review.status === 'hidden' && (
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              style={{ color: 'var(--accent-success)' }}
                              title="Yeniden Yayınla"
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate({ id: review.id, status: 'published' })}
                            >
                              <Check size={14} />
                            </button>
                          )}
                          {review.status === 'published' && (
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              style={{ color: 'var(--accent-warning)' }}
                              title="Gizle"
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate({ id: review.id, status: 'hidden' })}
                            >
                              <EyeOff size={14} />
                            </button>
                          )}
                          {review.status !== 'rejected' && (
                            <button
                              className="btn btn--danger btn--icon btn--sm"
                              title="Reddet (kesin)"
                              disabled={statusMutation.isPending}
                              onClick={() => setRejectTarget(review)}
                            >
                              <Ban size={14} />
                            </button>
                          )}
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

      {rejectTarget && (
        <ConfirmDialog
          title="Değerlendirmeyi Reddet"
          message="Değerlendirme vitrinden ve satıcı puanından kalıcı olarak çıkar; kayıt kanıt olarak saklanır. Ret kesindir, sonradan yayınlanamaz."
          confirmLabel="Reddet"
          danger
          loading={statusMutation.isPending}
          onConfirm={() => statusMutation.mutate({ id: rejectTarget.id, status: 'rejected' })}
          onCancel={() => setRejectTarget(null)}
        />
      )}
    </>
  )
}
