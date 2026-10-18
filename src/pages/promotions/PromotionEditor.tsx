import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { formatDate, formatMoney, toMajor, toMinor } from '../../lib/format'
import {
  ATTRIBUTE_SUGGESTIONS,
  OPERATOR_LABEL,
  RULE_TYPE_LABEL,
  discountLabel,
  targetLabel,
  type ApplicationMethod,
  type Promotion,
  type PromotionRule,
} from './promotion-types'

// Kupon düzenleyici: indirim gobit'in PUT /admin/v1/promotions/{id}/application-method
// ucuyla (tam değiştirme) yazılır; kurallar gobit'in /rules uçlarıyla eklenir/silinir.
// Kupon her değişiklikten sonra pazaryeri ucundan bütün yeniden okunur.

const sectionTitle: React.CSSProperties = { fontSize: '0.9rem', fontWeight: 600, margin: '20px 0 10px' }

function DiscountForm({ promo }: { promo: Promotion }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const am = promo.application_method
  const [type, setType] = useState<ApplicationMethod['type']>(am?.type ?? 'percentage')
  const [target, setTarget] = useState<ApplicationMethod['target_type']>(am?.target_type ?? 'order')
  const [allocation, setAllocation] = useState<ApplicationMethod['allocation']>(am?.allocation ?? 'across')
  const [value, setValue] = useState(
    am ? String(am.type === 'percentage' ? am.value / 100 : toMajor(am.value)) : ''
  )

  const save = useMutation({
    mutationFn: () => {
      const num = parseFloat(value.replace(',', '.'))
      return api.put(`/admin/v1/promotions/${promo.id}/application-method`, {
        type,
        target_type: target,
        allocation: target === 'order' ? 'across' : allocation,
        // Yüzde → baz puan (15 → 1500), sabit → kuruş.
        value: type === 'percentage' ? Math.round(num * 100) : toMinor(num),
        ...(type === 'fixed' ? { currency_code: am?.currency_code || 'TRY' } : {}),
        // Yerinde değiştirme: "X al Y öde" sayıları ve adet sınırı korunur.
        ...(am?.max_quantity != null ? { max_quantity: am.max_quantity } : {}),
        ...(am?.buy_quantity != null && am?.apply_to_quantity != null
          ? { buy_quantity: am.buy_quantity, apply_to_quantity: am.apply_to_quantity }
          : {}),
      })
    },
    onSuccess: () => {
      notify('İndirim güncellendi.')
      qc.invalidateQueries({ queryKey: ['promotions'] })
      qc.invalidateQueries({ queryKey: ['promotion', promo.id] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const num = parseFloat(value.replace(',', '.'))
    if (!value || Number.isNaN(num) || num <= 0) {
      notify('Geçerli bir indirim değeri girin.', 'error')
      return
    }
    if (type === 'percentage' && num > 100) {
      notify('Yüzde indirim en çok %100 olabilir.', 'error')
      return
    }
    save.mutate()
  }

  return (
    <form onSubmit={submit}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <div className="field">
          <label className="field__label">İndirim Türü</label>
          <select value={type} onChange={(e) => setType(e.target.value as ApplicationMethod['type'])}>
            <option value="percentage">Yüzde (%)</option>
            <option value="fixed">Sabit Tutar (₺)</option>
          </select>
        </div>
        <div className="field">
          <label className="field__label">Değer</label>
          <input type="number" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <div className="field">
          <label className="field__label">Uygulandığı Yer</label>
          <select value={target} onChange={(e) => setTarget(e.target.value as ApplicationMethod['target_type'])}>
            <option value="order">Sipariş toplamı</option>
            <option value="items">Ürünler</option>
            <option value="shipping_methods">Kargo</option>
          </select>
        </div>
        {target !== 'order' && (
          <div className="field">
            <label className="field__label">Dağıtım</label>
            <select value={allocation} onChange={(e) => setAllocation(e.target.value as ApplicationMethod['allocation'])}>
              <option value="each">Her satıra ayrı</option>
              <option value="across">Satırlara bölüştür</option>
            </select>
          </div>
        )}
      </div>
      {am && (am.buy_quantity != null || am.max_quantity != null) && (
        <p className="muted" style={{ fontSize: '0.78rem', marginTop: 4 }}>
          {am.buy_quantity != null ? `${am.buy_quantity} al, ${am.apply_to_quantity} adede uygula. ` : ''}
          {am.max_quantity != null ? `En çok ${am.max_quantity} adede uygulanır. ` : ''}
          Bu sayılar korunur.
        </p>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
        <button type="submit" className="btn btn--primary btn--sm" disabled={save.isPending}>
          İndirimi Kaydet
        </button>
      </div>
    </form>
  )
}

function RulesEditor({ promo }: { promo: Promotion }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [ruleType, setRuleType] = useState<PromotionRule['type']>('context')
  const [attribute, setAttribute] = useState('')
  const [operator, setOperator] = useState('in')
  const [values, setValues] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<PromotionRule | null>(null)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['promotions'] })
    qc.invalidateQueries({ queryKey: ['promotion', promo.id] })
  }

  const add = useMutation({
    mutationFn: () =>
      api.post(`/admin/v1/promotions/${promo.id}/rules`, {
        rule_type: ruleType,
        attribute: attribute.trim(),
        operator,
        values: values
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      notify('Kural eklendi.')
      setAttribute('')
      setValues('')
      refresh()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/v1/promotion-rules/${id}`),
    onSuccess: () => {
      notify('Kural silindi.')
      setDeleteTarget(null)
      refresh()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!attribute.trim() || !values.trim()) {
      notify('Alan adı ve en az bir değer girin.', 'error')
      return
    }
    add.mutate()
  }

  return (
    <>
      {promo.rules.length === 0 ? (
        <p className="muted" style={{ fontSize: '0.82rem' }}>Kural yok: kupon her sepette geçerli.</p>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Tür</th>
                <th>Alan</th>
                <th>Koşul</th>
                <th>Değerler</th>
                <th style={{ textAlign: 'right' }}></th>
              </tr>
            </thead>
            <tbody>
              {promo.rules.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{RULE_TYPE_LABEL[r.type] ?? r.type}</td>
                  <td><code>{r.attribute}</code></td>
                  <td className="muted">{OPERATOR_LABEL[r.operator] ?? r.operator}</td>
                  <td style={{ wordBreak: 'break-word' }}>{r.values.join(', ')}</td>
                  <td>
                    <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                      <button
                        className="btn btn--danger btn--icon btn--sm"
                        title="Kuralı sil"
                        disabled={remove.isPending}
                        onClick={() => setDeleteTarget(r)}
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
      )}

      <form onSubmit={submit} style={{ marginTop: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
          <div className="field">
            <label className="field__label">Kural Türü</label>
            <select value={ruleType} onChange={(e) => setRuleType(e.target.value as PromotionRule['type'])}>
              <option value="context">Sepet bağlamı</option>
              <option value="target">İndirimli satırlar</option>
              <option value="buy">Alım koşulu</option>
            </select>
          </div>
          <div className="field">
            <label className="field__label">Alan</label>
            <input
              type="text"
              list="promotion-rule-attributes"
              value={attribute}
              onChange={(e) => setAttribute(e.target.value)}
              placeholder="customer_group_id"
            />
            <datalist id="promotion-rule-attributes">
              {(ATTRIBUTE_SUGGESTIONS[ruleType] ?? []).map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label className="field__label">Koşul</label>
            <select value={operator} onChange={(e) => setOperator(e.target.value)}>
              {Object.entries(OPERATOR_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label">Değerler</label>
            <input type="text" value={values} onChange={(e) => setValues(e.target.value)} placeholder="vip, b2b" />
          </div>
        </div>
        <p className="muted" style={{ fontSize: '0.76rem', marginTop: 2 }}>
          Birden çok değeri virgülle ayırın. "Eşittir", "eşit değil" ve sayısal koşullar tek değer alır.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="submit" className="btn btn--secondary btn--sm" disabled={add.isPending}>
            <Plus size={14} /> Kural Ekle
          </button>
        </div>
      </form>

      {deleteTarget && (
        <ConfirmDialog
          title="Kuralı Sil"
          message={`"${deleteTarget.attribute}" kuralı silinecek; kupon bu koşula bakmadan uygulanır. Emin misiniz?`}
          confirmLabel="Sil"
          danger
          loading={remove.isPending}
          onConfirm={() => remove.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  )
}

export default function PromotionEditor({ promotionId, onClose }: { promotionId: string; onClose: () => void }) {
  const { data: promo, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['promotion', promotionId],
    queryFn: () => api.get<Promotion>(`/admin/v1/marketplace/promotions/${promotionId}`),
  })

  return (
    <Modal title={promo ? `Kupon: ${promo.code || '—'}` : 'Kupon'} onClose={onClose} size="lg">
      {isLoading ? (
        <LoadingState label="Kupon yükleniyor..." />
      ) : isError || !promo ? (
        <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
      ) : (
        <div>
          <div className="muted" style={{ fontSize: '0.82rem' }}>
            {promo.application_method
              ? `Şu an: ${discountLabel(promo.application_method)} · ${targetLabel(promo.application_method.target_type)}`
              : 'Şu an indirim tanımlı değil; kupon hiçbir şey düşmez.'}
            {promo.campaign ? ` · Kampanya: ${promo.campaign.name}` : ''}
          </div>

          <h3 style={sectionTitle}>İndirim</h3>
          {/* Kayıt sonrası formu sunucudaki değerle yeniden kur. */}
          <DiscountForm key={JSON.stringify(promo.application_method)} promo={promo} />

          <h3 style={sectionTitle}>Kurallar</h3>
          <RulesEditor promo={promo} />

          <h3 style={sectionTitle}>Son Kullanımlar</h3>
          {promo.latest_uses.length === 0 ? (
            <p className="muted" style={{ fontSize: '0.82rem' }}>Henüz kullanılmadı.</p>
          ) : (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Referans</th>
                    <th>İndirim</th>
                    <th>Tarih</th>
                    <th>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {promo.latest_uses.map((u) => (
                    <tr key={`${u.reference}-${u.created_at}`}>
                      <td><code style={{ fontSize: '0.78rem' }}>{u.reference}</code></td>
                      <td className="nowrap">{formatMoney(u.amount, u.currency_code)}</td>
                      <td className="muted nowrap">{formatDate(u.created_at)}</td>
                      <td className="muted">{u.released_at ? 'Geri bırakıldı' : 'Kullanıldı'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
