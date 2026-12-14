import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Handshake,
  Search,
  Eye,
  Check,
  X,
  Building,
  User,
  MapPin,
  Calendar,
  FileText,
  KeyRound,
  Copy,
  ArrowRight,
  PauseCircle,
  PlayCircle,
  Trash2,
} from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState, EmptyState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { marketingConsentStatus } from '../../lib/marketing-consent'
import type { StatusMeta } from '../../lib/statusLabels'
import type { Seller, InviteResult } from '../sellers/seller-detail-types'

const LIMIT = 20

type AppStatus = 'pending' | 'approved' | 'rejected' | 'suspended'

/** GET /admin/v1/marketplace/applications öğesi. */
interface Application {
  id: string
  /** company = ürün satan firma (/firma-ol), reseller = bayilik başvurusu. */
  kind: 'company' | 'reseller'
  company_name: string
  contact_name: string
  contact_email: string
  contact_phone: string
  tax_id_kind: 'vkn' | 'tckn' | string
  tax_id: string
  tax_office: string
  iban?: string
  city: string
  note: string
  contract_accepted: boolean
  contract_version: string
  /** Başvuranın verdiği pazarlamacı referans kodu; onayda satıcı o pazarlamacıya bağlanır. */
  ref_code: string
  /** Ticari elektronik ileti izni: sözleşmeden ayrı, isteğe bağlı (dtm/marketing_consent.go). */
  marketing_consent?: boolean
  marketing_consent_at?: string | null
  status: AppStatus
  decision?: string
  reviewed_at?: string
  created_at: string
}

const STATUSES: AppStatus[] = ['pending', 'approved', 'rejected', 'suspended']

function statusBadge(status: AppStatus): StatusMeta {
  if (status === 'approved') return { label: 'Onaylandı', variant: 'success' }
  if (status === 'rejected') return { label: 'Reddedildi', variant: 'danger' }
  if (status === 'suspended') return { label: 'Askıda', variant: 'neutral' }
  return { label: 'Beklemede', variant: 'warning' }
}

/** Başvuru türü rozeti — Firma (kurumsal) / Bayi ayrımı. */
function TypeBadge({ kind }: { kind: Application['kind'] }) {
  const isFirma = kind === 'company'
  const bg = isFirma ? 'rgba(79,70,229,0.12)' : 'rgba(100,116,139,0.12)'
  const color = isFirma ? 'var(--accent-primary, #4f46e5)' : 'var(--text-secondary)'
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontWeight: 700,
        padding: '1px 8px', borderRadius: 999, background: bg, color, verticalAlign: 'middle',
      }}
    >
      {isFirma ? 'Firma' : 'Bayi'}
    </span>
  )
}

function taxKindLabel(kind: string): string {
  if (kind === 'vkn') return 'VKN'
  if (kind === 'tckn') return 'TCKN'
  return 'Vergi No'
}

type Confirm = { kind: 'approve' | 'reject' | 'suspend' | 'reinstate' | 'delete'; app: Application } | null

/** Askıya alma yalnız bekleyen/onaylı başvuruda, geri alma yalnız askıdakinde (isler-API §2). */
const canSuspend = (a: Application) => a.status === 'pending' || a.status === 'approved'

