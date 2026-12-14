import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Percent, Save, Trash2, Info, Calculator } from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState, EmptyState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { api } from '../../lib/api'

interface CommissionRule {
  category_id: string
  /** Boş: kural, artık var olmayan bir kategoriye ait (yalnız kaldırılabilir). */
  category_name: string
  /** Baz puan (1250 = %12,5); null = kural yok, satıcının oranı geçerli. */
  rate_bps: number | null
}

interface RulesResponse {
  items: CommissionRule[]
  total: number
}

const pct = (bps: number) => (bps / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })
const categoryLabel = (r: CommissionRule) => r.category_name || `Silinmiş kategori (${r.category_id})`

export default function CommissionRules() {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [removing, setRemoving] = useState<CommissionRule | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['commission-rules'],
    queryFn: () => api.get<RulesResponse>('/admin/v1/marketplace/commission-rules'),
  })
  const rules = data?.items ?? []

  const saveMutation = useMutation({
    mutationFn: ({ categoryId, rateBps }: { categoryId: string; rateBps: number }) =>
      api.put(`/admin/v1/marketplace/commission-rules/${encodeURIComponent(categoryId)}`, { rate_bps: rateBps }),
    onSuccess: (_r, vars) => {
      notify('Komisyon oranı güncellendi.')
      setDrafts((d) => {
        const next = { ...d }
        delete next[vars.categoryId]
        return next
      })
      qc.invalidateQueries({ queryKey: ['commission-rules'] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const deleteMutation = useMutation({
    mutationFn: (categoryId: string) =>
      api.delete<{ category_id: string; deleted: boolean }>(`/admin/v1/marketplace/commission-rules/${encodeURIComponent(categoryId)}`),
    onSuccess: (_r, categoryId) => {
      notify('Kategori oranı kaldırıldı (satıcı oranına döndü).')
      setRemoving(null)
      setDrafts((d) => {
        const next = { ...d }
        delete next[categoryId]
        return next
      })
      qc.invalidateQueries({ queryKey: ['commission-rules'] })
    },
    onError: (e: Error) => {
      setRemoving(null)
      notify(e.message, 'error')
    },
  })

  function draftValue(rule: CommissionRule): string {
    const draft = drafts[rule.category_id]
    if (draft !== undefined) return draft
    return rule.rate_bps != null ? String(rule.rate_bps / 100) : ''
  }

  function handleSave(rule: CommissionRule) {
    const raw = draftValue(rule).trim()
    if (raw === '') {
      notify('Lütfen bir komisyon oranı girin.', 'error')
      return
    }
    const rate = Number(raw.replace(',', '.'))
    if (Number.isNaN(rate) || rate < 0 || rate > 100) {
      notify('Komisyon oranı 0 ile 100 arasında olmalıdır.', 'error')
      return
    }
    saveMutation.mutate({ categoryId: rule.category_id, rateBps: Math.round(rate * 100) })
  }

  return (
    <>
      <Header title="Komisyon Oranları" subtitle="Standart komisyon tüm kategorilerde %8 + KDV; istisnai kategori oranlarını buradan yönetin" />

      <div style={{ padding: '24px' }}>
        {/* Info note */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-primary)',
            borderRadius: 'var(--radius-md)',
            padding: '14px 16px',
            marginBottom: '20px',
            fontSize: '0.85rem',
            color: 'var(--text-secondary)',
            lineHeight: 1.5,
          }}
        >
          <Info size={18} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--accent-primary)' }} />
          <span>
            Sözleşmedeki (EK-1) standart komisyon tüm kategorilerde %8 + KDV'dir; kategori oranı yalnızca istisnai durumlar içindir.
            Bir kategoriye oran belirlerseniz o kategorideki ürünler için bu oran geçerli olur; oran belirlenmeyen
            kategorilerde satıcının kendi komisyon oranı kullanılır (ana mağaza her zaman %0).
          </span>
        </div>

        {/* Content */}
        {isLoading ? (
          <LoadingState label="Komisyon oranları yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : rules.length === 0 ? (
          <EmptyState
            icon={<Calculator size={26} />}
            title="Kategori bulunamadı"
            description="Henüz komisyon oranı belirlenebilecek bir kategori yok."
          />
        ) : (
          <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
            <table>
              <thead>
                <tr>
                  <th>Kategori</th>
                  <th>Komisyon Oranı</th>
                  <th style={{ textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => {
                  const pending = saveMutation.isPending || deleteMutation.isPending
                  return (
                    <tr key={rule.category_id}>
                      <td style={{ fontWeight: 600 }} className={rule.category_name ? undefined : 'muted'}>{categoryLabel(rule)}</td>
                      <td>
                        {rule.rate_bps != null ? (
                          <Badge status={{ label: `%${pct(rule.rate_bps)}`, variant: 'info' }} />
                        ) : (
                          <span className="muted" style={{ fontSize: '0.85rem' }}>Satıcı oranı</span>
                        )}
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Percent size={13} className="muted" />
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={0.5}
                              placeholder="Satıcı oranı"
                              value={draftValue(rule)}
                              onChange={(e) =>
                                setDrafts((d) => ({ ...d, [rule.category_id]: e.target.value }))
                              }
                              style={{ width: '110px' }}
                            />
                          </div>
                          <button
                            className="btn btn--secondary btn--sm"
                            style={{ color: 'var(--accent-success)' }}
                            title="Kaydet"
                            disabled={pending}
                            onClick={() => handleSave(rule)}
                          >
                            <Save size={14} /> Kaydet
                          </button>
                          {rule.rate_bps != null && (
                            <button
                              className="btn btn--secondary btn--icon btn--sm"
                              style={{ color: 'var(--accent-danger)' }}
                              title="Kategori oranını kaldır"
                              disabled={pending}
                              onClick={() => setRemoving(rule)}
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
        )}
      </div>

      {removing && (
        <ConfirmDialog
          title="Kategori Oranını Kaldır"
          message={`"${categoryLabel(removing)}" kategorisinin komisyon oranı kaldırılacak; bu kategorideki ürünler satıcının kendi oranına döner.`}
          confirmLabel="Kaldır"
          danger
          loading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(removing.category_id)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </>
  )
}
