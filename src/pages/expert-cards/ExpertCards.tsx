import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Inbox,
  MessageSquare,
  Search,
  ShieldX,
  Star,
  Undo2,
  UserCheck,
} from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api } from '../../lib/api'
import { STOREFRONT_URL } from '../../lib/auth'
import { toReachableImageUrl } from '../../lib/image-url'
import { expertRequestStatus, type StatusMeta } from '../../lib/statusLabels'

// Uzman kartları (gobit dtm_expert): uzmanlar kartlarını kendileri yazıp
// yayınlar; yayından önce Gemini denetler. Emin olunamayan kartlar burada
// ("İncelemede") operatörü bekler. Operatör onaylar, gerekçeyle geri gönderir,
// gizler ve belgeleri gördükten sonra "Doğrulanmış" rozetini verir.

const LIMIT = 20

interface ExpertCard {
  id: string
  slug?: string
  kind: 'engineer' | 'implementer'
  full_name: string
  title: string
  headline: string
  about: string
  photo_url: string
  city: string
  district: string
  service_provinces: string[]
  nationwide: boolean
  specialties: string[]
  experience_years: number | null
  chamber: string
  registry_no: string
  phone: string
  whatsapp: string
  email: string
  website: string
  contact_hidden: boolean
  verified: boolean
  rating_avg: number | null
  rating_count: number
  published: boolean
  screening?: '' | 'pending' | 'rejected'
  screening_reason?: string
  hidden?: boolean
  hidden_reason?: string
  updated_at: string
}

interface ExpertReview {
  id: string
  expert_id: string
  author_name: string
  rating: number
  body: string
  reply: string
  verified_job: boolean
  status: 'published' | 'hidden'
  hidden_reason?: string
  created_at: string
}

interface ExpertRequest {
  id: string
  expert_name: string
  expert_slug: string
  sender_name: string
  phone: string
  email: string
  city: string
  topic: string
  message: string
  status: 'new' | 'read' | 'closed'
  created_at: string
}

type Page<T> = { items: T[]; total: number }

// gobit'in uzmanlık kataloğu (dtm/experts.go ExpertSpecialties) ile aynı anahtarlar.
const SPEC_LABEL: Record<string, string> = {
  risk_tespit: 'Risk & Hasar Tespiti',
  guclendirme: 'Güçlendirme Projesi',
  statik_proje: 'Statik Proje',
  zemin_etut: 'Zemin Etüdü',
  yapi_denetim: 'Yapı Denetimi',
  kentsel_donusum: 'Kentsel Dönüşüm',
  performans_analizi: 'Performans Analizi',
  guclendirme_uygulama: 'Güçlendirme Uygulaması',
  karbon_fiber: 'Karbon Fiber',
  celik_guclendirme: 'Çelik Güçlendirme',
  temel_perde: 'Temel & Perde',
  insaat_yapim: 'İnşaat / Kaba Yapım',
  zemin_iyilestirme: 'Zemin İyileştirme',
  yikim_hafriyat: 'Yıkım & Hafriyat',
  tadilat_onarim: 'Tadilat & Onarım',
}

function cardStatus(c: ExpertCard): StatusMeta {
  if (c.hidden) return { label: 'Gizlendi', variant: 'danger' }
  if (c.published) return { label: 'Yayında', variant: 'success' }
  if (c.screening === 'pending') return { label: 'İncelemede', variant: 'warning' }
  if (c.screening === 'rejected') return { label: 'Geri gönderildi', variant: 'danger' }
  return { label: 'Taslak', variant: 'neutral' }
}

type Tab = 'cards' | 'reviews' | 'requests'

