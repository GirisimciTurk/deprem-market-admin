import { useState, type CSSProperties } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Truck } from 'lucide-react'
import ConfirmDialog from './ui/ConfirmDialog'
import { useToast } from './ui/toast-context'
import { api } from '../lib/api'
import { formatDate } from '../lib/format'
import type { SellerOrderDelivery } from '../lib/types'

// Mağaza teslimatlı alt-siparişin (delivery_mode "seller") operatöre görünen
// durumu: mağaza kendi aracıyla götürür, "Teslim ettim" der; müşteri onaylar ya
// da itiraz eder. İtirazda (ve gerekirse her zaman) teslimi operatör onaylar.
// Hem satıcı detayındaki sipariş listesi hem sipariş detayı bunu kullanır.

type DeliveryOrder = SellerOrderDelivery & { id: string; fulfillment_status?: string; display_id?: number }

/** Mağaza teslimatı rozeti, "teslim ettim" bilgisi ve müşteri itirazı. Kargoyla gidende boş döner. */
export function DeliveryInfo({ order }: { order: DeliveryOrder }) {
  if (order.delivery_mode !== 'seller') return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4, fontSize: '0.75rem' }}>
      <span className="badge badge--info" style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <Truck size={12} /> Mağaza teslimatı{order.delivery_province ? ` · ${order.delivery_province}` : ''}
      </span>
      {order.delivery_claimed_at && (
        <span className="muted">Mağaza teslim ettiğini bildirdi: {formatDate(order.delivery_claimed_at)}</span>
      )}
      {order.delivery_disputed_at && (
        <div
          role="alert"
          style={{
            background: 'var(--accent-danger-light)',
            border: '1px solid var(--accent-danger)',
            color: 'var(--accent-danger)',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 8px',
            lineHeight: 1.45,
          }}
        >
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <AlertTriangle size={12} /> Müşteri itiraz etti
          </strong>
          <span style={{ marginLeft: 6, opacity: 0.85 }}>{formatDate(order.delivery_disputed_at)}</span>
          {order.delivery_dispute_note && (
            <div style={{ color: 'var(--text-primary)', marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              “{order.delivery_dispute_note}”
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** "Kargo kaydı": anlaşmalı kargo API'siyle açılan gönderinin kimliği (boşsa hiçbir şey). */
export function CarrierShipmentId({ id }: { id?: string }) {
  if (!id) return null
  return <span className="muted" title="Anlaşmalı kargo API'siyle açılan gönderi">Kargo kaydı: {id}</span>
}

/** Yola çıkmış mağaza teslimatı için operatörün "Teslimi onayla" düğmesi ve onay adımı. */
export function ConfirmDeliveryButton({ order, onDone, disabled, style }: {
  order: DeliveryOrder
  onDone: () => void
  disabled?: boolean
  style?: CSSProperties
}) {
  const { notify } = useToast()
  const [asking, setAsking] = useState(false)
  const mutation = useMutation({
    mutationFn: () => api.post(`/admin/v1/marketplace/seller-orders/${order.id}/confirm-delivery`, {}),
    onSuccess: () => {
      setAsking(false)
      notify('Teslim onaylandı; sipariş teslim edildi sayıldı ve hakediş süresi başladı.')
      onDone()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  if (order.delivery_mode !== 'seller' || order.fulfillment_status !== 'shipped') return null

  const which = order.display_id ? `#${order.display_id} siparişinin` : 'Bu siparişin'
  const message = order.delivery_disputed_at
    ? `${which} mağaza teslimatına müşteri itiraz etti. Teslimi onaylarsanız itiraz kapanır, sipariş teslim edildi sayılır ve satıcının hakediş süresi başlar. Bu işlem geri alınamaz; müşteriyle ve mağazayla teslimi doğruladıysanız devam edin.`
    : `${which} mağaza teslimatı teslim edildi sayılacak ve satıcının hakediş süresi başlayacak. Bu işlem geri alınamaz.`

  return (
    <>
      <button
        type="button"
        className="btn btn--secondary btn--sm"
        style={{ color: 'var(--accent-success)', ...style }}
        disabled={disabled || mutation.isPending}
        onClick={() => setAsking(true)}
      >
        <CheckCircle2 size={13} /> Teslimi onayla
      </button>
      {asking && (
        <ConfirmDialog
          title="Teslimi Onayla"
          message={message}
          confirmLabel="Teslimi Onayla"
          loading={mutation.isPending}
          onConfirm={() => mutation.mutate()}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  )
}
