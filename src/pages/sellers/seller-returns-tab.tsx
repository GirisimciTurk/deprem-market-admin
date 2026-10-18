import { Link } from 'react-router-dom'
import Badge from '../../components/ui/Badge'
import { LoadingState } from '../../components/ui/Spinner'
import { formatMoney } from '../../lib/format'
import type { StatusMeta } from '../../lib/statusLabels'
import type { SellerReturnRow } from './seller-detail-types'

const RETURN_BADGE: Record<string, StatusMeta> = {
  requested: { label: 'Talep Edildi', variant: 'warning' },
  received: { label: 'Teslim Alındı', variant: 'info' },
  rejected: { label: 'Satıcı Reddetti', variant: 'danger' },
  refunded: { label: 'İade Edildi', variant: 'success' },
  canceled: { label: 'İptal', variant: 'neutral' },
}

export function ReturnsTab({ returns }: { returns: SellerReturnRow[] | undefined }) {
  if (!returns) return <LoadingState label="İadeler yükleniyor..." />
  if (returns.length === 0) {
    return <div className="card" style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.9rem' }}>Bu satıcıya ait iade yok.</div>
  }
  return (
    <>
      <p className="muted" style={{ fontSize: '0.8rem', marginBottom: 10 }}>
        Hakem kararı ve para iadesi <Link to="/returns" style={{ color: 'var(--accent-primary)' }}>İadeler</Link> sayfasından yapılır.
      </p>
      <div className="table-container animate-fadeIn">
        <table>
          <thead><tr><th>Sipariş</th><th style={{ textAlign: 'right' }}>Adet</th><th>Satış Tutarı</th><th>İade Edilen</th><th>Durum</th><th>Tarih</th></tr></thead>
          <tbody>
            {returns.map((r) => (
              <tr key={r.id}>
                <td style={{ fontWeight: 600, fontSize: '0.84rem' }}>
                  {r.order_id.slice(-8).toUpperCase()}
                  {r.mixed && <span className="muted" style={{ fontWeight: 400, fontSize: '0.74rem' }}> · karma iade</span>}
                </td>
                <td className="nowrap" style={{ textAlign: 'right' }}>{r.quantity}</td>
                <td className="nowrap">{formatMoney(r.sold_for)}</td>
                <td className="nowrap">{r.refunded_amount > 0 ? formatMoney(r.refunded_amount) : '—'}</td>
                <td>
                  <Badge status={RETURN_BADGE[r.status] ?? { label: r.status, variant: 'neutral' }} />
                  {r.reject_reason && (
                    <div className="muted" style={{ fontSize: '0.74rem', marginTop: 4, maxWidth: 220, wordBreak: 'break-word' }}>{r.reject_reason}</div>
                  )}
                </td>
                <td className="muted" style={{ fontSize: '0.82rem' }}>{new Date(r.created_at).toLocaleDateString('tr-TR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
