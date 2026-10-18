import { Link } from 'react-router-dom'
import { Package, ShoppingBag, Wallet, Star, Percent } from 'lucide-react'
import { formatMoney } from '../../lib/format'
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

      {/* Komisyon bilgi notu */}
      <div className="card" style={{ padding: '16px 20px', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
        <Percent size={18} style={{ color: 'var(--accent-primary)', flexShrink: 0, marginTop: 2 }} />
        <div style={{ fontSize: '0.85rem', lineHeight: 1.6 }}>
          <strong>Komisyon önceliği:</strong> Bir kalemin komisyonu önce ürünün <Link to="/commission-rules" style={{ color: 'var(--accent-primary)' }}>kategori kuralından</Link> belirlenir;
          kategori kuralı yoksa bu satıcının sabit oranı (<strong>{bpsLabel(data.seller.commission_rate_bps)}</strong>) uygulanır.
          Ana mağaza ürünleri komisyonsuzdur (%0). Satıcının sabit oranını <em>Bilgiler & Ayarlar</em> sekmesinden değiştirebilirsiniz.
        </div>
      </div>
    </div>
  )
}
