import { useState } from 'react'
import { Download } from 'lucide-react'
import Badge from '../../components/ui/Badge'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { formatDate, formatDateShort, formatMoney } from '../../lib/format'
import { marketerEarningKind, marketerPendingStage } from '../../lib/statusLabels'
import { monthLabel, pct, type Marketer, type MarketerStatement } from './marketer-types'

// Hak ediş sekmesi: türe göre toplamlar, programda bu ayın durumu, aylık tablo (aylık CSV ekstre),
// primler ve kesinleşmeyi bekleyen satırlar.

const box = { border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '14px 16px', marginBottom: 16 }
const h3 = { fontSize: '0.9rem', fontWeight: 700, margin: '0 0 10px' } as const
const right = { textAlign: 'right' } as const

export function EarningsTab({ marketer, statement: st }: { marketer: Marketer; statement: MarketerStatement }) {
  const { notify } = useToast()
  const [downloading, setDownloading] = useState<string | null>(null)
  const [month, setMonth] = useState(st.program.current_month)
  const prog = st.program

  async function downloadCsv(m: string) {
    if (!/^\d{4}-\d{2}$/.test(m)) return notify('Dönem seçin (YYYY-AA).', 'error')
    setDownloading(m)
    try {
      await api.download(
        `/admin/v1/marketplace/marketers/${marketer.id}/statement.csv`,
        { month: m },
        `pazarlamaci-ekstre-${marketer.ref_code}-${m}.csv`
      )
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setDownloading(null)
    }
  }

  const kinds = [
    ['Mağaza referansı', st.seller_earned],
    ['Alıcı referansı', st.buyer_earned],
    ['Kademe farkı', st.tier_top_up],
    ['Prim', st.bonus],
  ] as const

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}>
        {kinds.map(([label, v]) => (
          <div key={label} className="card" style={{ padding: '12px 14px' }}>
            <div className="muted" style={{ fontSize: '0.75rem' }}>{label}</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 700 }}>{formatMoney(v)}</div>
          </div>
        ))}
      </div>
      <p className="muted" style={{ margin: '-8px 0 16px', fontSize: '0.75rem' }}>
        Tüm zamanlar, iptaller hariç; kesinleşen ve bekleyen birlikte.
      </p>

      <div style={box}>
        <h3 style={h3}>{monthLabel(prog.current_month)} kademesi</h3>
        <div style={{ fontSize: '0.88rem', lineHeight: 1.6 }}>
          Mağaza referansı satışı <b>{formatMoney(prog.current_month_gmv)}</b> ·{' '}
          {prog.current_tier_rate_bps > 0 ? <>kademe payı <b>{pct(prog.current_tier_rate_bps)}</b></> : 'kademeye ulaşmadı'}
          {prog.next_tier && (
            <span className="muted">
              {' '}· sonraki kademe {formatMoney(prog.next_tier.min_gmv)} satışta {pct(prog.next_tier.rate_bps)}
              {' '}(kalan {formatMoney(Math.max(prog.next_tier.min_gmv - prog.current_month_gmv, 0))})
            </span>
          )}
        </div>
        <div className="muted" style={{ fontSize: '0.78rem', marginTop: 4 }}>
          Taban pay {pct(marketer.rate_bps)} · alıcı payı {pct(prog.buyer_rate_bps)} · alıcı bağı {prog.buyer_link_months} ay
          {prog.activation_bonus > 0 && <> · aktivasyon primi {formatMoney(prog.activation_bonus)} ({formatMoney(prog.activation_threshold)} satışta)</>}
        </div>
      </div>

      <div style={box}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
          <h3 style={{ ...h3, margin: 0 }}>Aylık hak ediş</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Ekstre dönemi" style={{ width: 160 }} />
            <button className="btn btn--secondary btn--sm" onClick={() => downloadCsv(month)} disabled={downloading !== null}>
              <Download size={14} /> Ekstre indir (CSV)
            </button>
          </div>
        </div>
        {st.months.length === 0 ? <p className="muted" style={{ margin: 0 }}>Henüz hak ediş yok.</p> : (
          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Ay</th>
                  <th style={right}>Mağaza satışı</th>
                  <th style={right}>Kademe</th>
                  <th style={right}>Mağaza ref.</th>
                  <th style={right}>Alıcı ref.</th>
                  <th style={right}>Kademe farkı</th>
                  <th style={right}>Prim</th>
                  <th style={right}>Hak ediş</th>
                  <th style={right}>Kesinleşen</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {st.months.map((mo) => (
                  <tr key={mo.month}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {monthLabel(mo.month)}
                      <div className="muted" style={{ fontSize: '0.72rem' }}>{mo.orders} sipariş · komisyon {formatMoney(mo.commission)}</div>
                    </td>
                    <td style={right}>{formatMoney(mo.gmv)}</td>
                    <td style={right}>{mo.tier_rate_bps > 0 ? pct(mo.tier_rate_bps) : '—'}</td>
                    <td style={right}>{formatMoney(mo.seller_earned)}</td>
                    <td style={right}>{formatMoney(mo.buyer_earned)}</td>
                    <td style={right}>{mo.tier_top_up ? formatMoney(mo.tier_top_up) : '—'}</td>
                    <td style={right}>{mo.bonus ? formatMoney(mo.bonus) : '—'}</td>
                    <td style={{ ...right, fontWeight: 600 }}>{formatMoney(mo.earned)}</td>
                    <td style={right}>{formatMoney(mo.settled)}</td>
                    <td style={right}>
                      <button
                        className="btn btn--ghost btn--sm"
                        onClick={() => downloadCsv(mo.month)}
                        disabled={downloading !== null}
                        title={`${monthLabel(mo.month)} ekstresini indir`}
                        style={{ whiteSpace: 'nowrap' }}
                      >
                        <Download size={14} /> Ekstre indir (CSV)
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.75rem' }}>
          Sipariş sayısı, komisyon ve mağaza satışı yalnız mağaza referansı siparişlerinindir; hak ediş ve kesinleşen tüm türleri kapsar.
        </p>
      </div>

      <div style={box}>
        <h3 style={h3}>Primler ({st.bonuses.length})</h3>
        {st.bonuses.length === 0 ? <p className="muted" style={{ margin: 0 }}>Prim yok.</p> : (
          <div className="table-container">
            <table>
              <thead><tr><th>Mağaza</th><th>Tür</th><th>Kazanıldı</th><th style={right}>Tutar</th></tr></thead>
              <tbody>
                {st.bonuses.map((b) => (
                  <tr key={`${b.seller_id}-${b.kind}`}>
                    <td style={{ fontWeight: 600 }}>{b.seller_name}</td>
                    <td><Badge status={marketerEarningKind(b.kind)} /></td>
                    <td>{formatDateShort(b.earned_at)}</td>
                    <td style={{ ...right, fontWeight: 600 }}>{formatMoney(b.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={box}>
        <h3 style={h3}>Kesinleşmeyi bekleyenler ({st.pending_items.length})</h3>
        {st.pending_items.length === 0 ? <p className="muted" style={{ margin: 0 }}>Bekleyen satır yok.</p> : (
          <div className="table-container" style={{ maxHeight: 320, overflow: 'auto' }}>
            <table>
              <thead><tr><th>Sipariş</th><th>Mağaza</th><th>Tür</th><th>Aşama</th><th>Kesinleşme</th><th style={right}>Tutar</th></tr></thead>
              <tbody>
                {st.pending_items.map((p, i) => (
                  <tr key={`${p.display_id}-${p.kind}-${i}`}>
                    <td>#{p.display_id}<div className="muted" style={{ fontSize: '0.72rem' }}>{formatDate(p.created_at)}</div></td>
                    <td>{p.seller_name}</td>
                    <td><Badge status={marketerEarningKind(p.kind)} /></td>
                    <td><Badge status={marketerPendingStage(p.stage)} /></td>
                    <td>{p.eligible_at ? formatDateShort(p.eligible_at) : <span className="muted">Teslimattan sonra</span>}</td>
                    <td style={{ ...right, fontWeight: 600 }}>{formatMoney(p.earned)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.75rem' }}>En yeni 100 satır gösterilir.</p>
      </div>
    </>
  )
}
