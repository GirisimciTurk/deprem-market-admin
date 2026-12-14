import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Store,
  Search,
  Plus,
  Pencil,
  Check,
  Ban,
  Trash2,
  Home,
  Wallet,
  Star,
  ArrowRight,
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
import type { StatusMeta } from '../../lib/statusLabels'
import type { ScorecardComparisonRow } from '../../lib/scorecard'
import { bpsLabel, type Seller, type SellerStatus } from './seller-detail-types'
import { paymentAccountStatus } from '../../lib/payment-account'
import { OrdersTab } from './seller-orders-tab'

const LIMIT = 20

interface SellerForm {
  name: string
  handle: string
  legal_name: string
  email: string
  phone: string
  tax_number: string
  tax_office: string
  iban: string
  account_holder: string
  /** Yüzde olarak girilir, baz puan olarak gönderilir. */
  commission_rate: number
  status: SellerStatus
}

const EMPTY_FORM: SellerForm = {
  name: '',
  handle: '',
  legal_name: '',
  email: '',
  phone: '',
  tax_number: '',
  tax_office: '',
  iban: '',
  account_holder: '',
  commission_rate: 8,
  status: 'active',
}

function statusBadge(status: SellerStatus): StatusMeta {
  if (status === 'active') return { label: 'Aktif', variant: 'success' }
  if (status === 'suspended') return { label: 'Askıda', variant: 'danger' }
  return { label: 'Beklemede', variant: 'warning' }
}

/** Mağaza adından vitrin adresi (handle) üretir: Türkçe harfleri sadeleştirir, boşlukları tire yapar. */
function slugify(name: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u' }
  return name
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıiöşü]/g, (c) => map[c] ?? c)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

type Confirm = { kind: 'suspend' | 'delete'; seller: Seller } | null

