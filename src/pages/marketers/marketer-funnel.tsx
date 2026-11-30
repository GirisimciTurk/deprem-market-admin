import { useQuery } from '@tanstack/react-query'
import Badge from '../../components/ui/Badge'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { api } from '../../lib/api'
import { formatDateShort, formatMoney } from '../../lib/format'
import { marketerFunnelStage } from '../../lib/statusLabels'
import { marketerKeys, type FunnelRow, type FunnelStage } from './marketer-types'

// Mağaza hunisi (GET /admin/v1/marketplace/marketers/{id}/funnel): pazarlamacının koduyla başvuran ve
// ona bağlı her mağaza, ulaştığı en ileri aşamada. Ürün listelemiş ama iyzico ödeme hesabı olmayan
// mağaza satış yapamaz; pazarlamacının takip etmesi gereken o.

const STAGES: FunnelStage[] = ['applied', 'approved', 'payment_ready', 'product_listed', 'first_sale', 'active', 'rejected']
const right = { textAlign: 'right' } as const

/** Ürün var, ödeme hesabı yok: satış alamaz. */
const paymentMissing = (f: FunnelRow) => f.stage === 'product_listed' && !f.payment_ready

export function FunnelTab({ id }: { id: string }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: marketerKeys.funnel(id),
    queryFn: () => api.get<FunnelRow[]>(`/admin/v1/marketplace/marketers/${id}/funnel`),
  })
  if (isLoading) return <LoadingState label="Huni yükleniyor..." />
  if (isError || !data) return <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />

  const counts = new Map<FunnelStage, number>()
  for (const f of data) counts.set(f.stage, (counts.get(f.stage) ?? 0) + 1)
  const missing = data.filter(paymentMissing).length

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {STAGES.map((s) => (
          <div key={s} className="card" style={{ padding: '8px 12px', minWidth: 110 }}>
            <div className="muted" style={{ fontSize: '0.72rem' }}>{marketerFunnelStage(s).label}</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 700 }}>{counts.get(s) ?? 0}</div>
          </div>
        ))}
      </div>
      {missing > 0 && (
        <div
          role="alert"
          style={{
            marginBottom: 12, padding: '10px 12px', borderRadius: 'var(--radius-md)', fontSize: '0.85rem',
            background: 'var(--accent-danger-light)', color: 'var(--accent-danger)',
          }}
        >
          {missing} mağaza ürün listeledi ama ödeme hesabı (iyzico alt üye işyeri) eksik; hesap tamamlanmadan satış alamaz.
        </div>
      )}
      {data.length === 0 ? <p className="muted" style={{ margin: 0 }}>Bu pazarlamacının koduyla başvuru ya da bağlı mağaza yok.</p> : (
        <div className="table-container" style={{ maxHeight: 420, overflow: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Mağaza</th>
                <th>Başvuru</th>
                <th>Aşama</th>
                <th>Ödeme hesabı</th>
                <th style={right}>Ürün</th>
                <th>İlk satış</th>
                <th>Son satış</th>
                <th style={right}>30 gün satış</th>
                <th>Bağ bitişi</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f, i) => (
                <tr key={f.seller_id ?? f.application_id ?? i}>
                  <td style={{ fontWeight: 600 }}>{f.name || <span className="muted">Adsız</span>}</td>
                  <td>{f.applied_at ? formatDateShort(f.applied_at) : <span className="muted">Elle bağlandı</span>}</td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      <Badge status={marketerFunnelStage(f.stage)} />
                      {paymentMissing(f) && <Badge status={{ label: 'Ödeme hesabı eksik', variant: 'danger' }} />}
                    </div>
                  </td>
                  <td>{f.seller_id ? (f.payment_ready ? 'Hazır' : <span className="muted">Yok</span>) : '—'}</td>
                  <td style={right}>{f.seller_id ? f.products : '—'}</td>
                  <td>{formatDateShort(f.first_sale_at)}</td>
                  <td>{formatDateShort(f.last_sale_at)}</td>
                  <td style={right}>{f.sales_30d ? formatMoney(f.sales_30d) : '—'}</td>
                  <td>{formatDateShort(f.linked_until)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
