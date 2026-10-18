import { useState } from 'react'
import { useQuery, useQueries, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Percent, Plus, Trash2, Search, Tag, Power, Pencil } from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Pagination from '../../components/ui/Pagination'
import TruncatedNote from '../../components/ui/TruncatedNote'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api } from '../../lib/api'
import type { ScanPage } from '../../lib/types'
import { promotionStatus } from '../../lib/statusLabels'
import { toMinor } from '../../lib/format'
import PromotionEditor from './PromotionEditor'
import { discountLabel, targetLabel, type Promotion } from './promotion-types'

const LIMIT = 20

// Kuponlar gobit'in promosyon modülündedir. Bir kupon iki kayıttır: promosyonun
// kendisi (kod, durum, kullanım sınırı) ve uygulama yöntemi (indirim türü ve
// değeri). Yüzde değerler baz puan (1000 = %10), sabit tutarlar kuruş gider.
// Liste pazaryeri ucundan okunur (gobit'in panel yüzeyi): her satır indirimi ve
// kurallarıyla gelir. Durum geçişi korumalı uçtan yapılır (okunan durum `from`
// olarak gider; arada değiştiyse 409). İndirim ve kurallar düzenleyicide gobit'in
// kendi uçlarıyla yazılır.
//
// Eski kuponlar: önceki panel indirimi promosyonun notuna (metadata.discount)
// da yazıyordu. İndirimi okunamayan satırda o not gobit'in kaydından okunur.

