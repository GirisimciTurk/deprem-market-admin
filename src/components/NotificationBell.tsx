import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  Store,
  PackagePlus,
  FileText,
  CheckCheck,
  Undo2,
  Wallet,
  Boxes,
  Bookmark,
  HardHat,
  Plane,
  Landmark,
  Handshake,
  BadgeCheck,
  MessageSquareText,
  Truck,
  PackageX,
} from 'lucide-react'
import { api } from '../lib/api'
import './NotificationBell.css'

// gobit operatör zili (GET /admin/v1/marketplace/notifications): en yeni önce,
// okundu bilgisi hesap başınadır (bir iş arkadaşının zili okunmamış kalır).
interface NotificationItem {
  id: string
  kind: string
  title: string
  detail?: string
  /** Kaydın kimliği (sipariş, iade, talep …). */
  ref: string
  read_at?: string | null
  created_at: string
}

const LIMIT = 50

// Alt-sipariş bildirimlerinin (ref = alt-sipariş kimliği) başlığı "… sipariş #1234"
// biçimindedir; alt-siparişten siparişe giden bir uç olmadığı için siparişler
// sayfası bu numarayla aranıp eşleşen sipariş açılır. Numara yoksa yalnız liste açılır.
const orderLink = (n: NotificationItem) => {
  const no = /#(\d+)/.exec(n.title)?.[1]
  return no ? `/orders?q=${encodeURIComponent(`#${no}`)}&open=1` : '/orders'
}

// Bildirim türü → simge, açılacak ekran ve (başlık sunucudan genel geliyorsa) tür etiketi.
const KINDS: Record<string, { icon: typeof Bell; path: string | ((n: NotificationItem) => string); label?: string }> = {
  product_approval: { icon: PackagePlus, path: '/product-approvals' },
  brand_request: { icon: Bookmark, path: '/brands' },
  application_approved: { icon: Store, path: '/sellers' },
  application_rejected: { icon: Store, path: '/sellers' },
  seller_iban_changed: { icon: Landmark, path: '/sellers' },
  return_opened: { icon: Undo2, path: '/returns' },
  return_received: { icon: Undo2, path: '/returns' },
  return_rejected: { icon: Undo2, path: '/returns' },
  order_refunded: { icon: Undo2, path: '/orders' },
  payout_failed: { icon: Wallet, path: '/sellers', label: 'Hakediş onayı yapılamadı' },
  payout_review: { icon: Wallet, path: '/sellers' },
  stock_low: { icon: Boxes, path: '/inventory' },
  service_requested: { icon: HardHat, path: '/service-requests' },
  service_unassigned: { icon: HardHat, path: '/service-requests' },
  havar_request: { icon: Plane, path: '/havar-requests' },
  application_new: { icon: Handshake, path: '/resellers' },
  expert_card: { icon: BadgeCheck, path: '/expert-cards' },
  expert_request: { icon: MessageSquareText, path: '/expert-requests' },
  delivery_disputed: { icon: Truck, path: orderLink, label: 'Müşteri teslimata itiraz etti' },
  parcel_returned: { icon: PackageX, path: orderLink, label: 'Kargo gönderisi iade oldu' },
  parcel_canceled: { icon: PackageX, path: orderLink, label: 'Kargo gönderisi iptal edildi' },
  // ref = satıcı kimliği: satıcının "Ödeme Hesabı (iyzico)" sekmesi açılır.
  submerchant_failed: {
    icon: Landmark,
    path: (n) => (n.ref ? `/sellers/${encodeURIComponent(n.ref)}?tab=payment` : '/sellers'),
    label: 'Satıcı ödeme hesabı (iyzico) reddedildi',
  },
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'az önce'
  if (m < 60) return `${m} dk önce`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} sa önce`
  const d = Math.floor(h / 24)
  return `${d} gün önce`
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const qc = useQueryClient()

  const { data } = useQuery({
    queryKey: ['admin-notifications'],
    queryFn: () => api.get<NotificationItem[]>('/admin/v1/marketplace/notifications', { limit: LIMIT }),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })

  const markRead = useMutation({
    mutationFn: (id?: string) =>
      id
        ? api.post(`/admin/v1/marketplace/notifications/${id}/read`)
        : api.post('/admin/v1/marketplace/notifications/read-all'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-notifications'] }),
  })

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  const items = data ?? []
  // Sunucu sayı vermez: okunmamışlar son LIMIT kayıt içinden sayılır.
  const unread = items.filter((n) => !n.read_at).length

  const onItemClick = (n: NotificationItem) => {
    if (!n.read_at) markRead.mutate(n.id)
    setOpen(false)
    const path = KINDS[n.kind]?.path
    if (path) navigate(typeof path === 'function' ? path(n) : path)
  }

  return (
    <div className="notif" ref={wrapRef}>
      <button
        className="header__icon-btn"
        title="Bildirimler"
        aria-label={`Bildirimler${unread ? `, ${unread} okunmamış` : ''}`}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={18} />
        {unread > 0 && <span className="notif__badge">{unread >= LIMIT ? `${LIMIT}+` : unread}</span>}
      </button>

      {open && (
        <div className="notif__panel" role="menu">
          <div className="notif__head">
            <span>Bildirimler</span>
            {unread > 0 && (
              <button
                className="notif__markall"
                onClick={() => markRead.mutate(undefined)}
                disabled={markRead.isPending}
              >
                <CheckCheck size={14} /> Tümünü okundu işaretle
              </button>
            )}
          </div>

          <div className="notif__list">
            {items.length === 0 ? (
              <div className="notif__empty">Henüz bildirim yok.</div>
            ) : (
              items.map((n) => {
                const Icon = KINDS[n.kind]?.icon ?? FileText
                const kindLabel = KINDS[n.kind]?.label
                return (
                  <button
                    key={n.id}
                    className={`notif__item${n.read_at ? '' : ' notif__item--unread'}`}
                    onClick={() => onItemClick(n)}
                    role="menuitem"
                  >
                    <span className="notif__icon">
                      <Icon size={16} />
                    </span>
                    <span className="notif__text">
                      {kindLabel && <span className="notif__kind">{kindLabel}</span>}
                      <span className="notif__title">{n.title}</span>
                      {n.detail && <span className="notif__body">{n.detail}</span>}
                      <span className="notif__time">{timeAgo(n.created_at)}</span>
                    </span>
                    {!n.read_at && <span className="notif__dot" />}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
