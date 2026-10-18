import { useState, useMemo, lazy, Suspense } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, type Counted } from '../../lib/api'
import { formatMoney } from '../../lib/format'
import { orderStatus } from '../../lib/statusLabels'
import Badge from '../../components/ui/Badge'
import {
  ShoppingCart,
  Users,
  DollarSign,
  Clock,
  AlertTriangle,
  MessageSquare,
  RefreshCw,
  Percent,
  Truck,
} from 'lucide-react'
import Header from '../../components/layout/Header'
import {
  type TimeRange,
  type OrderRow,
  type ChartPoint,
  RANGE_LABELS,
  REVENUE_TITLE,
  isPlaced,
  orderRevenue,
  placedAt,
  getWindow,
  getBuckets,
  pct,
  relTime,
} from './dashboard-utils'
import { StatCard } from './dashboard-widgets'
// Grafikler ayrı chunk + lazy → recharts (~327KB) Dashboard'ın ilk render'ını bloklamaz.
const RevenueChart = lazy(() => import('./dashboard-charts').then((m) => ({ default: m.RevenueChart })))
const StatusDonut = lazy(() => import('./dashboard-charts').then((m) => ({ default: m.StatusDonut })))
import './Dashboard.css'

/** Pazaryeri panosu (GET /admin/v1/marketplace/dashboard); tutarlar kuruş. */
interface Pano {
  orders_last_30_days: number
  revenue_last_30_days: number
  pending_shipments: number
  in_transit: number
  pending_returns: number
  open_applications: number
  unanswered_questions: number
  open_service_requests: number
  owed_to_sellers: number
  seller_debts: number
  low_stock_variants: number
}

// gobit listeleri sayfa başına en çok 100 kayıt verir; grafikler için en yeni
// kayıtlar sayfa sayfa okunur (en çok MAX_ROWS). Daha eski kayıtlar "Tüm
// Zamanlar" grafiğine girmez.
const PAGE = 100
const MAX_ROWS = 500

async function newest<T>(path: string): Promise<Counted<T>> {
  const items: T[] = []
  let count = 0
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const page = await api.list<T>(path, { limit: PAGE, offset })
    items.push(...page.items)
    count = page.count
    if (page.items.length < PAGE || items.length >= count) break
  }
  return { items, count }
}

