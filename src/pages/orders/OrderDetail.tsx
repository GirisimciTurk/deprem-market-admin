import { useState } from 'react'
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query'
import { XCircle, RotateCcw, Store } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { LoadingState, Spinner } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { DeliveryInfo, CarrierShipmentId, ConfirmDeliveryButton } from '../../components/DeliveryInfo'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { useIdempotencyKey } from '../../lib/useIdempotencyKey'
import type { OrderView, SellerOrderDelivery } from '../../lib/types'
import { orderStatus, paymentStatus, subOrderStage } from '../../lib/statusLabels'
import { formatMoney, formatDate, toMinor } from '../../lib/format'

interface Props {
  orderId: string
  onClose: () => void
}

/** gobit's live payment view of an order (GET /admin/v1/orders/{id}/payment). */
interface OrderPayment {
  status: string
  amount: number
  captured_amount: number
  refunded_amount: number
  currency_code: string
}

/** The seller's part of the order (GET /admin/v1/marketplace/seller-orders?order_id=). */
interface SellerPart extends SellerOrderDelivery {
  id: string
  display_id?: number
  seller_id: string
  subtotal: number
  shipping_allocated: number
  item_count: number
  stage: string
  stage_label?: string
  fulfillment_status: string
  shipped_at?: string | null
  canceled_at?: string | null
  carrier?: string
  tracking_number?: string
}

type Pending = { kind: 'cancel' } | { kind: 'refund' } | { kind: 'cancel-part'; part: SellerPart } | null

