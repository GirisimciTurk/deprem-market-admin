import { useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { format } from 'date-fns'
import { tr } from 'date-fns/locale'
import { Landmark, X } from 'lucide-react'
import Header from '../../components/layout/Header'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { api } from '../../lib/api'
import { formatMoney } from '../../lib/format'
import { stopajLabel } from '../../lib/service-payment'

// %1 e-ticaret stopajı (GVK md. 94) aylık beyan dökümü. Tutarlar kuruş.
// Aylar hakedişin ödendiği tarihe (Europe/Istanbul) göre gruplanır; yalnız ödeme olan aylar gelir.

interface StopajMonth {
  month: string
  payout_count: number
  seller_count: number
  base_amount: number
  stopaj_amount: number
  product_stopaj: number
  service_stopaj: number
}

/** GET /admin/v1/marketplace/stopaj?year=YYYY */
interface StopajYear {
  rate_bps: number
  year: number
  months: StopajMonth[] | null
  total_stopaj: number
}

interface StopajSeller {
  seller_id: string
  seller_name: string
  legal_name: string
  tax_number: string
  identity_number: string
  payout_count: number
  base_amount: number
  stopaj_amount: number
}

/** GET /admin/v1/marketplace/stopaj/{YYYY-MM} */
interface StopajMonthDetail {
  month: string
  rate_bps: number
  sellers: StopajSeller[] | null
  total_stopaj: number
}

const CURRENT_YEAR = new Date().getFullYear()
const YEARS = Array.from({ length: CURRENT_YEAR - 2024 + 1 }, (_, i) => CURRENT_YEAR - i)

/** "2026-12" → "Aralık 2026". */
function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  if (!y || !m) return month
  const s = format(new Date(y, m - 1, 1), 'LLLL yyyy', { locale: tr })
  return s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1)
}

export default function Stopaj() {
  const [year, setYear] = useState(CURRENT_YEAR)
  const [month, setMonth] = useState<string | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['stopaj', year],
    queryFn: () => api.get<StopajYear>('/admin/v1/marketplace/stopaj', { year }),
    placeholderData: keepPreviousData,
  })
  const months = data?.months ?? []
  const title = stopajLabel(data?.rate_bps)

  return (
    <>
      <Header
        title="E-ticaret Stopajı"
        subtitle="Satıcı hakedişlerinden kesilen stopajın aylık muhtasar beyan dökümü"
        actions={
          <select
            value={year}
            onChange={(e) => { setYear(Number(e.target.value)); setMonth(null) }}
            style={{ width: 'auto', minWidth: 110 }}
          >
            {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        }
      />

      <div style={{ padding: 24 }}>
        <p className="muted" style={{ fontSize: '0.8rem', marginTop: 0, marginBottom: 16 }}>
          {title}: satıcıya yapılan her hakediş ödemesinde KDV hariç mal/hizmet bedeli üzerinden kesilir ve
          platform tarafından beyan edilip ödenir. Ana mağaza stopajdan muaftır. Aylar, ödemenin yapıldığı
          tarihe (Türkiye saati) göre gruplanır. Ayrıntı için bir aya tıklayın.
        </p>

        {isLoading ? <LoadingState label="Stopaj dökümü yükleniyor..." />
          : isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
          : months.length === 0 ? (
            <EmptyState icon={<Landmark size={26} />} title={`${year} yılında stopaj kesilen ödeme yok.`} />
          ) : (
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th>Ay</th>
                    <th>Ödeme Sayısı</th>
                    <th>Satıcı Sayısı</th>
                    <th>Matrah (KDV hariç)</th>
                    <th>{title}</th>
                    <th>Ürün</th>
                    <th>Hizmet</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => (
                    <tr
                      key={m.month}
                      onClick={() => setMonth(m.month === month ? null : m.month)}
                      style={{ cursor: 'pointer', background: m.month === month ? 'var(--accent-primary-light, var(--bg-secondary))' : undefined }}
                      title="Satıcı dökümünü göster"
                    >
                      <td style={{ fontWeight: 600 }}>{monthLabel(m.month)}</td>
                      <td>{m.payout_count}</td>
                      <td>{m.seller_count}</td>
                      <td className="nowrap">{formatMoney(m.base_amount)}</td>
                      <td className="nowrap" style={{ fontWeight: 600 }}>{formatMoney(m.stopaj_amount)}</td>
                      <td className="nowrap muted">{formatMoney(m.product_stopaj)}</td>
                      <td className="nowrap muted">{formatMoney(m.service_stopaj)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4} style={{ fontWeight: 600 }}>{year} Toplamı</td>
                    <td className="nowrap" style={{ fontWeight: 700 }}>{formatMoney(data?.total_stopaj ?? 0)}</td>
                    <td colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

        {month && <MonthDetail month={month} onClose={() => setMonth(null)} />}
      </div>
    </>
  )
}

function MonthDetail({ month, onClose }: { month: string; onClose: () => void }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['stopaj-month', month],
    queryFn: () => api.get<StopajMonthDetail>(`/admin/v1/marketplace/stopaj/${month}`),
  })
  const sellers = data?.sellers ?? []

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: '1rem' }}>{monthLabel(month)} — Satıcı Bazında Döküm</h3>
        <button className="btn btn--ghost btn--sm" onClick={onClose} title="Kapat"><X size={16} /></button>
      </div>
      {isLoading ? <LoadingState label="Satıcı dökümü yükleniyor..." />
        : isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        : sellers.length === 0 ? (
          <EmptyState title="Bu ayda stopaj kesilen satıcı yok." />
        ) : (
          <div className="table-container animate-fadeIn">
            <table>
              <thead>
                <tr>
                  <th>Satıcı</th>
                  <th>Unvan</th>
                  <th>VKN / TCKN</th>
                  <th>Ödeme Sayısı</th>
                  <th>Matrah (KDV hariç)</th>
                  <th>{stopajLabel(data?.rate_bps)}</th>
                </tr>
              </thead>
              <tbody>
                {sellers.map((s) => (
                  <tr key={s.seller_id}>
                    <td style={{ fontWeight: 600 }}>{s.seller_name}</td>
                    <td>{s.legal_name || <span className="muted">Girilmemiş</span>}</td>
                    <td className="nowrap">
                      {s.tax_number ? `VKN ${s.tax_number}` : s.identity_number ? `TCKN ${s.identity_number}` : (
                        <span style={{ color: 'var(--accent-danger)' }}>Eksik</span>
                      )}
                    </td>
                    <td>{s.payout_count}</td>
                    <td className="nowrap">{formatMoney(s.base_amount)}</td>
                    <td className="nowrap" style={{ fontWeight: 600 }}>{formatMoney(s.stopaj_amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} style={{ fontWeight: 600 }}>Ay Toplamı</td>
                  <td className="nowrap" style={{ fontWeight: 700 }}>{formatMoney(data?.total_stopaj ?? 0)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
    </div>
  )
}