export default function ExpertCards() {
  const [tab, setTab] = useState<Tab>('cards')
  return (
    <>
      <Header
        title="Uzman Kartları"
        subtitle="Uzmanların kendi yayınladığı kartlar: otomatik kontrolün emin olamadıklarını onaylayın, gizleyin, doğrulayın"
      />
      <>
        <div style={{ padding: '24px' }}>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', flexWrap: 'wrap' }}>
            {([
              ['cards', 'Kartlar', UserCheck],
              ['reviews', 'Değerlendirmeler', Star],
              ['requests', 'Talepler', Inbox],
            ] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                className={`btn ${tab === key ? 'btn--primary' : 'btn--secondary'}`}
                onClick={() => setTab(key)}
              >
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
          {tab === 'cards' && <CardsTab />}
          {tab === 'reviews' && <ReviewsTab />}
          {tab === 'requests' && <RequestsTab />}
        </div>
      </>
    </>
  )
}

type Action =
  | { kind: 'reject' | 'hide'; card: ExpertCard }
  | { kind: 'hideReview'; review: ExpertReview }

function CardsTab() {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [screening, setScreening] = useState<'pending' | 'rejected' | ''>('pending')
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const debounced = useDebounce(search)
  const [selected, setSelected] = useState<ExpertCard | null>(null)
  const [action, setAction] = useState<Action | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['gobit-experts', screening, offset, debounced],
    queryFn: () =>
      api.get<Page<ExpertCard>>('/admin/v1/marketplace/experts', {
        screening: screening || undefined,
        q: debounced || undefined,
        limit: LIMIT,
        offset,
      }),
    placeholderData: keepPreviousData,
  })
  const pending = useQuery({
    queryKey: ['gobit-experts', 'pending-count'],
    queryFn: () => api.get<Page<ExpertCard>>('/admin/v1/marketplace/experts', { screening: 'pending', limit: 1 }),
  })

  const done = (msg: string) => {
    notify(msg)
    qc.invalidateQueries({ queryKey: ['gobit-experts'] })
    setSelected(null)
    setAction(null)
  }
  const fail = (e: Error) => {
    notify(e.message, 'error')
    qc.invalidateQueries({ queryKey: ['gobit-experts'] })
  }

  const move = useMutation({
    mutationFn: ({ card, op, body }: { card: ExpertCard; op: string; body?: unknown }) =>
      api.post<ExpertCard>(`/admin/v1/marketplace/experts/${card.id}/${op}`, body),
    onSuccess: (_, v) =>
      done(
        {
          approve: 'Kart onaylandı ve yayına girdi.',
          reject: 'Kart gerekçesiyle uzmana geri gönderildi.',
          hide: 'Kart gizlendi.',
          unhide: 'Kart yeniden görünür.',
          verify: '“Doğrulanmış” rozeti verildi.',
          unverify: 'Doğrulama kaldırıldı.',
        }[v.op] ?? 'Güncellendi.'
      ),
    onError: fail,
  })
  const busy = move.isPending

  const cards = data?.items ?? []
  const pendingCount = pending.data?.total ?? 0

  return (
    <>
      <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap', alignItems: 'center' }}>
        {([
          ['pending', `İncelemede${pendingCount ? ` (${pendingCount})` : ''}`],
          ['rejected', 'Geri gönderilen'],
          ['', 'Tümü'],
        ] as const).map(([key, label]) => (
          <button
            key={key || 'all'}
            className={`btn btn--sm ${screening === key ? 'btn--primary' : 'btn--secondary'}`}
            onClick={() => {
              setScreening(key)
              setOffset(0)
            }}
          >
            {label}
          </button>
        ))}
        <div className="header__search" style={{ flex: 1, minWidth: '220px' }}>
          <Search size={16} />
          <input
            type="text"
            placeholder="Ad veya tanıtım satırında ara..."
            className="header__search-input"
            style={{ width: '100%' }}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setOffset(0)
            }}
          />
        </div>
      </div>

      {isLoading ? (
        <LoadingState label="Kartlar yükleniyor..." />
      ) : isError ? (
        <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
      ) : cards.length === 0 ? (
        <EmptyState
          icon={<UserCheck size={26} />}
          title={screening === 'pending' ? 'İnceleme bekleyen kart yok' : 'Kart bulunamadı'}
          description={
            screening === 'pending'
              ? 'Otomatik kontrolün emin olamadığı kartlar burada onayınızı bekler.'
              : 'Filtreye uygun kart yok.'
          }
        />
      ) : (
        <>
          <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
            <table>
              <thead>
                <tr>
                  <th>Uzman</th>
                  <th>Konum</th>
                  <th>Uzmanlık</th>
                  <th>Durum</th>
                  <th>Kontrol notu</th>
                  <th style={{ textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Avatar card={c} />
                        <div>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                            {c.full_name}
                            {c.verified && <BadgeCheck size={14} style={{ color: 'var(--accent-success)' }} />}
                          </div>
                          <div className="muted" style={{ fontSize: '0.78rem' }}>{c.title || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ fontSize: '0.85rem' }}>
                      {[c.district, c.city].filter(Boolean).join(', ') || '—'}
                      {c.nationwide && <div className="muted" style={{ fontSize: '0.75rem' }}>Tüm Türkiye</div>}
                    </td>
                    <td style={{ fontSize: '0.8rem', maxWidth: 200 }}>
                      {c.specialties.map((s) => SPEC_LABEL[s] ?? s).join(', ') || '—'}
                    </td>
                    <td><Badge status={cardStatus(c)} /></td>
                    <td className="muted" style={{ fontSize: '0.8rem', maxWidth: 260 }}>
                      {c.hidden ? c.hidden_reason : c.screening_reason || '—'}
                    </td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn btn--secondary btn--icon btn--sm" title="Detay" onClick={() => setSelected(c)}>
                          <Eye size={14} />
                        </button>
                        {c.screening === 'pending' && (
                          <button
                            className="btn btn--primary btn--sm"
                            disabled={busy}
                            onClick={() => move.mutate({ card: c, op: 'approve', body: { updated_at: c.updated_at } })}
                          >
                            <CheckCircle2 size={14} /> Onayla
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

      {selected && (
        <Modal title="Uzman Kartı" onClose={() => setSelected(null)} size="lg">
          <CardDetail card={selected} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap', borderTop: '1px solid var(--border-primary)', paddingTop: '16px', marginTop: '16px' }}>
            {selected.verified ? (
              <button className="btn btn--secondary" disabled={busy} onClick={() => move.mutate({ card: selected, op: 'unverify' })}>
                Doğrulamayı kaldır
              </button>
            ) : (
              <button
                className="btn btn--secondary"
                disabled={busy}
                title="Diploma ve oda kaydını gördükten sonra verin"
                onClick={() => move.mutate({ card: selected, op: 'verify', body: { updated_at: selected.updated_at } })}
              >
                <BadgeCheck size={14} /> Doğrula
              </button>
            )}
            {selected.hidden ? (
              <button className="btn btn--secondary" disabled={busy} onClick={() => move.mutate({ card: selected, op: 'unhide' })}>
                <Eye size={14} /> Göster
              </button>
            ) : (
              <button className="btn btn--secondary" disabled={busy} onClick={() => setAction({ kind: 'hide', card: selected })}>
                <EyeOff size={14} /> Gizle
              </button>
            )}
            {(selected.published || selected.screening === 'pending') && (
              <button className="btn btn--secondary" disabled={busy} onClick={() => setAction({ kind: 'reject', card: selected })}>
                <Undo2 size={14} /> Geri gönder
              </button>
            )}
            {selected.screening === 'pending' && (
              <button
                className="btn btn--primary"
                disabled={busy}
                onClick={() => move.mutate({ card: selected, op: 'approve', body: { updated_at: selected.updated_at } })}
              >
                <CheckCircle2 size={14} /> Onayla ve yayınla
              </button>
            )}
          </div>
        </Modal>
      )}

      {action && action.kind !== 'hideReview' && (
        <ReasonModal
          title={action.kind === 'hide' ? 'Kartı gizle' : 'Kartı uzmana geri gönder'}
          hint={
            action.kind === 'hide'
              ? 'Kart dizinden kalkar; gerekçe uzmanın panelinde görünür. Uzman kartı düzenleyerek geri getiremez, siz göstermelisiniz.'
              : 'Kart yayından alınır; uzman gerekçeyi panelinde okur, düzeltip yeniden yayınlar.'
          }
          busy={busy}
          onCancel={() => setAction(null)}
          onConfirm={(reason) =>
            move.mutate({ card: action.card, op: action.kind === 'hide' ? 'hide' : 'reject', body: { reason } })
          }
        />
      )}
    </>
  )
}

function Avatar({ card }: { card: ExpertCard }) {
  const src = card.photo_url ? toReachableImageUrl(card.photo_url) : undefined
  return src ? (
    <img src={src} alt="" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border-primary)' }} />
  ) : (
    <div style={{ width: 36, height: 36, borderRadius: 8, background: 'var(--bg-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: 'var(--text-secondary)' }}>
      {card.full_name.charAt(0)}
    </div>
  )
}

function CardDetail({ card: c }: { card: ExpertCard }) {
  const box = { background: 'var(--bg-secondary)', padding: '14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }
  const label = { fontSize: '0.75rem', display: 'block' as const }
  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <Avatar card={c} />
        <div style={{ flex: 1 }}>
          <strong>{c.full_name}</strong> <span className="muted">· {c.title || 'unvansız'}</span>
          <div style={{ marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Badge status={cardStatus(c)} />
            {c.verified && <Badge status={{ label: 'Doğrulanmış', variant: 'success' }} />}
          </div>
        </div>
        {c.published && c.slug && (
          <a href={`${STOREFRONT_URL}/uzmanlar/${c.slug}`} target="_blank" rel="noreferrer" className="btn btn--secondary btn--sm">
            Profili gör <ExternalLink size={13} />
          </a>
        )}
      </div>

      {(c.screening_reason || c.hidden_reason) && (
        <div style={{ ...box, borderColor: 'var(--accent-warning)' }}>
          <span className="muted" style={label}>
            {c.hidden ? 'Gizleme gerekçesi' : c.screening === 'pending' ? 'Otomatik kontrol notu' : 'Geri gönderme gerekçesi'}
          </span>
          <div style={{ marginTop: 4, fontSize: '0.88rem', display: 'flex', gap: 6 }}>
            {c.screening === 'pending' ? <Clock size={14} /> : <ShieldX size={14} />}
            {c.hidden ? c.hidden_reason : c.screening_reason}
          </div>
        </div>
      )}

      <div style={{ ...box, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', fontSize: '0.85rem' }}>
        <div><span className="muted" style={label}>Konum</span>{[c.district, c.city].filter(Boolean).join(', ') || '—'}{c.nationwide ? ' · Tüm Türkiye' : c.service_provinces.length ? ` · +${c.service_provinces.join(', ')}` : ''}</div>
        <div><span className="muted" style={label}>Oda / Sicil</span>{c.chamber || '—'} {c.registry_no && `· ${c.registry_no}`}</div>
        <div><span className="muted" style={label}>Deneyim</span>{c.experience_years != null ? `${c.experience_years} yıl` : '—'}</div>
        <div><span className="muted" style={label}>Puan</span>{c.rating_count ? `${c.rating_avg?.toFixed(1)} (${c.rating_count})` : '—'}</div>
        <div>
          <span className="muted" style={label}>İletişim{c.contact_hidden ? ' (gizli)' : ''}</span>
          {[c.phone, c.whatsapp && `WA ${c.whatsapp}`, c.email, c.website].filter(Boolean).join(' · ') || '—'}
        </div>
        <div><span className="muted" style={label}>Uzmanlık</span>{c.specialties.map((s) => SPEC_LABEL[s] ?? s).join(', ') || '—'}</div>
      </div>

      {c.headline && (
        <div>
          <span className="muted" style={label}>Tanıtım satırı</span>
          <p style={{ fontSize: '0.9rem', marginTop: 4 }}>{c.headline}</p>
        </div>
      )}
      <div>
        <span className="muted" style={label}>Hakkında</span>
        <p style={{ ...box, marginTop: 4, fontSize: '0.88rem', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{c.about || '—'}</p>
      </div>
    </div>
  )
}

function ReasonModal({
  title,
  hint,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string
  hint: string
  busy: boolean
  onCancel: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <Modal
      title={title}
      onClose={() => !busy && onCancel()}
      footer={
        <>
          <button className="btn btn--secondary" onClick={onCancel} disabled={busy}>Vazgeç</button>
          <button className="btn btn--danger" disabled={busy || !reason.trim()} onClick={() => onConfirm(reason.trim())}>
            {busy ? 'Kaydediliyor...' : 'Onayla'}
          </button>
        </>
      }
    >
      <p className="muted" style={{ fontSize: '0.85rem', marginBottom: 10 }}>{hint}</p>
      <textarea
        autoFocus
        rows={3}
        value={reason}
        maxLength={500}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Gerekçe (uzman bunu görecek)"
        style={{ width: '100%' }}
      />
    </Modal>
  )
}

function ReviewsTab() {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [status, setStatus] = useState<'published' | 'hidden' | ''>('')
  const [offset, setOffset] = useState(0)
  const [action, setAction] = useState<Action | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['gobit-expert-reviews', status, offset],
    queryFn: () =>
      api.get<Page<ExpertReview>>('/admin/v1/marketplace/expert-reviews', { status: status || undefined, limit: LIMIT, offset }),
    placeholderData: keepPreviousData,
  })
  const move = useMutation({
    mutationFn: ({ id, op, reason }: { id: string; op: 'hide' | 'unhide'; reason?: string }) =>
      api.post(`/admin/v1/marketplace/expert-reviews/${id}/${op}`, op === 'hide' ? { reason } : {}),
    onSuccess: (_, v) => {
      notify(v.op === 'hide' ? 'Değerlendirme gizlendi; kartın puanı yeniden hesaplandı.' : 'Değerlendirme yeniden yayında.')
      qc.invalidateQueries({ queryKey: ['gobit-expert-reviews'] })
      setAction(null)
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })
  const reviews = data?.items ?? []

  return (
    <>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
        {([['', 'Tümü'], ['published', 'Yayında'], ['hidden', 'Gizlenen']] as const).map(([key, label]) => (
          <button
            key={key || 'all'}
            className={`btn btn--sm ${status === key ? 'btn--primary' : 'btn--secondary'}`}
            onClick={() => {
              setStatus(key)
              setOffset(0)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {isLoading ? (
        <LoadingState label="Değerlendirmeler yükleniyor..." />
      ) : isError ? (
        <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
      ) : reviews.length === 0 ? (
        <EmptyState icon={<Star size={26} />} title="Değerlendirme yok" />
      ) : (
        <>
          <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
            <table>
              <thead>
                <tr>
                  <th>Yazan</th>
                  <th>Puan</th>
                  <th>Yorum</th>
                  <th>Durum</th>
                  <th>Tarih</th>
                  <th style={{ textAlign: 'right' }}>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.author_name}</div>
                      {r.verified_job && <div style={{ fontSize: '0.75rem', color: 'var(--accent-success)' }}>Doğrulanmış iş</div>}
                    </td>
                    <td>{'★'.repeat(r.rating)}<span className="muted">{'★'.repeat(5 - r.rating)}</span></td>
                    <td style={{ fontSize: '0.85rem', maxWidth: 360 }}>
                      {r.body || '—'}
                      {r.reply && (
                        <div className="muted" style={{ fontSize: '0.78rem', marginTop: 4, display: 'flex', gap: 4 }}>
                          <MessageSquare size={12} /> {r.reply}
                        </div>
                      )}
                      {r.hidden_reason && <div style={{ fontSize: '0.78rem', color: 'var(--accent-danger)', marginTop: 4 }}>Gerekçe: {r.hidden_reason}</div>}
                    </td>
                    <td>
                      <Badge status={r.status === 'hidden' ? { label: 'Gizlendi', variant: 'danger' } : { label: 'Yayında', variant: 'success' }} />
                    </td>
                    <td className="muted" style={{ fontSize: '0.82rem' }}>{new Date(r.created_at).toLocaleDateString('tr-TR')}</td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        {r.status === 'hidden' ? (
                          <button className="btn btn--secondary btn--sm" disabled={move.isPending} onClick={() => move.mutate({ id: r.id, op: 'unhide' })}>
                            <Eye size={14} /> Göster
                          </button>
                        ) : (
                          <button className="btn btn--secondary btn--sm" disabled={move.isPending} onClick={() => setAction({ kind: 'hideReview', review: r })}>
                            <EyeOff size={14} /> Gizle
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
      {action?.kind === 'hideReview' && (
        <ReasonModal
          title="Değerlendirmeyi gizle"
          hint="Değerlendirme yayından kalkar ve kartın puanından düşer; gerekçeyi uzman panelinde görür."
          busy={move.isPending}
          onCancel={() => setAction(null)}
          onConfirm={(reason) => move.mutate({ id: action.review.id, op: 'hide', reason })}
        />
      )}
    </>
  )
}

function RequestsTab() {
  const [status, setStatus] = useState<'new' | 'read' | 'closed' | ''>('')
  const [offset, setOffset] = useState(0)
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['gobit-expert-requests', status, offset],
    queryFn: () =>
      api.get<Page<ExpertRequest>>('/admin/v1/marketplace/expert-requests', { status: status || undefined, limit: LIMIT, offset }),
    placeholderData: keepPreviousData,
  })
  const items = data?.items ?? []

  return (
    <>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
        {([['', 'Tümü'], ['new', 'Yeni'], ['read', 'Okundu'], ['closed', 'Kapandı']] as const).map(([key, label]) => (
          <button
            key={key || 'all'}
            className={`btn btn--sm ${status === key ? 'btn--primary' : 'btn--secondary'}`}
            onClick={() => {
              setStatus(key)
              setOffset(0)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="muted" style={{ fontSize: '0.8rem', marginBottom: '16px' }}>
        Talepleri uzman kendi panelinden okur ve kapatır; burası gözetim içindir. Durum düzeltme ve silme:{' '}
        <Link to="/expert-requests">Uzman Talepleri</Link>.
      </p>
      {isLoading ? (
        <LoadingState label="Talepler yükleniyor..." />
      ) : isError ? (
        <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Inbox size={26} />} title="Talep yok" />
      ) : (
        <>
          <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
            <table>
              <thead>
                <tr>
                  <th>Gönderen</th>
                  <th>Uzman</th>
                  <th>Konu / Mesaj</th>
                  <th>Durum</th>
                  <th>Tarih</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.sender_name}</div>
                      <div className="muted" style={{ fontSize: '0.78rem' }}>{[r.phone, r.email, r.city].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td style={{ fontSize: '0.85rem' }}>{r.expert_name}</td>
                    <td style={{ fontSize: '0.85rem', maxWidth: 360 }}>
                      {r.topic && <strong>{r.topic}: </strong>}
                      {r.message || '—'}
                    </td>
                    <td><Badge status={expertRequestStatus(r.status)} /></td>
                    <td className="muted" style={{ fontSize: '0.82rem' }}>{new Date(r.created_at).toLocaleDateString('tr-TR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination offset={offset} limit={LIMIT} count={data?.total ?? 0} onChange={setOffset} />
        </>
      )}
    </>
  )
}
