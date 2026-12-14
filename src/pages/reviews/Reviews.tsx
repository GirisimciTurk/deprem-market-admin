import { useState } from 'react'
import { useQuery, useQueries, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { MessageSquare, Check, XCircle, Star, Package, User, Calendar, BadgeCheck, ImageIcon, Search, Trash2 } from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import TruncatedNote from '../../components/ui/TruncatedNote'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api, type Page } from '../../lib/api'
import { toReachableImageUrl } from '../../lib/image-url'
import { productReviewStatus } from '../../lib/statusLabels'

const LIMIT = 20

// Ürün yorumları gobit'in yorum modülünden gelir: her yorum "submitted" doğar,
// operatör onaylar (yayın) ya da gerekçe yazarak reddeder. Reddedilen yorum
// sonradan onaylanabilir. "Sil" pazaryeri ucundan yapılır: gobit yorumu
// silemediği için yorum reddedilir ve tüm fotoğrafları silinir.
// Liste pazaryeri ucundan okunur (moderasyon-API §2): AI denetiminin kararı ve
// yorum fotoğrafları satıra eklenmiş gelir. Arama (`q`) başlık, metin, yazar ve
// ürün adında yapılır; en yeni 2.000 yorumu tarar (`truncated`). Kararlar
// gobit'in ucuna gider.

/** AI metin denetiminin sonucu (eşik altı kararlar operatöre kalır). */
interface ReviewAiModeration {
  action: 'auto_approve' | 'auto_reject' | 'needs_review' | 'error' | string
  verdict?: string
  confidence?: number
  reason?: string
  at?: string
}

/** Yoruma eklenmiş, operatör onayı bekleyen fotoğraf. */
interface ReviewPhoto {
  id: string
  review_id: string
  product_id?: string
  url: string
  screening?: 'pending'
  screening_reason?: string
  created_at: string
}

/** A product review as the operator sees it (GET /admin/v1/marketplace/product-reviews). */
interface ProductReview {
  id: string
  product_id: string
  rating: number
  title: string
  body: string
  author_name: string
  status: 'submitted' | 'approved' | 'rejected'
  verified_purchase: boolean
  moderated_at?: string
  moderation_note: string
  /** A model's proposal; absent when no model was asked. */
  suggestion?: { status: string; note: string; model: string; at: string }
  created_at: string
  ai_moderation?: ReviewAiModeration
  /** Vitrinde görünen fotoğraflar. */
  images?: string[]
  /** Operatör onayı bekleyen fotoğraflar. */
  pending_photos?: ReviewPhoto[]
}

const AI_ACTION: Record<string, { label: string; color: string; bg: string }> = {
  auto_approve: { label: 'AI: Onayladı', color: 'var(--accent-success)', bg: 'var(--accent-success-light)' },
  auto_reject: { label: 'AI: Reddetti', color: 'var(--accent-danger)', bg: 'var(--accent-danger-light)' },
  needs_review: { label: 'AI: İncele', color: 'var(--accent-warning)', bg: 'var(--accent-warning-light)' },
  error: { label: 'AI: Hata', color: 'var(--text-tertiary)', bg: 'var(--bg-tertiary)' },
}

/** AI denetiminin kararını rozet + gerekçe olarak gösterir. */
function AiModerationBadge({ mod }: { mod?: ReviewAiModeration }) {
  if (!mod?.action) return null
  const m = AI_ACTION[mod.action] ?? AI_ACTION.error
  return (
    <div style={{ marginTop: 8, display: 'flex', alignItems: 'flex-start', gap: 6, flexWrap: 'wrap' }}>
      <span
        title={mod.at ? new Date(mod.at).toLocaleString('tr-TR') : undefined}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.7rem', fontWeight: 700,
          padding: '2px 8px', borderRadius: 999, whiteSpace: 'nowrap', color: m.color, background: m.bg,
        }}
      >
        🤖 {m.label}{mod.confidence != null ? ` %${mod.confidence}` : ''}
      </span>
      {mod.reason && (
        <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', fontStyle: 'italic', maxWidth: 360 }}>
          {mod.reason}
        </span>
      )}
    </div>
  )
}

const thumbStyle: React.CSSProperties = {
  width: 56, height: 56, borderRadius: 'var(--radius-sm)', objectFit: 'cover',
  border: '1px solid var(--border-primary)', display: 'block',
}