export default function Promotions() {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const debounced = useDebounce(search)
  const [statusFilter, setStatusFilter] = useState('')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Promotion | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)

  // Create form
  const [code, setCode] = useState('')
  const [type, setType] = useState<'percentage' | 'fixed'>('percentage')
  const [value, setValue] = useState('')
  const [usageLimit, setUsageLimit] = useState('')

  const term = debounced.trim()
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['promotions', statusFilter, term, offset],
    queryFn: () =>
      api.get<ScanPage<Promotion>>('/admin/v1/marketplace/promotions', {
        limit: LIMIT,
        offset,
        status: statusFilter || undefined,
        q: term || undefined,
      }),
    placeholderData: keepPreviousData,
  })
  const promotions = data?.items ?? []

  // Eski kuponlar için yedek: indirimi okunamayan satırın notu (metadata.discount).
  const legacy = useQueries({
    queries: promotions
      .filter((p) => !p.application_method)
      .map((p) => ({
        queryKey: ['promotion-metadata', p.id],
        queryFn: () => api.get<{ id: string; metadata?: Record<string, string> | null }>(`/admin/v1/promotions/${p.id}`),
        staleTime: 5 * 60_000,
        retry: false,
      })),
  })
  const legacyDiscount = (id: string) => legacy.find((q) => q.data?.id === id)?.data?.metadata?.discount

  const createMutation = useMutation({
    mutationFn: async () => {
      const num = parseFloat(value.replace(',', '.'))
      const limit = parseInt(usageLimit, 10)
      const promo = await api.post<{ id: string }>('/admin/v1/promotions', {
        code: code.trim().toUpperCase(),
        type: 'standard',
        status: 'active',
        is_automatic: false,
        ...(limit > 0 ? { usage_limit: limit } : {}),
      })
      try {
        await api.put(`/admin/v1/promotions/${promo.id}/application-method`, {
          type,
          target_type: 'order',
          allocation: 'across',
          // Yüzde → baz puan (10 → 1000), sabit → kuruş.
          value: type === 'percentage' ? Math.round(num * 100) : toMinor(num),
          ...(type === 'fixed' ? { currency_code: 'TRY' } : {}),
        })
      } catch (e) {
        // Yöntemsiz kupon indirim vermez: yarım kalan kaydı geri al.
        await api.delete(`/admin/v1/promotions/${promo.id}`).catch(() => undefined)
        throw e
      }
    },
    onSuccess: () => {
      notify('Promosyon oluşturuldu.')
      qc.invalidateQueries({ queryKey: ['promotions'] })
      setIsCreateOpen(false)
      setCode('')
      setValue('')
      setUsageLimit('')
      setType('percentage')
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const toggleMutation = useMutation({
    mutationFn: (p: Promotion) =>
      api.post(`/admin/v1/marketplace/promotions/${p.id}/status`, {
        from: p.status,
        to: p.status === 'active' ? 'inactive' : 'active',
      }),
    onSuccess: () => {
      notify('Promosyon durumu güncellendi.')
      qc.invalidateQueries({ queryKey: ['promotions'] })
    },
    onError: (e: Error) => {
      notify(e.message, 'error')
      // 409: kupon arada değişmiş; güncel durumu göster.
      qc.invalidateQueries({ queryKey: ['promotions'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/v1/promotions/${id}`),
    onSuccess: () => {
      notify('Promosyon silindi.')
      setDeleteTarget(null)
      qc.invalidateQueries({ queryKey: ['promotions'] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    const num = parseFloat(value.replace(',', '.'))
    if (!code.trim() || !value || Number.isNaN(num) || num <= 0) {
      notify('Kupon kodu ve geçerli bir değer girin.', 'error')
      return
    }
    if (type === 'percentage' && num > 100) {
      notify('Yüzde indirim en çok %100 olabilir.', 'error')
      return
    }
    createMutation.mutate()
  }

  return (
    <>
      <Header
        title="Promosyonlar & Kuponlar"
        subtitle="İndirim kuponları oluşturun ve yönetin"
        actions={
          <button className="btn btn--primary" onClick={() => setIsCreateOpen(true)}>
            <Plus size={16} /> Kupon Oluştur
          </button>
        }
      />

      <div style={{ padding: '24px' }}>
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: '220px' }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Kupon kodu ara..."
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
            style={{ width: 'auto', minWidth: 160 }}
          >
            <option value="">Tüm Durumlar</option>
            <option value="active">Aktif</option>
            <option value="inactive">Pasif</option>
            <option value="draft">Taslak</option>
          </select>
        </div>

        <TruncatedNote show={data?.truncated} />

        {isLoading ? (
          <LoadingState label="Promosyonlar yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : promotions.length === 0 ? (
          <EmptyState
            icon={<Percent size={26} />}
            title="Promosyon bulunamadı"
            description={term || statusFilter ? 'Aramaya uygun kupon yok.' : 'Henüz kupon oluşturulmamış. "Kupon Oluştur" ile başlayın.'}
          />
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th>Kupon Kodu</th>
                    <th>İndirim</th>
                    <th>Kurallar</th>
                    <th>Tür</th>
                    <th>Kullanım</th>
                    <th>Durum</th>
                    <th style={{ textAlign: 'right' }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {promotions.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <span style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Tag size={14} className="muted" /> {p.code || '—'}
                        </span>
                      </td>
                      <td>
                        {p.application_method ? (
                          <>
                            <strong>{discountLabel(p.application_method)}</strong>
                            <div className="muted" style={{ fontSize: '0.74rem' }}>
                              {targetLabel(p.application_method.target_type)}
                            </div>
                          </>
                        ) : legacyDiscount(p.id) ? (
                          <strong title="Eski kayıt: indirim notundan okundu">{legacyDiscount(p.id)}</strong>
                        ) : (
                          <span className="muted" title="Kupon indirim vermiyor">—</span>
                        )}
                      </td>
                      <td className="muted" style={{ fontSize: '0.8rem' }}>
                        {p.rules.length === 0
                          ? 'Yok'
                          : p.rules.map((r) => `${r.attribute} (${r.values.length})`).join(', ')}
                      </td>
                      <td className="muted">{p.is_automatic ? 'Otomatik' : 'Kod ile'}</td>
                      <td className="muted nowrap">
                        {p.usage_count}
                        {p.usage_limit != null ? ` / ${p.usage_limit}` : ''}
                      </td>
                      <td><Badge status={promotionStatus(p.status)} /></td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          <button
                            className="btn btn--secondary btn--icon btn--sm"
                            title="İndirim ve kuralları düzenle"
                            onClick={() => setEditId(p.id)}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            className="btn btn--secondary btn--icon btn--sm"
                            title={p.status === 'active' ? 'Pasifleştir' : 'Aktifleştir'}
                            disabled={toggleMutation.isPending}
                            onClick={() => toggleMutation.mutate(p)}
                          >
                            <Power size={14} />
                          </button>
                          <button
                            className="btn btn--danger btn--icon btn--sm"
                            title="Sil"
                            disabled={deleteMutation.isPending}
                            onClick={() => setDeleteTarget(p)}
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

      {editId && <PromotionEditor promotionId={editId} onClose={() => setEditId(null)} />}

      {isCreateOpen && (
        <Modal title="Yeni Kupon Oluştur" onClose={() => setIsCreateOpen(false)}>
          <form onSubmit={handleCreate}>
            <div className="field">
              <label className="field__label">Kupon Kodu <span style={{ color: 'var(--accent-danger)' }}>*</span></label>
              <input type="text" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="Örn: AFET15" />
            </div>
            <div className="settings-form-row settings-form-row-2col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="field">
                <label className="field__label">İndirim Türü</label>
                <select value={type} onChange={(e) => setType(e.target.value as 'percentage' | 'fixed')}>
                  <option value="percentage">Yüzde (%)</option>
                  <option value="fixed">Sabit Tutar (₺)</option>
                </select>
              </div>
              <div className="field">
                <label className="field__label">Değer <span style={{ color: 'var(--accent-danger)' }}>*</span></label>
                <input type="number" min="0" step="0.01" required value={value} onChange={(e) => setValue(e.target.value)} placeholder={type === 'percentage' ? '10' : '100'} />
              </div>
            </div>
            <div className="field">
              <label className="field__label">Kullanım Sınırı</label>
              <input type="number" min="1" step="1" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} placeholder="Boş = sınırsız" />
            </div>
            <p className="muted" style={{ fontSize: '0.8rem', marginTop: 4 }}>
              {type === 'percentage' ? 'Sipariş toplamına yüzde indirim uygulanır.' : 'Sipariş toplamından sabit tutar (TRY) düşülür.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '24px', borderTop: '1px solid var(--border-primary)', paddingTop: '16px' }}>
              <button type="button" className="btn btn--secondary" onClick={() => setIsCreateOpen(false)}>İptal</button>
              <button type="submit" className="btn btn--primary" disabled={createMutation.isPending}>Kuponu Oluştur</button>
            </div>
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Kuponu Sil"
          message={`"${deleteTarget.code}" kuponu silinecek; kod artık kabul edilmez. Emin misiniz?`}
          confirmLabel="Sil"
          danger
          loading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  )
}
