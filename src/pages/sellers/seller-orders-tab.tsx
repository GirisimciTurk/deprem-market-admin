import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Wallet } from 'lucide-react'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { CarrierLogo } from '../../components/ui/CarrierLogo'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api, ApiError } from '../../lib/api'
import { formatMoney, formatDateShort } from '../../lib/format'
import { subOrderStage, sellerPayoutStatus } from '../../lib/statusLabels'
import type { SellerOrdersPage, PayRun } from './seller-detail-types'
import { Kpi } from './seller-detail-ui'

const ORDER_LIMIT = 20

/** Satıcının alt-siparişleri + hakediş özeti + ödeme işlemleri. Hem detay sekmesi hem
 *  satıcı listesindeki "Ödemeler" penceresi bunu kullanır. */
export function OrdersTab({ sellerId, sellerName }: { sellerId: string; sellerName: string }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState('')
  const [confirmPay, setConfirmPay] = useState(false)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['seller-orders', sellerId, filter, offset],
    queryFn: () =>
      api.get<SellerOrdersPage>(`/admin/v1/marketplace/sellers/${sellerId}/orders`, {
        payout: filter || undefined,
        limit: ORDER_LIMIT,
        offset,
      }),
    placeholderData: keepPreviousData,
  })
  const orders = data?.items ?? []
  const summary = data?.summary
  const cur = summary?.currency_code
  const eligible = summary?.eligible_balance ?? 0

  function refresh() {
    qc.invalidateQueries({ queryKey: ['seller-orders', sellerId] })
    qc.invalidateQueries({ queryKey: ['seller-overview', sellerId] })
  }

  const payoutM = useMutation({
    mutationFn: () => api.post<PayRun>(`/admin/v1/marketplace/sellers/${sellerId}/payouts`, {}),
    onSuccess: (r) => {
      setConfirmPay(false)
      const parts: string[] = []
      if (r.paid_count > 0) parts.push(`${r.paid_count} aktarım ödendi (${formatMoney(r.paid_amount, cur)}).`)
      if ((r.pending?.length ?? 0) > 0) parts.push(`${r.pending?.length} aktarım PayTR yanıtı bekliyor.`)
      if (r.error_count > 0) parts.push(`${r.error_count} aktarım başarısız; PayTR panelini kontrol edin.`)
      notify(parts.join(' ') || 'Ödenebilir sipariş yok.', r.error_count > 0 ? 'warning' : 'success')
      refresh()
    },
    onError: (e: Error) => {
      setConfirmPay(false)
      if (e instanceof ApiError && e.status === 503) {
        notify('PayTR aktarımı bu sunucuda yapılandırılmamış; ödeme kaydedilmedi.', 'error')
      } else {
        notify(e.message, 'error')
      }
    },
  })

  const settleM = useMutation({
    mutationFn: () => api.post<{ settled: number }>('/admin/v1/marketplace/settle', {}),
    onSuccess: (r) => {
      notify(r.settled > 0 ? `${r.settled} sipariş ödenebilir oldu.` : 'Hakedişe gelen yeni sipariş yok.')
      qc.invalidateQueries({ queryKey: ['seller-orders'] })
      qc.invalidateQueries({ queryKey: ['seller-overview'] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <Kpi label="Net Hakediş" value={formatMoney(summary?.total_earning, cur)} sub="Komisyon, iade ve kargo sonrası" />
        <Kpi label="Toplam Komisyon" value={formatMoney(summary?.total_commission, cur)} />
        <Kpi label="İade Edilen" value={formatMoney(summary?.total_returned, cur)} />
        <Kpi label="Hakediş Bekleyen" value={formatMoney(summary?.pending_balance, cur)} />
        <Kpi label="Ödenebilir" value={formatMoney(eligible, cur)} highlight />
        <Kpi label="Ödenen" value={formatMoney(summary?.paid_total, cur)}
          sub={summary && summary.debt > 0 ? `Satıcı borcu: ${formatMoney(summary.debt, cur)}` : undefined} />
      </div>

      <div style={{ display: 'flex', gap: '12px', marginBottom: '16px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <select value={filter} onChange={(e) => { setFilter(e.target.value); setOffset(0) }} style={{ width: 'auto', minWidth: 160 }}>
          <option value="">Tümü</option>
          <option value="pending">Hakediş Bekleyen</option>
          <option value="eligible">Ödenebilir</option>
          <option value="paying">Aktarımda</option>
          <option value="paid">Ödenen</option>
        </select>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button className="btn btn--secondary" onClick={() => settleM.mutate()} disabled={settleM.isPending}
            title="Teslimden sonra hakediş süresi dolan siparişleri ödenebilir yapar (tüm satıcılar)">
            {settleM.isPending ? 'Çalışıyor...' : 'Hakedişi Çalıştır'}
          </button>
          <button className="btn btn--primary" disabled={eligible <= 0 || payoutM.isPending} onClick={() => setConfirmPay(true)}>
            <Wallet size={16} /> {payoutM.isPending ? 'İşleniyor...' : 'Ödenebilirleri Öde'}
          </button>
        </div>
      </div>

      <p className="muted" style={{ fontSize: '0.78rem', marginBottom: '16px', marginTop: '-4px' }}>
        Teslim edilen siparişler hakediş süresi dolunca ve açık iadesi yoksa ödenebilir olur. Ödeme, satıcının IBAN'ına
        PayTR ile aktarılır; satıcının IBAN ve hesap sahibi bilgisi eksikse aktarım yapılmaz.
      </p>

      {isLoading ? <LoadingState label="Siparişler yükleniyor..." />
        : isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        : orders.length === 0 ? (
          <div className="card" style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.9rem' }}>
            {filter ? 'Bu filtreye uygun sipariş yok.' : 'Bu satıcıya ait sipariş bulunmuyor.'}
          </div>
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr><th>#</th><th>Adet</th><th>Ara Toplam</th><th>Komisyon</th><th>Kargo Gideri</th><th>Hakediş</th><th>Kargo</th><th>Ödeme</th></tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td style={{ fontWeight: 600 }}>#{o.display_id}</td>
                      <td className="muted">{o.item_count}</td>
                      <td className="nowrap">{formatMoney(o.subtotal, o.currency_code)}</td>
                      <td className="nowrap">{formatMoney(o.commission_amount, o.currency_code)}</td>
                      <td className="nowrap muted">{o.cargo_fee > 0 ? formatMoney(o.cargo_fee, o.currency_code) : '—'}</td>
                      <td className="nowrap" style={{ fontWeight: 600 }}>{formatMoney(o.due, o.currency_code)}</td>
                      <td>
                        <Badge status={subOrderStage(o.stage)} />
                        {o.tracking_number && (
                          <div style={{ fontSize: '0.75rem', marginTop: 4, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                            {o.carrier && <CarrierLogo code={o.carrier} height={14} />}
                            <span className="muted">{o.tracking_number}</span>
                            {o.tracking_url && <a href={o.tracking_url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', color: 'var(--accent-primary)' }}>Kargom Nerede?</a>}
                          </div>
                        )}
                      </td>
                      <td>
                        <Badge status={sellerPayoutStatus(o.payout_status)} />
                        {o.hold_reason && (
                          <div style={{ fontSize: '0.72rem', marginTop: 4, color: 'var(--accent-warning)' }}>Bekletiliyor ({o.hold_reason})</div>
                        )}
                        {o.payout_status === 'pending' && o.eligible_at && !o.hold_reason && (
                          <div className="muted" style={{ fontSize: '0.72rem', marginTop: 4 }}>Hakediş: {formatDateShort(o.eligible_at)}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination offset={offset} limit={ORDER_LIMIT} count={data?.total ?? 0} onChange={setOffset} />
          </>
        )}

      {confirmPay && (
        <ConfirmDialog
          title="Ödenebilirleri Öde"
          message={`"${sellerName}" için ödenebilir bakiye (${formatMoney(eligible, cur)}) PayTR ile satıcının IBAN'ına aktarılacak. Devam edilsin mi?`}
          confirmLabel="Aktarımı Başlat"
          loading={payoutM.isPending}
          onConfirm={() => payoutM.mutate()}
          onCancel={() => setConfirmPay(false)}
        />
      )}
    </div>
  )
}