/** Onay bekleyen tek fotoğraf: küçük görsel + onayla/reddet. */
function PendingPhoto({ photo, busy, onApprove, onReject }: {
  photo: ReviewPhoto
  busy: boolean
  onApprove: () => void
  onReject: () => void
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center', width: 64 }}>
      <a href={toReachableImageUrl(photo.url)} target="_blank" rel="noreferrer" title={photo.screening_reason || 'Fotoğrafı aç'}>
        <img src={toReachableImageUrl(photo.url)} alt="Yorum fotoğrafı" style={{ ...thumbStyle, outline: '2px solid var(--accent-warning)' }} />
      </a>
      <div style={{ display: 'flex', gap: 4 }}>
        <button
          className="btn btn--secondary btn--icon btn--sm"
          style={{ color: 'var(--accent-success)' }}
          title="Fotoğrafı onayla"
          disabled={busy}
          onClick={onApprove}
        >
          <Check size={12} />
        </button>
        <button className="btn btn--danger btn--icon btn--sm" title="Fotoğrafı reddet" disabled={busy} onClick={onReject}>
          <XCircle size={12} />
        </button>
      </div>
    </div>
  )
}

/** Model önerisini küçük bir rozet olarak gösterir (karar operatöründür). */
function SuggestionBadge({ suggestion }: { suggestion?: ProductReview['suggestion'] }) {
  if (!suggestion) return null
  const approve = suggestion.status === 'approved'
  return (
    <div style={{ marginTop: 8, display: 'flex', alignItems: 'flex-start', gap: 6, flexWrap: 'wrap' }}>
      <span
        title={suggestion.model}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.7rem', fontWeight: 700,
          padding: '2px 8px', borderRadius: 999, whiteSpace: 'nowrap',
          color: approve ? 'var(--accent-success)' : 'var(--accent-danger)',
          background: approve ? 'var(--accent-success-light)' : 'var(--accent-danger-light)',
        }}
      >
        AI önerisi: {approve ? 'Onayla' : 'Reddet'}
      </span>
      {suggestion.note && (
        <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', fontStyle: 'italic', maxWidth: 360 }}>
          {suggestion.note}
        </span>
      )}
    </div>
  )
}