export default function Sellers() {
  const { notify } = useToast()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [editing, setEditing] = useState<Seller | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<SellerForm>(EMPTY_FORM)
  const [payoutSeller, setPayoutSeller] = useState<Seller | null>(null)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const debounced = useDebounce(search)

  // gobit satıcı listesini sayfalamadan tek seferde verir; arama, filtre ve sayfa burada.
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['sellers'],
    queryFn: () => api.get<Seller[]>('/admin/v1/marketplace/sellers'),
  })

  // Puan sütunu için karne karşılaştırması (yayındaki mağaza yorumlarının ortalaması).
  const { data: cards } = useQuery({
    queryKey: ['seller-scorecards', ''],
    queryFn: () => api.get<{ items: ScorecardComparisonRow[]; total: number }>('/admin/v1/marketplace/seller-scorecards'),
    staleTime: 5 * 60 * 1000,
  })
  const ratingOf = useMemo(() => {
    const m = new Map<string, { avg: number; count: number }>()
    for (const r of cards?.items ?? []) if (r.rating_count > 0) m.set(r.seller_id, { avg: r.rating_avg, count: r.rating_count })
    return m
  }, [cards])

  const filtered = useMemo(() => {
    const q = debounced.trim().toLocaleLowerCase('tr-TR')
    return (data ?? []).filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false
      if (!q) return true
      return [s.name, s.legal_name, s.email, s.handle, s.tax_number]
        .some((v) => (v ?? '').toLocaleLowerCase('tr-TR').includes(q))
    })
  }, [data, debounced, statusFilter])
  const sellers = filtered.slice(offset, offset + LIMIT)

  function invalidate() {
    qc.invalidateQueries({ queryKey: ['sellers'] })
    qc.invalidateQueries({ queryKey: ['seller-overview'] })
    qc.invalidateQueries({ queryKey: ['seller-scorecards'] })
  }

  const saveMutation = useMutation({
    mutationFn: async ({ seller, f }: { seller: Seller | null; f: SellerForm }) => {
      const rate = Math.round(Number(f.commission_rate) * 100)
      let saved: Seller
      if (seller) {
        saved = await api.patch<Seller>(`/admin/v1/marketplace/sellers/${seller.id}`, {
          name: f.name.trim(),
          legal_name: f.legal_name.trim(),
          email: f.email.trim(),
          phone: f.phone.trim(),
          tax_number: f.tax_number.trim(),
          tax_office: f.tax_office.trim(),
          iban: f.iban.replace(/\s+/g, '').toUpperCase(),
          account_holder: f.account_holder.trim(),
          ...(seller.is_house ? {} : { commission_rate_bps: rate }),
        })
      } else {
        saved = await api.post<Seller>('/admin/v1/marketplace/sellers', {
          handle: f.handle.trim() || slugify(f.name),
          name: f.name.trim(),
          legal_name: f.legal_name.trim(),
          email: f.email.trim(),
          phone: f.phone.trim(),
          tax_number: f.tax_number.trim(),
          tax_office: f.tax_office.trim(),
          iban: f.iban.replace(/\s+/g, '').toUpperCase(),
          account_holder: f.account_holder.trim(),
          commission_rate_bps: rate,
        })
      }
      // Durum ayrı uçtan yazılır; yeni satıcı "beklemede" doğar.
      if (saved.status !== f.status) {
        saved = await api.post<Seller>(`/admin/v1/marketplace/sellers/${saved.id}/status`, { status: f.status })
      }
      return saved
    },
    onSuccess: (_r, vars) => {
      notify(vars.seller ? 'Satıcı güncellendi.' : 'Satıcı oluşturuldu.')
      invalidate()
      closeForm()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: SellerStatus }) =>
      api.post<Seller>(`/admin/v1/marketplace/sellers/${id}/status`, { status }),
    onSuccess: (_r, vars) => {
      notify(vars.status === 'active' ? 'Satıcı aktifleştirildi.' : 'Satıcı askıya alındı.')
      setConfirm(null)
      invalidate()
    },
    onError: (e: Error) => {
      setConfirm(null)
      notify(e.message, 'error')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      api.delete<{ id: string; deleted: boolean; products_deleted: number; accounts_deleted: number }>(`/admin/v1/marketplace/sellers/${id}`),
    onSuccess: (r) => {
      notify(`Satıcı silindi (${r.products_deleted} ürün, ${r.accounts_deleted} panel hesabı).`)
      setConfirm(null)
      invalidate()
    },
    onError: (e: Error) => {
      setConfirm(null)
      notify(e.message, 'error')
    },
  })

  function openCreate() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setCreating(true)
  }

  function openEdit(s: Seller) {
    setCreating(false)
    setEditing(s)
    setForm({
      name: s.name,
      handle: s.handle,
      legal_name: s.legal_name,
      email: s.email,
      phone: s.phone,
      tax_number: s.tax_number,
      tax_office: s.tax_office,
      iban: s.iban,
      account_holder: s.account_holder,
      commission_rate: s.commission_rate_bps / 100,
      status: s.status,
    })
  }

  function closeForm() {
    setCreating(false)
    setEditing(null)
    setForm(EMPTY_FORM)
  }

  function handleSubmit() {
    if (!form.name.trim()) {
      notify('Satıcı adı zorunludur.', 'error')
      return
    }
    const rate = Number(form.commission_rate)
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      notify('Komisyon oranı 0 ile 100 arasında olmalıdır.', 'error')
      return
    }
    if (!editing && !(form.handle.trim() || slugify(form.name))) {
      notify('Vitrin adresi (handle) üretilemedi; elle girin.', 'error')
      return
    }
    saveMutation.mutate({ seller: editing, f: form })
  }

  const formOpen = creating || !!editing

  return (
    <>
      <Header title="Satıcılar" subtitle="Pazar yerindeki bayileri yönetin, komisyon ve durumlarını düzenleyin" />

      <div style={{ padding: '24px' }}>
        {/* Toolbar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: '220px' }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Satıcı adı, e-posta, unvan veya vergi no ara..."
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
            <option value="pending">Beklemede</option>
            <option value="active">Aktif</option>
            <option value="suspended">Askıda</option>
          </select>
          <button className="btn btn--primary" onClick={openCreate}>
            <Plus size={16} /> Satıcı Ekle
          </button>
        </div>

        {/* Content */}
        {isLoading ? (
          <LoadingState label="Satıcılar yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : sellers.length === 0 ? (
          <EmptyState
            icon={<Store size={26} />}
            title="Satıcı bulunamadı"
            description={search || statusFilter ? 'Filtreye uygun satıcı yok.' : 'Henüz satıcı eklenmemiş. "Satıcı Ekle" ile başlayın.'}
          />
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th>Satıcı</th>
                    <th>İletişim</th>
                    <th>Komisyon</th>
                    <th>Puan</th>
                    <th>Durum</th>
                    <th style={{ textAlign: 'right' }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {sellers.map((s) => {
                    const r = ratingOf.get(s.id)
                    return (
                      <tr key={s.id}>
                        <td>
                          <div>
                            <Link
                              to={`/sellers/${s.id}`}
                              style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px', color: 'inherit' }}
                              className="seller-name-link"
                            >
                              {s.is_house ? <Home size={14} className="muted" /> : <Store size={14} className="muted" />}
                              {s.name}
                              {s.is_house && <Badge status={{ label: 'Ana Mağaza', variant: 'info' }} />}
                            </Link>
                            <div className="muted" style={{ fontSize: '0.78rem', marginTop: '2px' }}>
                              /{s.handle}{s.tax_number ? ` · VKN: ${s.tax_number}` : ''}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.85rem' }}>
                            <div>{s.email || <span className="muted">—</span>}</div>
                            <div className="muted" style={{ fontSize: '0.78rem' }}>{s.phone || ''}</div>
                          </div>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.875rem' }}>{bpsLabel(s.commission_rate_bps)}</span>
                        </td>
                        <td>
                          {r ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.875rem' }}>
                              <Star size={13} style={{ fill: 'var(--accent-warning)', color: 'var(--accent-warning)' }} />
                              {r.avg.toFixed(1)} <span className="muted">({r.count})</span>
                            </span>
                          ) : (
                            <span className="muted" style={{ fontSize: '0.85rem' }}>—</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                            <Badge status={statusBadge(s.status)} />
                            {s.payment_status && (
                              <Link to={`/sellers/${s.id}?tab=payment`} title="iyzico ödeme hesabı">
                                <Badge status={{ ...paymentAccountStatus(s.payment_status), label: `iyzico: ${paymentAccountStatus(s.payment_status).label}` }} />
                              </Link>
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                            <button
                              className="btn btn--primary btn--sm"
                              title="Detaylı Yönetim"
                              onClick={() => navigate(`/sellers/${s.id}`)}
                            >
                              Detay <ArrowRight size={13} />
                            </button>
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              title="Ödemeler / Siparişler"
                              onClick={() => setPayoutSeller(s)}
                            >
                              <Wallet size={14} />
                            </button>
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              title="Düzenle"
                              onClick={() => openEdit(s)}
                            >
                              <Pencil size={14} />
                            </button>
                            {s.status !== 'active' && (
                              <button
                                className="btn btn--secondary btn--icon btn--sm"
                                style={{ color: 'var(--accent-success)' }}
                                title="Aktifleştir"
                                disabled={statusMutation.isPending}
                                onClick={() => statusMutation.mutate({ id: s.id, status: 'active' })}
                              >
                                <Check size={14} />
                              </button>
                            )}
                            {s.status === 'active' && !s.is_house && (
                              <button
                                className="btn btn--secondary btn--icon btn--sm"
                                style={{ color: 'var(--accent-warning)' }}
                                title="Askıya Al"
                                onClick={() => setConfirm({ kind: 'suspend', seller: s })}
                              >
                                <Ban size={14} />
                              </button>
                            )}
                            {!s.is_house && (
                              <button
                                className="btn btn--secondary btn--icon btn--sm"
                                style={{ color: 'var(--accent-danger)' }}
                                title="Sil"
                                onClick={() => setConfirm({ kind: 'delete', seller: s })}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination offset={offset} limit={LIMIT} count={filtered.length} onChange={setOffset} />
          </>
        )}
      </div>

      {/* Create / Edit Modal */}
      {formOpen && (
        <Modal
          title={editing ? `Satıcıyı Düzenle: ${editing.name}` : 'Yeni Satıcı'}
          onClose={closeForm}
          size="lg"
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn--secondary" onClick={closeForm}>İptal</button>
              <button className="btn btn--primary" onClick={handleSubmit} disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Kaydediliyor...' : 'Kaydet'}
              </button>
            </div>
          }
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            <Field label="Satıcı Adı *">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Görünen ad" />
            </Field>
            <Field label={editing ? 'Vitrin Adresi' : 'Vitrin Adresi (boşsa addan üretilir)'}>
              <input
                value={form.handle}
                disabled={!!editing}
                onChange={(e) => setForm({ ...form, handle: e.target.value })}
                placeholder={slugify(form.name) || 'magaza-adi'}
              />
            </Field>
            <Field label="Yasal Unvan">
              <input value={form.legal_name} onChange={(e) => setForm({ ...form, legal_name: e.target.value })} placeholder="Ticari unvan" />
            </Field>
            <Field label="E-posta">
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="ornek@firma.com" />
            </Field>
            <Field label="Telefon">
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="05XX XXX XX XX" />
            </Field>
            <Field label="Vergi / TC No">
              <input value={form.tax_number} onChange={(e) => setForm({ ...form, tax_number: e.target.value })} />
            </Field>
            <Field label="Vergi Dairesi">
              <input value={form.tax_office} onChange={(e) => setForm({ ...form, tax_office: e.target.value })} />
            </Field>
            <Field label={editing?.is_house ? 'Komisyon (%) — ana mağaza her zaman %0' : 'Komisyon (%) — standart %8 + KDV'}>
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                disabled={!!editing?.is_house}
                value={form.commission_rate}
                onChange={(e) => setForm({ ...form, commission_rate: Number(e.target.value) })}
              />
            </Field>
            <Field label="IBAN">
              <input value={form.iban} onChange={(e) => setForm({ ...form, iban: e.target.value })} placeholder="TR.." />
            </Field>
            <Field label="Hesap Sahibi">
              <input value={form.account_holder} onChange={(e) => setForm({ ...form, account_holder: e.target.value })} />
            </Field>
            <Field label="Durum">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as SellerStatus })}>
                <option value="pending">Beklemede</option>
                <option value="active">Aktif</option>
                <option value="suspended">Askıda</option>
              </select>
            </Field>
          </div>
          {!editing && (
            <p className="muted" style={{ fontSize: '0.78rem', marginTop: '14px' }}>
              Satıcı oluşturulduktan sonra detay sayfasındaki "Bilgiler & Ayarlar" sekmesinden mağaza sahibini panele davet edin.
            </p>
          )}
        </Modal>
      )}

      {/* Payout / Orders Modal */}
      {payoutSeller && (
        <Modal title={`Ödemeler / Siparişler: ${payoutSeller.name}`} onClose={() => setPayoutSeller(null)} size="lg">
          <OrdersTab sellerId={payoutSeller.id} sellerName={payoutSeller.name} />
        </Modal>
      )}

      {confirm?.kind === 'suspend' && (
        <ConfirmDialog
          title="Satıcıyı Askıya Al"
          message={`"${confirm.seller.name}" satıcısını askıya almak istediğinize emin misiniz? Satışları durur.`}
          confirmLabel="Askıya Al"
          danger
          loading={statusMutation.isPending}
          onConfirm={() => statusMutation.mutate({ id: confirm.seller.id, status: 'suspended' })}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'delete' && (
        <ConfirmDialog
          title="Satıcıyı Sil"
          message={`"${confirm.seller.name}" kalıcı olarak silinecek; ürünleri ve panel hesapları da silinir. Sipariş, ödeme, yorum veya talep geçmişi olan satıcı silinemez — onu askıya alın.`}
          confirmLabel="Kalıcı Olarak Sil"
          danger
          loading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(confirm.seller.id)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>{label}</span>
      {children}
    </label>
  )
}
