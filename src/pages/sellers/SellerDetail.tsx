import { useState, type ReactNode } from 'react'
import { toReachableImageUrl } from '../../lib/image-url'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Store,
  Home,
  Star,
  Wallet,
  Package,
  Undo2,
  Check,
  Ban,
  Info,
  Award,
  Landmark,
} from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import type { StatusMeta } from '../../lib/statusLabels'
import type { SellerScorecard, SellerAnalytics } from '../../lib/scorecard'
import { bpsLabel, PERFORMANCE_DAYS, type SellerStatus, type SellerOverview, type SellerProduct, type SellerReturnRow, type Seller } from './seller-detail-types'
import { OverviewTab } from './seller-overview-tab'
import { PerformanceTab } from './seller-performance-tab'
import { SettingsTab } from './seller-settings-tab'
import { OrdersTab } from './seller-orders-tab'
import { ProductsTab } from './seller-products-tab'
import { ReviewsTab } from './seller-reviews-tab'
import { ReturnsTab } from './seller-returns-tab'
import { PaymentTab } from './seller-payment-tab'
import { useSellerPaymentAccount } from './seller-payment-query'
import { paymentAccountStatus } from '../../lib/payment-account'

function statusBadge(status: SellerStatus): StatusMeta {
  if (status === 'active') return { label: 'Aktif', variant: 'success' }
  if (status === 'suspended') return { label: 'Askıda', variant: 'danger' }
  return { label: 'Beklemede', variant: 'warning' }
}

type Tab = 'overview' | 'performance' | 'settings' | 'payment' | 'orders' | 'products' | 'reviews' | 'returns'

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'overview', label: 'Genel Bakış', icon: <Store size={15} /> },
  { id: 'performance', label: 'Karne & Analitik', icon: <Award size={15} /> },
  { id: 'settings', label: 'Bilgiler & Ayarlar', icon: <Info size={15} /> },
  { id: 'payment', label: 'Ödeme Hesabı (iyzico)', icon: <Landmark size={15} /> },
  { id: 'orders', label: 'Siparişler & Ödeme', icon: <Wallet size={15} /> },
  { id: 'products', label: 'Ürünler', icon: <Package size={15} /> },
  { id: 'reviews', label: 'Değerlendirmeler', icon: <Star size={15} /> },
  { id: 'returns', label: 'İadeler', icon: <Undo2 size={15} /> },
]