export default function Reviews() {
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [statusFilter, setStatusFilter] = useState<string>('submitted')
  const [rejectTarget, setRejectTarget] = useState<ProductReview | null>(null)
  const [note, setNote] = useState('')
  const [photoOffset, setPhotoOffset] = useState(0)
  const [rejectPhoto, setRejectPhoto] = useState<ReviewPhoto | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ProductReview | null>(null)
  const [search, setSearch] = useState('')
  const q = useDebounce(search).trim()

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['reviews', offset, statusFilter, q],
    queryFn: () =>
      api.get<Page<ProductReview> & { truncated?: boolean }>('/admin/v1/marketplace/product-reviews', {
        limit: LIMIT,
        offset,
        status: statusFilter || undefined,
        q: q || undefined,
      }),
    placeholderData: keepPreviousData,
  })
  const reviews = data?.items ?? []

  // Onay bekleyen fotoğraflar ayrı bir kuyruktan okunur: yorumun kendisi
  // yayında olsa bile fotoğrafı bekleyebilir (en eskiler önce).
  const { data: photoPage } = useQuery({
    queryKey: ['review-photos', photoOffset],
    queryFn: () =>
      api.get<Page<ReviewPhoto>>('/admin/v1/marketplace/product-review-photos', { limit: LIMIT, offset: photoOffset }),
    placeholderData: keepPreviousData,
  })
  const pendingPhotos = photoPage?.items ?? []

  const photoAction = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) =>
      api.post(`/admin/v1/marketplace/product-review-photos/${id}/${action}`),
    onSuccess: (_r, vars) => {
      notify(vars.action === 'approve' ? 'Fotoğraf yayınlandı.' : 'Fotoğraf reddedildi ve silindi.')
      queryClient.invalidateQueries({ queryKey: ['reviews'] })
      queryClient.invalidateQueries({ queryKey: ['review-photos'] })
      setRejectPhoto(null)
    },
    onError: (e: Error) => {
      notify(e.message, 'error')
      queryClient.invalidateQueries({ queryKey: ['review-photos'] })
    },
  })

  // Yorumda yalnız ürün kimliği var; başlıklar ürün kaydından okunur (sayfa başına en çok 20).
  const productIds = [
    ...new Set([...reviews.map((r) => r.product_id), ...pendingPhotos.map((p) => p.product_id ?? '')].filter(Boolean)),
  ]
  const products = useQueries({
    queries: productIds.map((id) => ({
      queryKey: ['product-title', id],
      queryFn: () => api.get<{ id: string; title: string }>(`/admin/v1/products/${id}`),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  })
  const productTitle = (id: string) => products.find((q) => q.data?.id === id)?.data?.title ?? 'Ürün'

  const moderate = useMutation({
    mutationFn: ({ id, status, note }: { id: string; status: 'approved' | 'rejected'; note?: string }) =>
      // dtm'nin yolu: satın alıp teslim almış bir müşterinin yazmadığı yorum onaylanmaz.
      api.post(`/admin/v1/marketplace/product-reviews/${id}/status`, note ? { status, note } : { status }),
    onSuccess: (_r, vars) => {
      notify(vars.status === 'approved' ? 'Yorum yayınlandı.' : 'Yorum reddedildi.')
      queryClient.invalidateQueries({ queryKey: ['reviews'] })
      setRejectTarget(null)
      setNote('')
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const deleteReview = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/v1/marketplace/product-reviews/${id}`),
    onSuccess: () => {
      notify('Yorum silindi (reddedildi, fotoğrafları kaldırıldı).')
      queryClient.invalidateQueries({ queryKey: ['reviews'] })
      queryClient.invalidateQueries({ queryKey: ['review-photos'] })
      setDeleteTarget(null)
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const renderStars = (rating: number) =>
    Array.from({ length: 5 }).map((_, i) => (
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

  return (
    <>
      <Header title="Yorumlar" subtitle="Ürün yorumlarını moderasyon edin ve puanları izleyin" />

      <div style={{ padding: '24px' }}>
        {/* Filter bar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: 220 }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Yorum, yazar veya ürün adı ile ara..."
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
            <option value="submitted">Onay Bekleyenler</option>
            <option value="approved">Yayında Olanlar</option>
            <option value="rejected">Reddedilenler</option>
          </select>
        </div>

        {pendingPhotos.length > 0 && (
          <div className="card animate-fadeIn" style={{ marginBottom: 20, padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontWeight: 600 }}>
              <ImageIcon size={16} style={{ color: 'var(--accent-warning)' }} />
              Onay bekleyen yorum fotoğrafları ({photoPage?.total ?? pendingPhotos.length})
            </div>
            <p className="muted" style={{ fontSize: '0.78rem', marginBottom: 12, lineHeight: 1.5 }}>
              Otomatik denetimin emin olamadığı fotoğraflar onaylanana kadar vitrinde görünmez. Reddedilen fotoğraf yorumdan
              çıkarılır ve dosyası silinir.
            </p>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              {pendingPhotos.map((ph) => (
                <div key={ph.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, width: 140 }}>
                  <PendingPhoto
                    photo={ph}
                    busy={photoAction.isPending}
                    onApprove={() => photoAction.mutate({ id: ph.id, action: 'approve' })}
                    onReject={() => setRejectPhoto(ph)}
                  />
                  <div style={{ fontSize: '0.72rem', fontWeight: 600 }}>{ph.product_id ? productTitle(ph.product_id) : 'Ürün'}</div>
                  {ph.screening_reason && (
                    <div className="muted" style={{ fontSize: '0.7rem', fontStyle: 'italic', lineHeight: 1.4 }}>
                      {ph.screening_reason}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {(photoPage?.total ?? 0) > LIMIT && (
              <Pagination offset={photoOffset} limit={LIMIT} count={photoPage?.total ?? 0} onChange={setPhotoOffset} />
            )}
          </div>
        )}

        <TruncatedNote show={data?.truncated} />

        {isLoading ? (
          <LoadingState />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : reviews.length === 0 ? (
          <EmptyState
            icon={<MessageSquare size={26} />}
            title="Yorum bulunamadı"
            description={q || statusFilter ? 'Arama/filtre kriterlerinize uygun yorum yok.' : 'Henüz hiç yorum yapılmamış.'}
          />
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th style={{ width: '220px' }}>Ürün</th>
                    <th style={{ width: '150px' }}>Müşteri</th>
                    <th style={{ width: '120px' }}>Puan</th>
                    <th>Yorum</th>
                    <th style={{ width: '120px' }}>Durum</th>
                    <th style={{ width: '140px' }}>Tarih</th>
                    <th style={{ width: '120px', textAlign: 'right' }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {reviews.map((review) => (
                    <tr key={review.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '0.85rem' }}>
                          <Package size={14} className="muted" /> {productTitle(review.product_id)}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 500 }}>
                          <User size={13} className="muted" /> {review.author_name || '—'}
                        </div>
                        {review.verified_purchase && (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.72rem', color: 'var(--accent-success)', marginTop: 2 }}>
                            <BadgeCheck size={12} /> Doğrulanmış alıcı
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center' }}>{renderStars(review.rating)}</div>
                      </td>
                      <td>
                        {review.title && <div style={{ fontWeight: 600, fontSize: '0.85rem', marginBottom: 2 }}>{review.title}</div>}
                        <p
                          style={{
                            fontSize: '0.85rem',
                            lineHeight: '1.5',
                            color: review.status === 'rejected' ? 'var(--accent-danger)' : 'var(--text-primary)',
                            textDecoration: review.status === 'rejected' ? 'line-through' : 'none',
                            maxWidth: '400px',
                            wordBreak: 'break-word',
                          }}
                        >
                          {review.body}
                        </p>
                        {review.status === 'rejected' && review.moderation_note && (
                          <div className="muted" style={{ fontSize: '0.74rem', marginTop: 4 }}>
                            Ret gerekçesi: {review.moderation_note}
                          </div>
                        )}
                        {(review.images?.length || review.pending_photos?.length) ? (
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                            {review.images?.map((url) => (
                              <a key={url} href={toReachableImageUrl(url)} target="_blank" rel="noreferrer">
                                <img src={toReachableImageUrl(url)} alt="Yorum fotoğrafı" style={thumbStyle} />
                              </a>
                            ))}
                            {review.pending_photos?.map((ph) => (
                              <PendingPhoto
                                key={ph.id}
                                photo={ph}
                                busy={photoAction.isPending}
                                onApprove={() => photoAction.mutate({ id: ph.id, action: 'approve' })}
                                onReject={() => setRejectPhoto(ph)}
                              />
                            ))}
                          </div>
                        ) : null}
                        <AiModerationBadge mod={review.ai_moderation} />
                        {review.status === 'submitted' && <SuggestionBadge suggestion={review.suggestion} />}
                      </td>
                      <td>
                        <Badge status={productReviewStatus(review.status)} />
                      </td>
                      <td className="muted" style={{ fontSize: '0.82rem' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Calendar size={13} /> {new Date(review.created_at).toLocaleDateString('tr-TR')}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          {review.status !== 'approved' && (
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              style={{ color: 'var(--accent-success)' }}
                              title="Onayla ve yayınla"
                              disabled={moderate.isPending}
                              onClick={() => moderate.mutate({ id: review.id, status: 'approved' })}
                            >
                              <Check size={14} />
                            </button>
                          )}
                          {review.status !== 'rejected' && (
                            <button
                              className="btn btn--danger btn--icon btn--sm"
                              title="Reddet"
                              disabled={moderate.isPending}
                              onClick={() => {
                                setNote('')
                                setRejectTarget(review)
                              }}
                            >
                              <XCircle size={14} />
                            </button>
                          )}
                          <button
                            className="btn btn--danger btn--icon btn--sm"
                            title="Sil"
                            disabled={deleteReview.isPending}
                            onClick={() => setDeleteTarget(review)}
                          >
                            <Trash2 size={14} />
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

      {rejectTarget && (
        <ConfirmDialog
          title="Yorumu Reddet"
          message="Yorum vitrinden kalkar; kayıt karar izi olarak saklanır ve gerekirse sonradan onaylanabilir. Ret gerekçesi zorunludur."
          confirmLabel="Reddet"
          danger
          loading={moderate.isPending}
          onConfirm={() => {
            if (!note.trim()) {
              notify('Ret için bir gerekçe yazın.', 'error')
              return
            }
            moderate.mutate({ id: rejectTarget.id, status: 'rejected', note: note.trim() })
          }}
          onCancel={() => setRejectTarget(null)}
        >
          <div style={{ marginTop: 12 }}>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-tertiary)', marginBottom: 6 }}>
              Ret gerekçesi
            </label>
            <textarea
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={moderate.isPending}
              style={{ width: '100%' }}
            />
          </div>
        </ConfirmDialog>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Yorumu Sil"
          message="Yorum vitrinden ve ürün puanından kalkar, tüm fotoğrafları kalıcı olarak silinir. Metin reddedilmiş olarak kayıtta kalır; sonradan onaylanırsa fotoğrafsız yayınlanır."
          confirmLabel="Sil"
          danger
          loading={deleteReview.isPending}
          onConfirm={() => deleteReview.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {rejectPhoto && (
        <ConfirmDialog
          title="Fotoğrafı Reddet"
          message="Fotoğraf yorumdan çıkarılır ve dosyası kalıcı olarak silinir. Yorumun metni etkilenmez."
          confirmLabel="Reddet ve Sil"
          danger
          loading={photoAction.isPending}
          onConfirm={() => photoAction.mutate({ id: rejectPhoto.id, action: 'reject' })}
          onCancel={() => setRejectPhoto(null)}
        />
      )}
    </>
  )
}