export default function Dashboard() {
  const [range, setRange] = useState<TimeRange>('7days')

  const {
    data: ordersResp,
    refetch: refetchOrders,
    isFetching: ordersFetching,
    isLoading: ordersLoading,
  } = useQuery({
    queryKey: ['dashboard-orders'],
    queryFn: () => newest<OrderRow>('/admin/v1/orders'),
  })
  const orders = useMemo(() => ordersResp?.items ?? [], [ordersResp])

  const { data: customersResp } = useQuery({
    queryKey: ['dashboard-customers'],
    queryFn: () => newest<{ id: string; created_at: string }>('/admin/v1/customers'),
  })
  const customers = useMemo(() => customersResp?.items ?? [], [customersResp])
  const customerCount = customersResp?.count ?? customers.length

  const { data: reviewsResp } = useQuery({
    queryKey: ['dashboard-reviews-pending'],
    queryFn: () => api.list('/admin/v1/reviews', { status: 'submitted', limit: 1 }),
  })
  const pendingReviews = reviewsResp?.count ?? 0

  const { data: pano, refetch: refetchPano } = useQuery({
    queryKey: ['dashboard-pano'],
    queryFn: () => api.get<Pano>('/admin/v1/marketplace/dashboard'),
  })
  const lowStock = pano?.low_stock_variants ?? 0

  // ─── Tüm metrikler gerçek siparişlerden hesaplanır ────────────────
  const m = useMemo(() => {
    const now = new Date()
    const { start, end, prevStart, prevEnd } = getWindow(range, now)

    const inRange = orders.filter((o) => {
      const d = placedAt(o)
      return d >= start && d <= end && isPlaced(o)
    })
    const inPrev =
      prevStart && prevEnd
        ? orders.filter((o) => {
            const d = placedAt(o)
            return d >= prevStart && d < prevEnd && isPlaced(o)
          })
        : []

    const revenue = inRange.reduce((s, o) => s + orderRevenue(o), 0)
    const prevRevenue = inPrev.reduce((s, o) => s + orderRevenue(o), 0)
    const count = inRange.length
    const avg = count > 0 ? revenue / count : 0
    const prevAvg = inPrev.length > 0 ? prevRevenue / inPrev.length : 0

    // Yeni müşteriler (seçili pencerede)
    const newCustomers = customers.filter((c) => {
      const d = new Date(c.created_at)
      return d >= start && d <= end
    }).length

    // Grafik
    const firstOrder = orders.length ? placedAt(orders[orders.length - 1]) : null
    const buckets = getBuckets(range, now, firstOrder)
    const chart: ChartPoint[] = buckets.map((b, i) => {
      const next = buckets[i + 1]?.start ?? new Date(end.getTime() + 1)
      const inBucket = inRange.filter((o) => {
        const d = placedAt(o)
        return d >= b.start && d < next
      })
      return {
        name: b.label,
        value: Math.round(inBucket.reduce((s, o) => s + orderRevenue(o), 0)),
        orders: inBucket.length,
      }
    })

    // Sipariş durum dağılımı (donut) — pencere içi, iptaller dahil
    const statusCounts: Record<string, number> = {}
    orders.forEach((o) => {
      const d = placedAt(o)
      if (d < start || d > end) return
      statusCounts[o.status] = (statusCounts[o.status] || 0) + 1
    })
    const statusShare = Object.entries(statusCounts)
      .map(([k, v]) => ({ name: orderStatus(k).label, value: v }))
      .sort((a, b) => b.value - a.value)

    return {
      revenue,
      count,
      avg,
      newCustomers,
      chart,
      statusShare,
      revChange: pct(revenue, prevRevenue),
      countChange: pct(count, inPrev.length),
      avgChange: pct(avg, prevAvg),
      hasPrev: prevStart !== null,
      recent: inRange.slice(0, 5),
    }
  }, [range, orders, customers])

  // ─── Türetilmiş gerçek aktivite akışı ─────────────────────────────
  const activities = useMemo(() => {
    const items: { id: string; text: string; status: string; time: string }[] = []
    orders.slice(0, 3).forEach((o) => {
      items.push({
        id: `o-${o.id}`,
        text: `Yeni sipariş #${o.display_id} (${formatMoney(o.total, o.currency_code)})`,
        status: 'success',
        time: relTime(o.placed_at ?? o.created_at),
      })
    })
    if (pendingReviews > 0) {
      items.push({
        id: 'rev',
        text: `${pendingReviews} ürün yorumu onay bekliyor`,
        status: 'warning',
        time: 'şimdi',
      })
    }
    if (lowStock > 0) {
      items.push({
        id: 'stock',
        text: `${lowStock} varyant kritik stok eşiğinin altında`,
        status: 'danger',
        time: 'şimdi',
      })
    }
    return items
  }, [orders, pendingReviews, lowStock])

  const handleRefresh = () => {
    refetchOrders()
    refetchPano()
  }

  // Pazaryeri panosundan bekleyen işler (anlık).
  const queue = pano
    ? [
        { label: 'Kargolanmayı bekleyen satıcı siparişi', value: pano.pending_shipments, to: '/orders' },
        { label: 'Açık iade', value: pano.pending_returns, to: '/returns' },
        { label: 'Yanıtsız ürün sorusu', value: pano.unanswered_questions, to: '/product-questions' },
        { label: 'Bekleyen satıcı başvurusu', value: pano.open_applications, to: '/sellers' },
        { label: 'Açık hizmet talebi', value: pano.open_service_requests, to: '/service-requests' },
      ]
    : []

  const stats = [
    {
      title: REVENUE_TITLE[range],
      value: formatMoney(Math.round(m.revenue * 100), 'try'),
      change: m.revChange.change,
      trend: m.revChange.trend,
      icon: <DollarSign size={20} />,
      color: 'primary',
    },
    {
      title: 'Sipariş Sayısı',
      value: String(m.count),
      change: m.countChange.change,
      trend: m.countChange.trend,
      icon: <ShoppingCart size={20} />,
      color: 'success',
    },
    {
      title: 'Sepet Ortalaması',
      value: formatMoney(Math.round(m.avg * 100), 'try'),
      change: m.avgChange.change,
      trend: m.avgChange.trend,
      icon: <Percent size={20} />,
      color: 'info',
    },
    {
      title: 'Toplam Müşteri',
      value: String(customerCount),
      change: `+${m.newCustomers}`,
      trend: 'up' as const,
      icon: <Users size={20} />,
      color: 'warning',
    },
  ]

  return (
    <>
      <Header title="Dashboard" subtitle="Gerçek zamanlı operasyonel durum paneli ve istatistikleri" />
      <div className="dashboard">
        <div className="dashboard__controls animate-fadeIn">
          <div className="dashboard__filter-group">
            {(Object.keys(RANGE_LABELS) as TimeRange[]).map((r) => (
              <button
                key={r}
                className={`dashboard__filter-btn ${range === r ? 'active' : ''}`}
                onClick={() => setRange(r)}
              >
                {RANGE_LABELS[r]}
              </button>
            ))}
          </div>
          <button
            className={`btn btn--secondary btn--sm ${ordersFetching ? 'refresh-spin' : ''}`}
            onClick={handleRefresh}
          >
            <RefreshCw size={14} /> Yenile
          </button>
        </div>

        {/* Primary Stats */}
        <div className="dashboard__stats">
          {stats.map((stat, i) => (
            <StatCard key={i} {...stat} showChange={m.hasPrev || stat.title === 'Toplam Müşteri'} />
          ))}
        </div>

        {/* Secondary Info */}
        <div className="dashboard__sub-stats animate-fadeIn">
          <div className="sub-stat-card">
            <div className="sub-stat-card__icon text-primary"><Users size={16} /></div>
            <div>
              <span className="sub-stat-card__label">Yeni Müşteriler ({RANGE_LABELS[range]})</span>
              <span className="sub-stat-card__val">+{m.newCustomers}</span>
            </div>
          </div>
          <div className="sub-stat-card">
            <div className="sub-stat-card__icon text-warning"><AlertTriangle size={16} /></div>
            <div>
              <span className="sub-stat-card__label">Düşük Stok Uyarıları</span>
              <span className="sub-stat-card__val">{lowStock} Varyant</span>
            </div>
          </div>
          <div className="sub-stat-card">
            <div className="sub-stat-card__icon text-info"><Truck size={16} /></div>
            <div>
              <span className="sub-stat-card__label">Kargodaki Siparişler</span>
              <span className="sub-stat-card__val">{pano?.in_transit ?? '—'}</span>
            </div>
          </div>
          <div className="sub-stat-card">
            <div className="sub-stat-card__icon text-success"><MessageSquare size={16} /></div>
            <div>
              <span className="sub-stat-card__label">Bekleyen Yorumlar</span>
              <span className="sub-stat-card__val">{pendingReviews} Yorum</span>
            </div>
          </div>
        </div>

        {/* Charts — recharts lazy yüklenir; kartlar/tablo önce render olur */}
        <Suspense fallback={<div className="dashboard__charts"><div className="card dashboard__chart-card" style={{ minHeight: 320 }} /><div className="card dashboard__chart-card" style={{ minHeight: 320 }} /></div>}>
          <div className="dashboard__charts">
            <RevenueChart data={m.chart} rangeLabel={RANGE_LABELS[range]} revChange={m.revChange} />
            <StatusDonut data={m.statusShare} rangeLabel={RANGE_LABELS[range]} />
          </div>
        </Suspense>

        {/* Action Center */}
        <div className="dashboard__action-grid animate-fadeIn">
          {/* Recent Orders (real) */}
          <div className="card dashboard__table-card">
            <div className="dashboard__section-header">
              <div>
                <h3>Son Siparişler</h3>
                <p className="card-subtitle">{RANGE_LABELS[range]} içindeki son siparişler</p>
              </div>
            </div>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Sipariş</th>
                    <th>Müşteri</th>
                    <th>Tutar</th>
                    <th>Durum</th>
                    <th>Tarih</th>
                  </tr>
                </thead>
                <tbody>
                  {ordersLoading ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-tertiary)' }}>Yükleniyor…</td></tr>
                  ) : m.recent.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-tertiary)' }}>Bu dönemde sipariş yok.</td></tr>
                  ) : (
                    m.recent.map((o) => (
                      <tr key={o.id}>
                        <td><strong>#{o.display_id}</strong></td>
                        <td>{o.email || '-'}</td>
                        <td><strong>{formatMoney(o.total, o.currency_code)}</strong></td>
                        <td><Badge status={orderStatus(o.status)} /></td>
                        <td><span className="dashboard__time"><Clock size={12} /> {relTime(o.placed_at ?? o.created_at)}</span></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bekleyen işler (pazaryeri panosu) */}
          <div className="card dashboard__watchlist-card">
            <div className="dashboard__section-header">
              <div>
                <h3>Bekleyen İşler</h3>
                <p className="card-subtitle">Pazaryerinde müdahale bekleyenler</p>
              </div>
              {lowStock > 0 && <span className="badge badge--danger-light text-danger">{lowStock} kritik stok</span>}
            </div>
            <div className="dashboard__watchlist">
              {!pano ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.85rem' }}>Yükleniyor…</div>
              ) : (
                <>
                  {queue.map((q) => (
                    <Link key={q.label} to={q.to} className="watchlist-item" style={{ textDecoration: 'none', color: 'inherit' }}>
                      <div className="watchlist-item__header">
                        <span className="watchlist-item__name">{q.label}</span>
                        <span className={`watchlist-item__count ${q.value > 0 ? 'text-warning' : 'muted'}`}>{q.value}</span>
                      </div>
                    </Link>
                  ))}
                  <div className="watchlist-item">
                    <div className="watchlist-item__header">
                      <span className="watchlist-item__name">Satıcılara ödenecek</span>
                      <span className="watchlist-item__count">{formatMoney(pano.owed_to_sellers, 'TRY')}</span>
                    </div>
                  </div>
                  {pano.seller_debts > 0 && (
                    <div className="watchlist-item">
                      <div className="watchlist-item__header">
                        <span className="watchlist-item__name">Satıcı borçları</span>
                        <span className="watchlist-item__count text-danger">{formatMoney(pano.seller_debts, 'TRY')}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Activity feed (derived from real data) */}
          <div className="card dashboard__logs-card">
            <div className="dashboard__section-header">
              <div>
                <h3>Son Hareketler</h3>
                <p className="card-subtitle">Gerçek verilerden türetilmiş özet</p>
              </div>
              <span className="live-badge"><span className="live-dot"></span> Canlı</span>
            </div>
            <div className="dashboard__logs">
              {activities.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.85rem' }}>Henüz hareket yok.</div>
              ) : (
                activities.map((log) => (
                  <div key={log.id} className="log-item">
                    <div className="log-item__header">
                      <span className={`log-item__dot log-item__dot--${log.status}`}></span>
                      <p className="log-item__text">{log.text}</p>
                    </div>
                    <span className="log-item__time">{log.time}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

