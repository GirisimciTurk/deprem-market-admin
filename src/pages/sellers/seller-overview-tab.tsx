import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Package, ShoppingBag, Wallet, Star, Percent, Truck, Megaphone } from 'lucide-react'
import { api } from '../../lib/api'
import { formatMoney } from '../../lib/format'
import { marketingConsentStatus, type MarketingConsentFields } from '../../lib/marketing-consent'
import type { SellerDelivery } from '../../lib/types'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import type { SellerScorecard } from '../../lib/scorecard'
import { bpsLabel, type SellerOverview, type SellerProduct, type SellerReturnRow } from './seller-detail-types'
import { Kpi } from './seller-detail-ui'

export function OverviewTab({ data, products, returns, rating }: {
  data: SellerOverview
  products: SellerProduct[]
  returns: SellerReturnRow[]
  rating?: SellerScorecard['rating']
}) {
  const e = data.earnings
  const cur = e.currency_code
  const published = products.filter((p) => p.status === 'published').length
  const proposed = products.filter((p) => p.status === 'proposed').length
  const openReturns = returns.filter((r) => r.status === 'requested' || r.status === 'received').length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
        <Kpi icon={<Package size={18} />} label="Ürün" value={String(data.product_count)}
          sub={`${published} yayında · ${proposed} onay bekliyor`} />
        <Kpi icon={<ShoppingBag size={18} />} label="Sipariş" value={String(data.orders)}
          sub="İptal edilenler hariç" />
        <Kpi icon={<Wallet size={18} />} label="Toplam Ciro" value={formatMoney(e.gross_sales, cur)}
          sub={`Komisyon: ${formatMoney(e.total_commission, cur)}`} />
        <Kpi icon={<Star size={18} />} label="Puan"
          value={rating && rating.count > 0 ? rating.avg.toFixed(1) : '—'}
          sub={`${rating?.count ?? 0} yayındaki değerlendirme`} />
      </div>

      {/* Finansal özet */}
      <div className="card" style={{ padding: '20px' }}>
        <h3 style={{ fontSize: '0.95rem', fontWeight: 600, marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Wallet size={16} /> Finansal Özet
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '14px' }}>
          <Kpi label="Net Hakediş" value={formatMoney(e.total_earning, cur)} sub="İade ve kargo gideri düşülmüş" />
          <Kpi label="Hakediş Bekleyen" value={formatMoney(e.pending_balance, cur)} />
          <Kpi label="Ödenebilir Bakiye" value={formatMoney(e.eligible_balance, cur)} highlight />
          <Kpi label="Ödenen" value={formatMoney(e.paid_total, cur)}
            sub={e.debt > 0 ? `Satıcı borcu: ${formatMoney(e.debt, cur)}` : undefined} />
          <Kpi label="İade Edilen" value={formatMoney(e.total_returned, cur)}
            sub={`${data.returns} iade · ${openReturns} açık`} />
          <Kpi label="Kargo Gideri" value={formatMoney(e.total_cargo_fee, cur)}
            sub={`Kargo payı: ${formatMoney(e.total_shipping, cur)}`} />
        </div>
      </div>

      <DeliveryCard sellerId={data.seller.id} currency={cur} />

      <MarketingConsentCard seller={data.seller} />

      {/* Komisyon bilgi notu */}
      <div className="card" style={{ padding: '16px 20px', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
        <Percent size={18} style={{ color: 'var(--accent-primary)', flexShrink: 0, marginTop: 2 }} />
        <div style={{ fontSize: '0.85rem', lineHeight: 1.6 }}>
          <strong>Komisyon önceliği:</strong> Standart komisyon tüm kategorilerde %8 + KDV'dir. Bir kalemin komisyonu önce ürünün <Link to="/commission-rules" style={{ color: 'var(--accent-primary)' }}>istisnai kategori kuralından</Link> belirlenir;
          kategori kuralı yoksa bu satıcının sabit oranı (<strong>{bpsLabel(data.seller.commission_rate_bps)}</strong>) uygulanır.
          Ana mağaza ürünleri komisyonsuzdur (%0). Satıcının sabit oranını <em>Bilgiler & Ayarlar</em> sekmesinden değiştirebilirsiniz.
        </div>
      </div>
    </div>
  )
}

/** Mağazanın kendi aracıyla teslimat ayarı (salt okunur; satıcı panelinden düzenlenir). */
function DeliveryCard({ sellerId, currency }: { sellerId: string; currency?: string }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['seller-delivery', sellerId],
    queryFn: () => api.get<SellerDelivery>(`/admin/v1/marketplace/sellers/${sellerId}/delivery`),
  })
  const fees = data?.fees ?? []
  const threshold = data?.free_threshold

  return (
    <div className="card" style={{ padding: '20px' }}>
      <h3 style={{ fontSize: '0.95rem', fontWeight: 600, marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Truck size={16} /> Mağaza Teslimatı
        {data && (
          <span className={`badge badge--${data.active ? 'success' : 'neutral'}`} style={{ marginLeft: 'auto' }}>
            {data.active ? 'Aktif' : 'Pasif'}
          </span>
        )}
      </h3>
      {isLoading ? <LoadingState label="Teslimat ayarı yükleniyor..." />
        : isError || !data ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        : (
          <>
            <p className="muted" style={{ fontSize: '0.8rem', marginTop: '-6px', marginBottom: '14px', lineHeight: 1.5 }}>
              Kargoya uygun olmayan ürünleri ("Mağaza kendi aracıyla teslim eder" işaretli) mağaza bu illere kendisi götürür.
              Ayarı satıcı, satıcı panelinden düzenler.
              {!data.active && ' Teslimat pasifken bu tür ürünler içeren sepetler teslim edilemez.'}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              <Kpi label="Teslim Süresi" value={data.lead_days > 0 ? `${data.lead_days} gün` : '—'} />
              <Kpi label="Ücretsiz Teslimat Sınırı"
                value={threshold == null ? 'Yok' : threshold === 0 ? 'Her siparişte' : formatMoney(threshold, currency)}
                sub={threshold == null ? 'Teslimat her zaman ücretli' : threshold === 0 ? 'Teslimat her zaman ücretsiz' : 've üzeri sepette ücretsiz'} />
              <Kpi label="Teslim Edilen İl" value={String(fees.length)} />
            </div>
            {fees.length === 0 ? (
              <div className="muted" style={{ fontSize: '0.85rem' }}>Tanımlı il yok.</div>
            ) : (
              <div className="table-container" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr><th>İl</th><th style={{ textAlign: 'right' }}>Teslimat Ücreti</th></tr>
                  </thead>
                  <tbody>
                    {fees.map((f) => (
                      <tr key={f.province}>
                        <td>{f.province}</td>
                        <td className="nowrap" style={{ textAlign: 'right' }}>{f.fee > 0 ? formatMoney(f.fee, currency) : 'Ücretsiz'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
    </div>
  )
}

/** Ticari elektronik ileti izni (salt okunur; satıcı panelinden açılıp kapatılır). */
function MarketingConsentCard({ seller }: { seller: MarketingConsentFields }) {
  const st = marketingConsentStatus(seller)

  return (
    <div className="card" style={{ padding: '16px 20px', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
      <Megaphone size={18} style={{ color: 'var(--accent-primary)', flexShrink: 0, marginTop: 2 }} />
      <div style={{ fontSize: '0.85rem', lineHeight: 1.6, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <strong>Ticari Elektronik İleti İzni</strong>
          <span className={`badge badge--${st.variant}`}>{st.label}</span>
          {st.detail && <span className="muted">{st.detail}</span>}
        </div>
        <div className="muted" style={{ fontSize: '0.8rem' }}>
          E-posta, telefon ve WhatsApp ile duyuru izni; sözleşmeden ayrıdır ve isteğe bağlıdır. Satıcı panelinden
          açılıp kapatılır.
        </div>
      </div>
    </div>
  )
}
