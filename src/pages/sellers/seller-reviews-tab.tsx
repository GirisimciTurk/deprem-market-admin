import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { MessageSquare, Eye, EyeOff, Ban } from 'lucide-react'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api, type Page } from '../../lib/api'
import type { StatusMeta } from '../../lib/statusLabels'
import type { SellerReviewRow } from './seller-detail-types'

const REVIEW_LIMIT = 20

function reviewBadge(status: string): StatusMeta {
  if (status === 'published') return { label: 'Yayında', variant: 'success' }
  if (status === 'rejected') return { label: 'Reddedildi', variant: 'danger' }
  return { label: 'Gizli', variant: 'warning' }
}

export function ReviewsTab({ sellerId }: { sellerId: string }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [statusFilter, setStatusFilter] = useState('')
  const [rejecting, setRejecting] = useState<SellerReviewRow | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['seller-reviews-detail', sellerId, statusFilter, offset],
    queryFn: () => api.get<Page<SellerReviewRow>>('/admin/v1/marketplace/reviews', {
      seller_id: sellerId, status: statusFilter || undefined, limit: REVIEW_LIMIT, offset,
    }),
    placeholderData: keepPreviousData,
  })
  const reviews = data?.items ?? []

  const statusM = useMutation({
    mutationFn: ({ rid, status }: { rid: string; status: SellerReviewRow['status'] }) =>
      api.post(`/admin/v1/marketplace/reviews/${rid}/status`, { status }),
    onSuccess: (_r, vars) => {
      notify(vars.status === 'published' ? 'Değerlendirme yayına alındı.'
        : vars.status === 'hidden' ? 'Değerlendirme gizlendi.' : 'Değerlendirme reddedildi.')
      setRejecting(null)
      qc.invalidateQueries({ queryKey: ['seller-reviews-detail', sellerId] })
      qc.invalidateQueries({ queryKey: ['seller-reviews'] })
      qc.invalidateQueries({ queryKey: ['seller-performance', sellerId] })
    },
    onError: (e: Error) => {
      setRejecting(null)
      notify(e.message, 'error')
    },
  })

  return (
    <div>
      <div style={{ marginBottom: '16px' }}>
        <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setOffset(0) }} style={{ width: 'auto', minWidth: 180 }}>
          <option value="">Tüm Durumlar</option>
          <option value="published">Yayında</option>
          <option value="hidden">Gizli</option>
          <option value="rejected">Reddedilenler</option>
        </select>
      </div>

      {isLoading ? <LoadingState />
        : isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        : reviews.length === 0 ? (
          <div className="card" style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.9rem' }}>
            <MessageSquare size={24} style={{ marginBottom: 8, opacity: 0.6 }} />
            <div>Değerlendirme bulunamadı.</div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', opacity: isFetching ? 0.7 : 1 }}>
              {reviews.map((r) => (
                <div key={r.id} className="card" style={{ padding: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{r.author_name || 'Müşteri'}</span>
                        <span style={{ color: 'var(--accent-warning)', fontSize: '0.85rem' }}>{'★'.repeat(r.rating)}<span className="muted">{'★'.repeat(Math.max(0, 5 - r.rating))}</span></span>
                        <Badge status={reviewBadge(r.status)} />
                      </div>
                      <div style={{ fontSize: '0.88rem', color: r.status === 'rejected' ? 'var(--accent-danger)' : 'var(--text-primary)', textDecoration: r.status === 'rejected' ? 'line-through' : 'none' }}>{r.body}</div>
                      <div className="muted" style={{ fontSize: '0.74rem', marginTop: '6px' }}>{new Date(r.created_at).toLocaleDateString('tr-TR')}</div>
                    </div>
                    {r.status !== 'rejected' && (
                      <div className="row-actions">
                        {r.status === 'hidden' ? (
                          <button className="btn btn--secondary btn--icon btn--sm" style={{ color: 'var(--accent-success)' }} title="Yayına Al"
                            disabled={statusM.isPending} onClick={() => statusM.mutate({ rid: r.id, status: 'published' })}><Eye size={14} /></button>
                        ) : (
                          <button className="btn btn--secondary btn--icon btn--sm" style={{ color: 'var(--accent-warning)' }} title="Gizle"
                            disabled={statusM.isPending} onClick={() => statusM.mutate({ rid: r.id, status: 'hidden' })}><EyeOff size={14} /></button>
                        )}
                        <button className="btn btn--danger btn--icon btn--sm" title="Reddet (kalıcı)" onClick={() => setRejecting(r)}><Ban size={14} /></button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <Pagination offset={offset} limit={REVIEW_LIMIT} count={data?.total ?? 0} onChange={setOffset} />
          </>
        )}

      {rejecting && (
        <ConfirmDialog
          title="Değerlendirmeyi Reddet"
          message="Değerlendirme vitrinden ve satıcı puanından çıkarılır. Kayıt delil olarak saklanır; reddetme kalıcıdır, geri alınamaz."
          confirmLabel="Reddet"
          danger
          loading={statusM.isPending}
          onConfirm={() => statusM.mutate({ rid: rejecting.id, status: 'rejected' })}
          onCancel={() => setRejecting(null)}
        />
      )}
    </div>
  )
}