export default function SellerDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { notify } = useToast()
  const qc = useQueryClient()
  // ?tab=payment gibi bir bağlantı (ör. "iyzico kaydı reddedildi" bildirimi) sekmeyi doğrudan açar.
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => {
    const t = searchParams.get('tab')
    return TABS.some((x) => x.id === t) ? (t as Tab) : 'overview'
  })
  const [confirmSuspend, setConfirmSuspend] = useState(false)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['seller-overview', id],
    queryFn: () => api.get<SellerOverview>(`/admin/v1/marketplace/sellers/${id}/overview`),
    enabled: !!id,
  })
  const { data: products } = useQuery({
    queryKey: ['seller-products', id],
    queryFn: () => api.get<SellerProduct[]>(`/admin/v1/marketplace/sellers/${id}/products`),
    enabled: !!id,
  })
  const { data: returns } = useQuery({
    queryKey: ['seller-returns', id],
    queryFn: () => api.get<SellerReturnRow[]>(`/admin/v1/marketplace/sellers/${id}/returns`),
    enabled: !!id,
  })
  // Başlıktaki "Ödeme" rozeti; aynı sorgu "Ödeme Hesabı (iyzico)" sekmesinde de kullanılır.
  const { data: paymentAccount } = useSellerPaymentAccount(id)
  // Başlıktaki puan karneden gelir; aynı sorgu "Karne & Analitik" sekmesinde de kullanılır.
  const { data: perf } = useQuery({
    queryKey: ['seller-performance', id, PERFORMANCE_DAYS],
    queryFn: () =>
      api.get<{ scorecard: SellerScorecard; analytics: SellerAnalytics }>(
        `/admin/v1/marketplace/sellers/${id}/performance`, { days: PERFORMANCE_DAYS }),
    enabled: !!id,
  })

  function refresh() {
    qc.invalidateQueries({ queryKey: ['seller-overview', id] })
    qc.invalidateQueries({ queryKey: ['sellers'] })
    qc.invalidateQueries({ queryKey: ['seller-scorecards'] })
  }

  const statusMutation = useMutation({
    mutationFn: (status: SellerStatus) => api.post<Seller>(`/admin/v1/marketplace/sellers/${id}/status`, { status }),
    onSuccess: (_r, status) => {
      notify(status === 'active' ? 'Satıcı aktifleştirildi.' : status === 'suspended' ? 'Satıcı askıya alındı.' : 'Güncellendi.')
      setConfirmSuspend(false)
      refresh()
    },
    onError: (e: Error) => {
      setConfirmSuspend(false)
      notify(e.message, 'error')
    },
  })

  if (isLoading) {
    return (
      <>
        <Header title="Satıcı Detayı" subtitle="Yükleniyor..." />
        <div style={{ padding: '24px' }}><LoadingState label="Satıcı verisi yükleniyor..." /></div>
      </>
    )
  }
  if (isError || !data) {
    return (
      <>
        <Header title="Satıcı Detayı" />
        <div style={{ padding: '24px' }}>
          <button className="btn btn--secondary" onClick={() => navigate('/sellers')} style={{ marginBottom: 16 }}>
            <ArrowLeft size={16} /> Satıcılara Dön
          </button>
          <ErrorState message={(error as Error)?.message || 'Satıcı yüklenemedi.'} onRetry={() => refetch()} />
        </div>
      </>
    )
  }

  const s = data.seller
  const rating = perf?.scorecard.rating
  const proposedCount = (products ?? []).filter((p) => p.status === 'proposed').length
  const requestedReturns = (returns ?? []).filter((r) => r.status === 'requested').length

  return (
    <>
      <Header title={s.name} subtitle={`Satıcı yönetimi · /${s.handle}`} />

      <div style={{ padding: '24px' }}>
        {/* Back + identity */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <button className="btn btn--secondary btn--sm" onClick={() => navigate('/sellers')}>
            <ArrowLeft size={15} /> Satıcılar
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: 44, height: 44, borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            }}>
              {s.logo ? <img src={toReachableImageUrl(s.logo)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : s.is_house ? <Home size={20} className="muted" /> : <Store size={20} className="muted" />}
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                {s.name}
                <Badge status={statusBadge(s.status)} />
                {s.is_house && <Badge status={{ label: 'Ana Mağaza', variant: 'info' }} />}
                {s.featured && <Badge status={{ label: 'Öne Çıkan', variant: 'warning' }} />}
                {paymentAccount && (
                  <button
                    type="button"
                    onClick={() => setTab('payment')}
                    title={paymentAccount.status === 'error' ? `iyzico: ${paymentAccount.error}` : 'Ödeme hesabı (iyzico)'}
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                  >
                    <Badge status={{ ...paymentAccountStatus(paymentAccount.status), label: `iyzico: ${paymentAccountStatus(paymentAccount.status).label}` }} />
                  </button>
                )}
              </div>
              <div className="muted" style={{ fontSize: '0.8rem' }}>
                {rating && rating.count > 0 ? <><Star size={11} style={{ fill: 'var(--accent-warning)', color: 'var(--accent-warning)', verticalAlign: 'middle' }} /> {rating.avg.toFixed(1)} ({rating.count}) · </> : ''}
                Komisyon {bpsLabel(s.commission_rate_bps)} · {data.account_count > 0 ? `${data.account_count} panel hesabı` : 'Panel hesabı yok'}
              </div>
            </div>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
            {s.status !== 'active' && (
              <button className="btn btn--primary btn--sm" onClick={() => statusMutation.mutate('active')} disabled={statusMutation.isPending}>
                <Check size={15} /> Aktifleştir
              </button>
            )}
            {s.status === 'active' && !s.is_house && (
              <button className="btn btn--secondary btn--sm" style={{ color: 'var(--accent-warning)' }}
                onClick={() => setConfirmSuspend(true)}
                disabled={statusMutation.isPending}>
                <Ban size={15} /> Askıya Al
              </button>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '4px', borderBottom: '1px solid var(--border-primary)', marginBottom: '24px', flexWrap: 'wrap' }}>
          {TABS.map((t) => {
            const badgeCount = t.id === 'returns' ? requestedReturns
              : t.id === 'products' ? proposedCount
              : t.id === 'payment' && paymentAccount && paymentAccount.status !== 'ready' ? 1 : 0
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className="btn btn--ghost"
                style={{
                  borderRadius: 0,
                  borderBottom: tab === t.id ? '2px solid var(--accent-primary)' : '2px solid transparent',
                  color: tab === t.id ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  fontWeight: tab === t.id ? 600 : 500,
                  padding: '10px 14px',
                  display: 'flex', alignItems: 'center', gap: '6px',
                }}
              >
                {t.icon} {t.label}
                {badgeCount > 0 && (
                  <span style={{
                    background: 'var(--accent-warning)', color: '#000', borderRadius: '999px',
                    fontSize: '0.68rem', fontWeight: 700, padding: '1px 6px', minWidth: 16, textAlign: 'center',
                  }}>{t.id === 'payment' ? '!' : badgeCount}</span>
                )}
              </button>
            )
          })}
        </div>

        {tab === 'overview' && <OverviewTab data={data} products={products ?? []} returns={returns ?? []} rating={rating} />}
        {tab === 'performance' && <PerformanceTab sellerId={id} />}
        {tab === 'settings' && <SettingsTab key={s.id} seller={s} accountCount={data.account_count} onSaved={refresh} />}
        {tab === 'payment' && <PaymentTab sellerId={id} />}
        {tab === 'orders' && <OrdersTab sellerId={id} sellerName={s.name} />}
        {tab === 'products' && <ProductsTab products={products} />}
        {tab === 'reviews' && <ReviewsTab sellerId={id} />}
        {tab === 'returns' && <ReturnsTab returns={returns} />}
      </div>

      {confirmSuspend && (
        <ConfirmDialog
          title="Satıcıyı Askıya Al"
          message={`"${s.name}" satıcısını askıya almak istediğinize emin misiniz? Satışları durur.`}
          confirmLabel="Askıya Al"
          danger
          loading={statusMutation.isPending}
          onConfirm={() => statusMutation.mutate('suspended')}
          onCancel={() => setConfirmSuspend(false)}
        />
      )}
    </>
  )
}
