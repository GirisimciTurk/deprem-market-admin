import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Truck, Save, AlertTriangle } from 'lucide-react'
import { api } from '../../lib/api'
import type { DeliveryMode, ProductDelivery } from '../../lib/types'
import { useToast } from '../../components/ui/toast-context'
import { Spinner } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'

const OPTIONS: { value: DeliveryMode; label: string; hint: string }[] = [
  { value: 'cargo', label: 'Kargoyla gönderilir', hint: 'Platform kargosu; ücret desi tarifesinden hesaplanır.' },
  {
    value: 'seller',
    label: 'Mağaza kendi aracıyla teslim eder',
    hint: 'Kargoya uygun olmayan ürünler (çimento, demir, panel …). Ücret mağazanın il listesinden gelir.',
  },
]

/**
 * Ürünün teslim şekli. Kendi kendine yeterli: GET/PUT
 * /admin/v1/marketplace/products/:id/delivery-mode ile çalışır (ProductEdit kaydetme
 * akışından bağımsız). Sepette bir mağazanın tek bir "mağaza teslimatı" ürünü bile
 * o mağazanın bütün kalemlerini mağaza teslimatına taşır.
 */
export default function DeliveryModeCard({ productId }: { productId: string }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  // Seçim yalnız operatör değiştirdiğinde tutulur; yoksa sunucudaki değer gösterilir.
  const [choice, setChoice] = useState<DeliveryMode | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['product-delivery', productId],
    queryFn: () => api.get<ProductDelivery>(`/admin/v1/marketplace/products/${productId}/delivery-mode`),
  })

  const saveM = useMutation({
    mutationFn: (mode: DeliveryMode) =>
      api.put<ProductDelivery>(`/admin/v1/marketplace/products/${productId}/delivery-mode`, { mode }),
    onSuccess: (r) => {
      qc.setQueryData(['product-delivery', productId], r)
      setChoice(null)
      notify('Teslim şekli kaydedildi.')
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const current = data?.mode ?? 'cargo'
  const selected = choice ?? current
  const dirty = choice !== null && choice !== current

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h4 style={{ fontWeight: 700, fontSize: '0.9rem', borderBottom: '1px solid var(--border-primary)', paddingBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
        <Truck size={15} /> Teslim Şekli
      </h4>
      {isLoading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 12 }}><Spinner size={18} /></div>
      ) : isError ? (
        <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
      ) : (
        <>
          <div role="radiogroup" aria-label="Teslim şekli" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {OPTIONS.map((o) => (
              <label
                key={o.value}
                style={{
                  display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: '0.84rem',
                  padding: '8px 10px', borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${selected === o.value ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                  background: selected === o.value ? 'var(--accent-primary-light)' : 'transparent',
                }}
              >
                <input
                  type="radio"
                  name={`delivery-mode-${productId}`}
                  value={o.value}
                  checked={selected === o.value}
                  disabled={saveM.isPending}
                  onChange={() => setChoice(o.value)}
                  style={{ marginTop: 3, width: 'auto' }}
                />
                <span>
                  <strong style={{ display: 'block' }}>{o.label}</strong>
                  <span className="muted" style={{ fontSize: '0.76rem', lineHeight: 1.4 }}>{o.hint}</span>
                </span>
              </label>
            ))}
          </div>

          {current === 'seller' && !dirty && data && (
            data.active ? (
              <p className="muted" style={{ fontSize: '0.78rem', lineHeight: 1.5, margin: 0 }}>
                {data.seller_name ? `${data.seller_name} ` : 'Mağaza '}
                {data.fees.length} ile teslim ediyor{data.lead_days ? `, teslim süresi ${data.lead_days} gün` : ''}.
              </p>
            ) : (
              <p style={{ fontSize: '0.78rem', lineHeight: 1.5, margin: 0, color: 'var(--accent-warning)', display: 'flex', gap: 6 }}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                Mağazanın teslimat ayarı pasif: bu ürünü içeren sepetler teslim edilemez.
              </p>
            )
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            {dirty && (
              <button className="btn btn--secondary btn--sm" disabled={saveM.isPending} onClick={() => setChoice(null)}>
                Vazgeç
              </button>
            )}
            <button
              className="btn btn--primary btn--sm"
              disabled={!dirty || saveM.isPending}
              onClick={() => saveM.mutate(selected)}
            >
              {saveM.isPending ? <Spinner size={13} /> : <Save size={13} />} Kaydet
            </button>
          </div>
        </>
      )}
    </div>
  )
}