export default function Resellers() {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | AppStatus>('pending')
  const [typeFilter, setTypeFilter] = useState<string>('')
  const [selectedApp, setSelectedApp] = useState<Application | null>(null)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [rejectNote, setRejectNote] = useState('')
  const [suspendNote, setSuspendNote] = useState('')
  const [inviteFor, setInviteFor] = useState<Application | null>(null)
  const debounced = useDebounce(search)

  // gobit başvuruları durum başına (en fazla 100) verir; "Tümü" dört durumun birleşimidir.
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['resellers', statusFilter],
    queryFn: async () => {
      const wanted = statusFilter ? [statusFilter] : STATUSES
      const lists = await Promise.all(
        wanted.map((status) => api.get<Application[]>('/admin/v1/marketplace/applications', { status })),
      )
      return lists.flat()
    },
  })

  const filtered = useMemo(() => {
    const q = debounced.trim().toLocaleLowerCase('tr-TR')
    return (data ?? []).filter((a) => {
      if (typeFilter && a.kind !== typeFilter) return false
      if (!q) return true
      return [a.company_name, a.contact_name, a.contact_email, a.city, a.tax_id]
        .some((v) => (v ?? '').toLocaleLowerCase('tr-TR').includes(q))
    })
  }, [data, debounced, typeFilter])
  const apps = filtered.slice(offset, offset + LIMIT)

  const reviewMutation = useMutation({
    mutationFn: ({ app, decision, note }: { app: Application; decision: 'approved' | 'rejected'; note?: string }) =>
      api.post<Application>(`/admin/v1/marketplace/applications/${app.id}/review`, { decision, note: note ?? '' }),
    onSuccess: (updated, vars) => {
      setConfirm(null)
      setRejectNote('')
      setSelectedApp(null)
      qc.invalidateQueries({ queryKey: ['resellers'] })
      if (vars.decision === 'approved') {
        qc.invalidateQueries({ queryKey: ['sellers'] })
        notify('Başvuru onaylandı; başvurudan "beklemede" bir satıcı oluşturuldu. Şimdi satıcıyı aktifleştirip sahibini davet edin.')
        setInviteFor(updated)
      } else {
        notify('Başvuru reddedildi.')
      }
    },
    onError: (e: Error) => {
      setConfirm(null)
      notify(e.message, 'error')
    },
  })

  // Askıya al / geri al / sil. Askıya almak başvurudan doğan satıcıyı etkilemez.
  const moveMutation = useMutation({
    mutationFn: ({ app, action, note }: { app: Application; action: 'suspend' | 'reinstate' | 'delete'; note?: string }) => {
      const path = `/admin/v1/marketplace/applications/${app.id}`
      if (action === 'delete') return api.delete(path)
      if (action === 'suspend') return api.post(`${path}/suspend`, note ? { note } : undefined)
      return api.post(`${path}/reinstate`)
    },
    onSuccess: (_r, vars) => {
      setConfirm(null)
      setSuspendNote('')
      setSelectedApp(null)
      qc.invalidateQueries({ queryKey: ['resellers'] })
      notify(
        vars.action === 'delete'
          ? 'Başvuru silindi.'
          : vars.action === 'suspend'
            ? 'Başvuru askıya alındı.'
            : 'Başvuru askıdan çıkarıldı.',
      )
    },
    onError: (e: Error) => {
      setConfirm(null)
      notify(e.message, 'error')
      qc.invalidateQueries({ queryKey: ['resellers'] })
    },
  })

  return (
    <>
      <Header title="Bayi & Firma Başvuruları" subtitle="Gelen bayilik ve kurumsal firma başvurularını inceleyin, onaylayın ve satıcıya dönüştürün" />

      <div style={{ padding: '24px' }}>
        {/* Toolbar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: '220px' }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Şirket, başvuru sahibi, e-posta, şehir veya vergi no ara..."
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
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: '140px' }}
          >
            <option value="">Tüm Türler</option>
            <option value="reseller">Bayi</option>
            <option value="company">Firma</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | AppStatus)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: '160px' }}
          >
            <option value="">Tüm Durumlar</option>
            <option value="pending">Bekleyenler</option>
            <option value="approved">Onaylananlar</option>
            <option value="rejected">Reddedilenler</option>
            <option value="suspended">Askıdakiler</option>
          </select>
        </div>

        {/* Content list */}
        {isLoading ? (
          <LoadingState label="Başvurular yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : apps.length === 0 ? (
          <EmptyState
            icon={<Handshake size={26} />}
            title="Başvuru bulunamadı"
            description={search || statusFilter || typeFilter ? 'Filtreye uygun başvuru yok.' : 'Henüz başvuru bulunmamaktadır.'}
          />
        ) : (
          <>
          <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
            <table>
              <thead>
                <tr>
                  <th>Firma Adı</th>
                  <th>Başvuru Sahibi</th>
                  <th>Şehir</th>
                  <th>Durum</th>
                  <th>Başvuru Tarihi</th>
                  <th style={{ textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {apps.map((app) => (
                  <tr key={app.id}>
                    <td>
                      <div>
                        <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Building size={14} className="muted" /> {app.company_name}
                          <TypeBadge kind={app.kind} />
                        </div>
                        <div className="muted" style={{ fontSize: '0.78rem', marginTop: '2px' }}>
                          {taxKindLabel(app.tax_id_kind)}: {app.tax_id || '—'}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div>
                        <div style={{ fontWeight: 500 }}>{app.contact_name}</div>
                        <div className="muted" style={{ fontSize: '0.78rem' }}>{app.contact_phone}</div>
                      </div>
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.875rem' }}>
                        <MapPin size={13} className="muted" /> {app.city || '—'}
                      </span>
                    </td>
                    <td>
                      <Badge status={statusBadge(app.status)} />
                    </td>
                    <td className="muted" style={{ fontSize: '0.82rem' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Calendar size={13} /> {new Date(app.created_at).toLocaleDateString('tr-TR')}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        <button
                          className="btn btn--secondary btn--icon btn--sm"
                          title="Detayları İncele"
                          onClick={() => setSelectedApp(app)}
                        >
                          <Eye size={14} />
                        </button>
                        {app.status === 'pending' && (
                          <>
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              style={{ color: 'var(--accent-success)' }}
                              title="Onayla ve satıcı oluştur"
                              onClick={() => setConfirm({ kind: 'approve', app })}
                            >
                              <Check size={14} />
                            </button>
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              style={{ color: 'var(--accent-danger)' }}
                              title="Reddet"
                              onClick={() => setConfirm({ kind: 'reject', app })}
                            >
                              <X size={14} />
                            </button>
                          </>
                        )}
                        {app.status === 'approved' && (
                          <button
                            className="btn btn--secondary btn--icon btn--sm"
                            style={{ color: 'var(--accent-primary)' }}
                            title="Satıcıyı aktifleştir / sahibini davet et"
                            onClick={() => setInviteFor(app)}
                          >
                            <KeyRound size={14} />
                          </button>
                        )}
                        {canSuspend(app) && (
                          <button
                            className="btn btn--secondary btn--icon btn--sm"
                            title="Askıya al"
                            onClick={() => setConfirm({ kind: 'suspend', app })}
                          >
                            <PauseCircle size={14} />
                          </button>
                        )}
                        {app.status === 'suspended' && (
                          <button
                            className="btn btn--secondary btn--icon btn--sm"
                            style={{ color: 'var(--accent-success)' }}
                            title="Askıdan çıkar"
                            onClick={() => setConfirm({ kind: 'reinstate', app })}
                          >
                            <PlayCircle size={14} />
                          </button>
                        )}
                        <button
                          className="btn btn--secondary btn--icon btn--sm"
                          style={{ color: 'var(--accent-danger)' }}
                          title="Sil"
                          onClick={() => setConfirm({ kind: 'delete', app })}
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
          <Pagination offset={offset} limit={LIMIT} count={filtered.length} onChange={setOffset} />
          </>
        )}
        <p className="muted" style={{ fontSize: '0.78rem', marginTop: 12 }}>
          Onay, başvurudan "beklemede" bir satıcı oluşturur (aynı vergi numaralı satıcı varsa ona bağlar) ve başvuruda
          onaylanan sözleşmeleri satıcıya aktarır. Ardından satıcıyı aktifleştirip mağaza sahibini panele davet edin.
          Reddedilen başvurular 24 saat sonra silinir. Askıya alınan başvuru incelenemez ve silinmez; askıdan çıkarınca
          önceki kararına döner. Askıya almak satıcının kendisini askıya almaz (bunu Satıcılar sayfasından yapın).
        </p>
      </div>

      {/* Detail Modal */}
      {selectedApp && (
        <Modal title={`${selectedApp.kind === 'company' ? 'Firma' : 'Bayilik'} Başvuru Detayı`} onClose={() => setSelectedApp(null)} size="lg">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '20px' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '16px',
                background: 'var(--bg-secondary)',
                padding: '16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-primary)'
              }}
            >
              <div>
                <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>Şirket Unvanı</span>
                <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                  <Building size={14} /> {selectedApp.company_name}
                  <TypeBadge kind={selectedApp.kind} />
                </strong>
              </div>
              <div>
                <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>Yetkili Kişi</span>
                <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                  <User size={14} /> {selectedApp.contact_name}
                </strong>
              </div>
              <div>
                <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>E-posta & Telefon</span>
                <div style={{ marginTop: '4px', fontSize: '0.875rem' }}>
                  <div>{selectedApp.contact_email}</div>
                  <div>{selectedApp.contact_phone}</div>
                </div>
              </div>
              <div>
                <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>Şehir & Vergi</span>
                <div style={{ marginTop: '4px', fontSize: '0.875rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <MapPin size={12} /> {selectedApp.city || '—'}
                  </div>
                  <div>{taxKindLabel(selectedApp.tax_id_kind)}: {selectedApp.tax_id || '—'}</div>
                  {selectedApp.tax_office && <div>Vergi Dairesi: {selectedApp.tax_office}</div>}
                </div>
              </div>
              {selectedApp.iban && (
                <div>
                  <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>IBAN</span>
                  <div style={{ marginTop: '4px', fontSize: '0.875rem', wordBreak: 'break-all' }}>{selectedApp.iban}</div>
                </div>
              )}
              {selectedApp.ref_code && (
                <div>
                  <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>Pazarlamacı Kodu</span>
                  <div style={{ marginTop: '4px', fontSize: '0.875rem', fontFamily: 'monospace' }}>{selectedApp.ref_code}</div>
                </div>
              )}
              <div>
                <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>Sözleşme Onayı</span>
                <div style={{ marginTop: '4px', fontSize: '0.8rem' }}>
                  {selectedApp.contract_accepted ? 'Onaylandı' : 'Onaylanmadı'}
                  {selectedApp.contract_version && (
                    <div className="muted" style={{ wordBreak: 'break-all' }}>{selectedApp.contract_version}</div>
                  )}
                </div>
              </div>
              <div>
                <span className="muted" style={{ fontSize: '0.78rem', display: 'block' }}>Ticari Elektronik İleti İzni</span>
                <div style={{ marginTop: '4px', fontSize: '0.8rem' }}>
                  {marketingConsentStatus(selectedApp).label}
                  {marketingConsentStatus(selectedApp).detail && (
                    <div className="muted">{marketingConsentStatus(selectedApp).detail}</div>
                  )}
                </div>
              </div>
            </div>

            <div>
              <h4 style={{ fontSize: '0.95rem', fontWeight: 600, marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FileText size={16} className="muted" /> Başvuru Notu
              </h4>
              <p style={{ background: 'var(--bg-secondary)', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)', fontSize: '0.9rem', lineHeight: '1.6', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                {selectedApp.note || '—'}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', borderTop: '1px solid var(--border-primary)', paddingTop: '16px', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <span className="muted" style={{ marginRight: '8px' }}>Başvuru Durumu:</span>
                <Badge status={statusBadge(selectedApp.status)} />
                {selectedApp.reviewed_at && (
                  <span className="muted" style={{ fontSize: '0.78rem', marginLeft: 8 }}>{formatDate(selectedApp.reviewed_at)}</span>
                )}
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button className="btn btn--secondary" onClick={() => setSelectedApp(null)}>
                  Kapat
                </button>
                {selectedApp.status === 'pending' && (
                  <>
                    <button className="btn btn--danger" onClick={() => setConfirm({ kind: 'reject', app: selectedApp })}>
                      Reddet
                    </button>
                    <button className="btn btn--primary" onClick={() => setConfirm({ kind: 'approve', app: selectedApp })}>
                      Onayla ve Satıcı Oluştur
                    </button>
                  </>
                )}
                {canSuspend(selectedApp) && (
                  <button className="btn btn--secondary" onClick={() => setConfirm({ kind: 'suspend', app: selectedApp })}>
                    <PauseCircle size={15} /> Askıya Al
                  </button>
                )}
                {selectedApp.status === 'suspended' && (
                  <button className="btn btn--primary" onClick={() => setConfirm({ kind: 'reinstate', app: selectedApp })}>
                    <PlayCircle size={15} /> Askıdan Çıkar
                  </button>
                )}
                {selectedApp.status === 'approved' && (
                  <button className="btn btn--primary" onClick={() => { setInviteFor(selectedApp); setSelectedApp(null) }}>
                    <KeyRound size={15} /> Sahibini Davet Et
                  </button>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {confirm?.kind === 'approve' && (
        <ConfirmDialog
          title="Başvuruyu Onayla"
          message={`"${confirm.app.company_name}" onaylanacak ve başvurudan "beklemede" bir satıcı oluşturulacak. Karar geri alınamaz.`}
          confirmLabel="Onayla"
          loading={reviewMutation.isPending}
          onConfirm={() => reviewMutation.mutate({ app: confirm.app, decision: 'approved' })}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'reject' && (
        <ConfirmDialog
          title="Başvuruyu Reddet"
          message={`"${confirm.app.company_name}" reddedilecek. Karar geri alınamaz; kayıt 24 saat sonra silinir.`}
          confirmLabel="Reddet"
          danger
          loading={reviewMutation.isPending}
          onConfirm={() => reviewMutation.mutate({ app: confirm.app, decision: 'rejected', note: rejectNote.trim() })}
          onCancel={() => { setConfirm(null); setRejectNote('') }}
        >
          <textarea
            rows={3}
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="Ret gerekçesi (iç not, isteğe bağlı)"
            style={{ width: '100%', marginTop: 12 }}
          />
        </ConfirmDialog>
      )}

      {confirm?.kind === 'suspend' && (
        <ConfirmDialog
          title="Başvuruyu Askıya Al"
          message={`"${confirm.app.company_name}" askıya alınacak. Askıdayken incelenemez; askıdan çıkarınca önceki kararına döner. Başvurudan oluşmuş satıcı etkilenmez.`}
          confirmLabel="Askıya Al"
          loading={moveMutation.isPending}
          onConfirm={() => moveMutation.mutate({ app: confirm.app, action: 'suspend', note: suspendNote.trim() || undefined })}
          onCancel={() => { setConfirm(null); setSuspendNote('') }}
        >
          <textarea
            rows={3}
            value={suspendNote}
            onChange={(e) => setSuspendNote(e.target.value)}
            placeholder="Not (isteğe bağlı; yazılırsa başvurunun notunun yerine geçer)"
            style={{ width: '100%', marginTop: 12 }}
          />
        </ConfirmDialog>
      )}
      {confirm?.kind === 'reinstate' && (
        <ConfirmDialog
          title="Askıdan Çıkar"
          message={`"${confirm.app.company_name}" askıdan çıkarılacak ve önceki durumuna (onaylı ya da beklemede) dönecek.`}
          confirmLabel="Askıdan Çıkar"
          loading={moveMutation.isPending}
          onConfirm={() => moveMutation.mutate({ app: confirm.app, action: 'reinstate' })}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'delete' && (
        <ConfirmDialog
          title="Başvuruyu Sil"
          message={`"${confirm.app.company_name}" başvurusu kalıcı olarak silinecek; bir satıcıya bağlanmamış sözleşme onayları da silinir. Başvurudan oluşmuş satıcı ve onun sözleşme kayıtları kalır. Bu işlem geri alınamaz.`}
          confirmLabel="Sil"
          danger
          loading={moveMutation.isPending}
          onConfirm={() => moveMutation.mutate({ app: confirm.app, action: 'delete' })}
          onCancel={() => setConfirm(null)}
        />
      )}

      {inviteFor && <OwnerInviteModal app={inviteFor} onClose={() => setInviteFor(null)} />}
    </>
  )
}

/**
 * Onaylanan başvurunun satıcısını bulur (vergi no eşleşmesi), isteğe bağlı aktifleştirir ve
 * mağaza sahibini başvurudaki e-postayla panele davet eder (POST /sellers/{id}/users).
 */
function OwnerInviteModal({ app, onClose }: { app: Application; onClose: () => void }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [email, setEmail] = useState(app.contact_email)
  const [activate, setActivate] = useState(true)
  const [link, setLink] = useState<string | null>(null)

  const { data: sellers, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['sellers'],
    queryFn: () => api.get<Seller[]>('/admin/v1/marketplace/sellers'),
  })
  const seller = (sellers ?? []).find((s) => s.tax_number && s.tax_number === app.tax_id) ?? null

  const run = useMutation({
    mutationFn: async () => {
      if (!seller) throw new Error('Satıcı bulunamadı.')
      if (activate && seller.status !== 'active') {
        await api.post(`/admin/v1/marketplace/sellers/${seller.id}/status`, { status: 'active' })
      }
      return api.post<InviteResult>(`/admin/v1/marketplace/sellers/${seller.id}/users`, {
        email: email.trim(),
        is_owner: true,
      })
    },
    onSuccess: (r) => {
      setLink(r.reset_link ?? null)
      notify(r.invited
        ? 'Mağaza sahibi davet edildi; şifre belirleme bağlantısı e-posta ile gönderildi.'
        : 'Hesap zaten vardı; mağaza sahibi olarak bağlandı.')
      qc.invalidateQueries({ queryKey: ['sellers'] })
      qc.invalidateQueries({ queryKey: ['seller-overview'] })
    },
    onError: (e: Error) => {
      notify(e.message, 'error')
      qc.invalidateQueries({ queryKey: ['sellers'] })
    },
  })

  return (
    <Modal
      title={`Satıcıyı Hazırla: ${app.company_name}`}
      onClose={run.isPending ? () => {} : onClose}
      footer={
        <>
          <button className="btn btn--secondary" onClick={onClose} disabled={run.isPending}>Kapat</button>
          {!link && (
            <button className="btn btn--primary" disabled={!seller || run.isPending || !email.includes('@')} onClick={() => run.mutate()}>
              <KeyRound size={15} /> {run.isPending ? 'Gönderiliyor...' : activate && seller?.status !== 'active' ? 'Aktifleştir ve Davet Et' : 'Davet Et'}
            </button>
          )}
        </>
      }
    >
      {isLoading ? <LoadingState label="Satıcı aranıyor..." />
        : isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        : !seller ? (
          <p style={{ color: 'var(--accent-warning)', fontSize: '0.88rem' }}>
            Bu başvurunun vergi numarasıyla ({app.tax_id}) eşleşen satıcı bulunamadı. Satıcılar sayfasından kontrol edin.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <strong>{seller.name}</strong>
              <Badge status={seller.status === 'active' ? { label: 'Aktif', variant: 'success' } : seller.status === 'suspended' ? { label: 'Askıda', variant: 'danger' } : { label: 'Beklemede', variant: 'warning' }} />
              <Link to={`/sellers/${seller.id}`} style={{ color: 'var(--accent-primary)', fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                Satıcı detayı <ArrowRight size={13} />
              </Link>
            </div>
            {!link && (
              <>
                {seller.status !== 'active' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                    <input type="checkbox" checked={activate} onChange={(e) => setActivate(e.target.checked)} />
                    Satıcıyı aktifleştir (satışa açılır)
                  </label>
                )}
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>Mağaza sahibinin e-postası</span>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </label>
                <p className="muted" style={{ fontSize: '0.78rem' }}>
                  Bu adrese mağaza sahibi hesabı açılır ve şifre belirleme bağlantısı gönderilir. Ekip üyelerini sahibi kendi panelinden ekler.
                </p>
              </>
            )}
            {link && (
              <div style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '14px 16px' }}>
                <div className="muted" style={{ fontSize: '0.76rem', marginBottom: '6px' }}>
                  Şifre belirleme bağlantısı (72 saat geçerli, tek kullanımlık; e-posta ulaşmazsa elle iletebilirsiniz):
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <code style={{ background: '#0f172a', color: '#fff', padding: '5px 12px', borderRadius: '6px', fontSize: '0.78rem', wordBreak: 'break-all', flex: 1 }}>{link}</code>
                  <button className="btn btn--secondary btn--icon btn--sm" title="Kopyala"
                    onClick={() => { navigator.clipboard?.writeText(link); notify('Bağlantı kopyalandı.') }}>
                    <Copy size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
    </Modal>
  )
}