// Kontrol Merkezi: kargolama (hazırla/kargoya ver/teslim) satıcı panelinde yapılır.
// Admin yalnız gözetler + platform para işlemlerini (iade/iptal) yürütür.
//
// gobit tahsilatı yapılmış bir siparişi bütün olarak iptal etmez: ödenmiş
// siparişte iptal satıcı kısmı başına yapılır (stok geri gelir, kısmın tutarı
// ve kargo payı müşteriye iade edilir). Bütün sipariş iptali yalnız henüz
// tahsilat yapılmamış (ör. havale bekleyen) sipariş içindir.
export default function OrderDetail({ orderId, onClose }: Props) {
  const qc = useQueryClient()
  const { notify } = useToast()
  const [pending, setPending] = useState<Pending>(null)
  const [refundAmount, setRefundAmount] = useState('')
  const [reason, setReason] = useState('')

  const orderQ = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => api.get<OrderView>(`/admin/v1/orders/${orderId}`),
  })
  const paymentQ = useQuery({
    queryKey: ['order-payment', orderId],
    queryFn: () => api.get<OrderPayment>(`/admin/v1/orders/${orderId}/payment`),
    retry: false,
  })
  const partsQ = useQuery({
    queryKey: ['order-seller-parts', orderId],
    queryFn: () => api.get<SellerPart[]>('/admin/v1/marketplace/seller-orders', { order_id: orderId }),
  })
  const parts = partsQ.data ?? []
  const sellerIds = [...new Set(parts.map((p) => p.seller_id))]
  const sellerNames = useQueries({
    queries: sellerIds.map((id) => ({
      queryKey: ['seller-name', id],
      queryFn: () => api.get<{ id: string; name: string }>(`/admin/v1/marketplace/sellers/${id}`),
      staleTime: 5 * 60_000,
    })),
  })
  const sellerName = (id: string) => sellerNames.find((q) => q.data?.id === id)?.data?.name ?? id

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['orders'] })
    qc.invalidateQueries({ queryKey: ['order', orderId] })
    qc.invalidateQueries({ queryKey: ['order-payment', orderId] })
    qc.invalidateQueries({ queryKey: ['order-seller-parts', orderId] })
  }
  const closeDialog = () => {
    setPending(null)
    setRefundAmount('')
    setReason('')
  }

  const cancelMutation = useMutation({
    mutationFn: () => api.post(`/admin/v1/orders/${orderId}/cancel`, reason.trim() ? { reason: reason.trim() } : {}),
    onSuccess: () => {
      notify('Sipariş iptal edildi.')
      refreshAll()
      closeDialog()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const cancelPartMutation = useMutation({
    mutationFn: (part: SellerPart) =>
      api.post(`/admin/v1/marketplace/seller-orders/${part.id}/cancel`, { reason: reason.trim() }),
    onSuccess: () => {
      notify('Satıcı kısmı iptal edildi; tutarı müşteriye iade edildi.')
      refreshAll()
      closeDialog()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  // Aynı iade denemesi (aynı tutar ve gerekçe) tekrarlanırsa aynı anahtar gider; gobit ikinci kez iade yapmaz.
  const refundKey = useIdempotencyKey()
  const refundMutation = useMutation({
    mutationFn: (amount?: number) => {
      const body = {
        order_id: orderId,
        ...(amount ? { amount } : {}),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      }
      return api.post('/admin/v1/marketplace/order-refunds', body, refundKey.optionsFor(body))
    },
    onSettled: (_d, e) => refundKey.settle(e),
    onSuccess: () => {
      notify('Para iadesi yapıldı. İade bir satıcı iadesine bağlı olmadığı için siparişin satıcı ödemeleri bekletmeye alındı.')
      refreshAll()
      closeDialog()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const busy = cancelMutation.isPending || refundMutation.isPending || cancelPartMutation.isPending
  const order = orderQ.data
  const payment = paymentQ.data
  const cur = order?.currency_code
  const refundable = payment ? Math.max(0, payment.captured_amount - payment.refunded_amount) : 0
  const paidTotal = order?.summary?.paid_total ?? 0
  const refundedTotal = order?.summary?.refunded_total ?? payment?.refunded_amount ?? 0
  const canCancelWhole = order?.status === 'pending' && paidTotal === 0
  const partCancelable = (p: SellerPart) => !p.canceled_at && !p.shipped_at && p.stage !== 'canceled'

  const addr = order?.shipping_address

  return (
    <Modal
      title={order ? `Sipariş #${order.display_id}` : 'Sipariş'}
      size="lg"
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 10, flexWrap: 'wrap' }}>
          <div className="row-actions">
            {refundable > 0 && (
              <button className="btn btn--secondary" disabled={busy} onClick={() => setPending({ kind: 'refund' })}>
                {busy ? <Spinner size={14} /> : <RotateCcw size={15} />} Para İadesi
              </button>
            )}
            {canCancelWhole && (
              <button className="btn btn--danger" disabled={busy} onClick={() => setPending({ kind: 'cancel' })}>
                <XCircle size={15} /> İptal Et
              </button>
            )}
          </div>
          <button className="btn btn--secondary" onClick={onClose}>
            Kapat
          </button>
        </div>
      }
    >
      {orderQ.isLoading ? (
        <LoadingState label="Sipariş yükleniyor..." />
      ) : orderQ.isError || !order ? (
        <ErrorState message={(orderQ.error as Error)?.message} onRetry={() => orderQ.refetch()} />
      ) : (
        <>
          {/* Status row */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
            <Badge status={orderStatus(order.status)} />
            {payment && <Badge status={paymentStatus(payment.status)} />}
            <span className="muted" style={{ marginLeft: 'auto', fontSize: '0.8rem' }}>
              {formatDate(order.placed_at ?? order.created_at)}
            </span>
          </div>

          {order.status === 'pending' && paidTotal > 0 && (
            <p className="muted" style={{ fontSize: '0.8rem', marginTop: -8, marginBottom: 14, lineHeight: 1.5 }}>
              Tahsilatı yapılmış sipariş bütün olarak iptal edilemez. İptal, aşağıdaki satıcı kısımlarından yapılır:
              kısmın stoğu geri gelir ve tutarı kargo payıyla müşteriye iade edilir.
            </p>
          )}

          {/* Customer + address */}
          <div className="card" style={{ marginBottom: 18 }}>
            <h4 style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: 10 }}>
              Müşteri & Teslimat
            </h4>
            <div style={{ fontSize: '0.875rem', lineHeight: 1.8 }}>
              <div><strong>{addr?.first_name} {addr?.last_name}</strong></div>
              <div className="muted">{order.email}</div>
              {addr?.phone && <div className="muted">{addr.phone}</div>}
              {addr?.address_1 && (
                <div style={{ marginTop: 6 }}>
                  {addr.address_1} {addr.address_2}
                  <br />
                  {addr.postal_code} {addr.province} {addr.city} {addr.country_code?.toUpperCase()}
                </div>
              )}
            </div>
          </div>

          {/* Seller parts */}
          {parts.length > 0 && (
            <div className="card" style={{ marginBottom: 18 }}>
              <h4 style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: 12 }}>
                Satıcı Kısımları ({parts.length})
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {parts.map((p) => (
                  <div key={p.id}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: '0.86rem' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flex: 1, minWidth: 160 }}>
                        <Store size={13} className="muted" /> {sellerName(p.seller_id)}
                        <span className="muted">· {p.item_count} ürün</span>
                      </span>
                      <Badge status={p.stage_label ? { ...subOrderStage(p.stage), label: p.stage_label } : subOrderStage(p.stage)} />
                      {p.tracking_number && (
                        <span className="muted" style={{ fontSize: '0.78rem' }}>
                          {p.carrier} {p.tracking_number}
                        </span>
                      )}
                      {p.carrier_shipment_id && (
                        <span style={{ fontSize: '0.78rem' }}>
                          <CarrierShipmentId id={p.carrier_shipment_id} />
                        </span>
                      )}
                      <span className="nowrap" style={{ minWidth: 90, textAlign: 'right' }}>{formatMoney(p.subtotal, cur)}</span>
                      {partCancelable(p) && (
                        <button
                          className="btn btn--secondary btn--sm"
                          style={{ color: 'var(--accent-danger)' }}
                          disabled={busy}
                          onClick={() => setPending({ kind: 'cancel-part', part: p })}
                        >
                          <XCircle size={13} /> İptal Et
                        </button>
                      )}
                      <ConfirmDeliveryButton order={p} onDone={refreshAll} disabled={busy} />
                    </div>
                    <DeliveryInfo order={p} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Items */}
          <div className="card">
            <h4 style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: 12 }}>
              Ürünler ({order.items?.length ?? 0})
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(order.items ?? []).map((item) => (
                <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '0.875rem' }}>{item.product_title || item.title}</div>
                    {item.product_title && item.title && (
                      <div className="muted" style={{ fontSize: '0.78rem' }}>{item.title}</div>
                    )}
                  </div>
                  <div className="muted nowrap" style={{ fontSize: '0.82rem' }}>x{item.quantity}</div>
                  <div className="nowrap" style={{ fontSize: '0.875rem', minWidth: 90, textAlign: 'right' }}>
                    {formatMoney(item.unit_price, cur)}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-primary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(order.shipping_total ?? 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                  <span className="muted">Kargo</span>
                  <span>{formatMoney(order.shipping_total, cur)}</span>
                </div>
              )}
              {(order.discount_total ?? 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                  <span className="muted">İndirim</span>
                  <span>−{formatMoney(order.discount_total, cur)}</span>
                </div>
              )}
              {refundedTotal > 0 ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                    <span className="muted">Sipariş Tutarı</span>
                    <span>{formatMoney(order.total, cur)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', color: 'var(--accent-danger)' }}>
                    <span>İade Edilen</span>
                    <span>−{formatMoney(refundedTotal, cur)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, paddingTop: 6, borderTop: '1px dashed var(--border-primary)' }}>
                    <span>Net Tahsilat</span>
                    <span>{formatMoney(Math.max(0, (payment?.captured_amount ?? paidTotal) - refundedTotal), cur)}</span>
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>Toplam</span>
                  <span>{formatMoney(order.total, cur)}</span>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {pending?.kind === 'cancel' && order && (
        <ConfirmDialog
          title="Siparişi İptal Et"
          message={`#${order.display_id} numaralı sipariş iptal edilecek; ürünlerin stoğu geri gelir. Bu işlem geri alınamaz.`}
          confirmLabel="Siparişi İptal Et"
          danger
          loading={busy}
          onConfirm={() => cancelMutation.mutate()}
          onCancel={closeDialog}
        >
          <ReasonField value={reason} onChange={setReason} disabled={busy} label="İptal gerekçesi (isteğe bağlı)" />
        </ConfirmDialog>
      )}

      {pending?.kind === 'cancel-part' && order && (
        <ConfirmDialog
          title="Satıcı Kısmını İptal Et"
          message={`#${order.display_id} siparişinin ${sellerName(pending.part.seller_id)} kısmı iptal edilecek: stoğu geri gelir, ${formatMoney(
            pending.part.subtotal + pending.part.shipping_allocated,
            cur
          )} (kargo payıyla) müşteriye iade edilir ve satıcıya hakediş yazılmaz.`}
          confirmLabel="Kısmı İptal Et"
          danger
          loading={busy}
          onConfirm={() => {
            if (!reason.trim()) {
              notify('İptal için bir gerekçe yazın.', 'error')
              return
            }
            cancelPartMutation.mutate(pending.part)
          }}
          onCancel={closeDialog}
        >
          <ReasonField value={reason} onChange={setReason} disabled={busy} label="İptal gerekçesi (zorunlu)" />
        </ConfirmDialog>
      )}

      {pending?.kind === 'refund' && order && (
        <ConfirmDialog
          title="Para İadesi Yap"
          message={`#${order.display_id} için iade tutarını girin. İade edilebilir kalan: ${formatMoney(refundable, cur)}. Boş bırakırsanız kalanın tamamı iade edilir. Bir satıcı iadesine bağlı olmayan bu iade, siparişin satıcı ödemelerini bekletmeye alır; ürün iadesine ait ücret iadeleri İadeler sayfasından yapılmalıdır.`}
          confirmLabel="İadeyi Onayla"
          danger
          loading={busy}
          onConfirm={() => {
            const tl = parseFloat(refundAmount.replace(',', '.'))
            const amount = refundAmount.trim() && !Number.isNaN(tl) && tl > 0 ? toMinor(tl) : undefined
            if (amount && amount > refundable) {
              notify(`Girilen tutar iade edilebilir kalandan (${formatMoney(refundable, cur)}) fazla.`, 'error')
              return
            }
            refundMutation.mutate(amount)
          }}
          onCancel={closeDialog}
        >
          <div style={{ marginTop: 14 }}>
            <label htmlFor="refund-amount" style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-tertiary)', marginBottom: 6 }}>
              İade Tutarı (₺) — boş = tamamı
            </label>
            <input
              id="refund-amount"
              type="number"
              min="0"
              step="0.01"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              placeholder={(refundable / 100).toFixed(2)}
              disabled={busy}
              style={{ width: '100%' }}
            />
          </div>
          <ReasonField value={reason} onChange={setReason} disabled={busy} label="Gerekçe (isteğe bağlı)" />
        </ConfirmDialog>
      )}
    </Modal>
  )
}

function ReasonField({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string
  onChange: (v: string) => void
  disabled: boolean
  label: string
}) {
  return (
    <div style={{ marginTop: 12 }}>
      <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-tertiary)', marginBottom: 6 }}>{label}</label>
      <textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} style={{ width: '100%' }} />
    </div>
  )
}
