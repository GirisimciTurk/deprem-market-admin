import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, Send, Link2, Unlink, Wallet } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { formatDate, formatDateShort, formatMoney, toMinor } from '../../lib/format'
import { marketerEarningKind } from '../../lib/statusLabels'
import type { Seller } from '../sellers/seller-detail-types'
import { EarningsTab } from './marketer-earnings'
import { FunnelTab } from './marketer-funnel'
import { BuyersTab } from './marketer-buyers'
import {
  activeBadge,
  marketerKeys,
  pct,
  pctInput,
  toBps,
  toMonths,
  type LinkedSeller,
  type Marketer,
  type MarketerDetail,
  type MarketerOrder,
} from './marketer-types'

// Pazarlamacının ayrıntısı (GET /admin/v1/marketplace/marketers/{id}): davet bağlantıları, düzenleme,
// özet ve sekmeler — satıcılar, hak ediş (aylık CSV ekstre), siparişler, mağaza hunisi, kurumsal
// alıcılar, ödemeler.

type Tab = 'sellers' | 'earnings' | 'orders' | 'funnel' | 'buyers' | 'payments'
const TABS: { id: Tab; label: string }[] = [
  { id: 'sellers', label: 'Satıcılar' },
  { id: 'earnings', label: 'Hak ediş' },
  { id: 'orders', label: 'Siparişler' },
  { id: 'funnel', label: 'Mağaza hunisi' },
  { id: 'buyers', label: 'Kurumsal alıcılar' },
  { id: 'payments', label: 'Ödemeler' },
]

const box = { border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '14px 16px', marginBottom: 16 }
const h3 = { fontSize: '0.9rem', fontWeight: 700, margin: '0 0 10px' } as const
const right = { textAlign: 'right' } as const

export default function DetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: marketerKeys.detail(id),
    queryFn: () => api.get<MarketerDetail>(`/admin/v1/marketplace/marketers/${id}`),
  })
  const [tab, setTab] = useState<Tab>('sellers')
  const [edit, setEdit] = useState<{ code: string; rate: string; months: string } | null>(null)
  const [deactivating, setDeactivating] = useState(false)

  const refresh = () => qc.invalidateQueries({ queryKey: marketerKeys.all })
  const update = useMutation({
    mutationFn: (body: { ref_code: string; rate_bps: number; link_months: number; active: boolean }) =>
      api.patch<Marketer>(`/admin/v1/marketplace/marketers/${id}`, body),
    onSuccess: () => { notify('Kaydedildi; yeni pay ve süre bundan sonraki bağlara ve siparişlere uygulanır.'); setEdit(null); setDeactivating(false); refresh() },
    onError: (e: Error) => { setDeactivating(false); notify(e.message, 'error') },
  })
  const invite = useMutation({
    mutationFn: () => api.post<{ email: string }>(`/admin/v1/marketplace/marketers/${id}/invite`, {}),
    onSuccess: (r) => notify(`Şifre belirleme bağlantısı ${r.email} adresine gönderildi.`),
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const m = data?.marketer
  const st = data?.statement

  function save() {
    if (!m || !edit) return
    const rate = toBps(edit.rate)
    const months = toMonths(edit.months)
    if (rate == null) return notify('Pay 0 ile 100 arasında olmalı.', 'error')
    if (months == null) return notify('Süre 1 ile 60 ay arasında olmalı.', 'error')
    update.mutate({ ref_code: edit.code, rate_bps: rate, link_months: months, active: m.active })
  }
  function setActive(active: boolean) {
    if (!m) return
    update.mutate({ ref_code: m.ref_code, rate_bps: m.rate_bps, link_months: m.link_months, active })
  }
  async function copy(url: string, what: string) {
    try { await navigator.clipboard.writeText(url); notify(`${what} kopyalandı.`) } catch { notify(url) }
  }

  return (
    <Modal title={m ? m.name : 'Pazarlamacı'} onClose={onClose} size="lg">
      {isLoading || !m || !st || !data ? (
        isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} /> : <LoadingState label="Yükleniyor..." />
      ) : (
        <>
          <div style={{ ...box, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div className="muted" style={{ fontSize: '0.78rem' }}>{m.email} · {formatDateShort(m.created_at)} tarihinde eklendi</div>
              <div style={{ marginTop: 4 }}>
                Kod <b style={{ fontFamily: 'monospace' }}>{m.ref_code}</b> · varsayılan {pct(m.rate_bps)} · {m.link_months} ay{' '}
                <Badge status={activeBadge(m.active)} />
              </div>
            </div>
            <div className="row-actions">
              <button className="btn btn--ghost btn--sm" onClick={() => invite.mutate()} disabled={invite.isPending}><Send size={14} /> Şifre bağlantısı</button>
              <button className="btn btn--secondary btn--sm" onClick={() => setEdit({ code: m.ref_code, rate: pctInput(m.rate_bps), months: String(m.link_months) })}>Düzenle</button>
              {m.active
                ? <button className="btn btn--danger btn--sm" onClick={() => setDeactivating(true)}>Pazarlamacılıktan çıkar</button>
                : <button className="btn btn--secondary btn--sm" onClick={() => setActive(true)} disabled={update.isPending}>Yeniden etkinleştir</button>}
            </div>
          </div>

          {m.active && (
            <div style={{ ...box, display: 'grid', gap: 8 }}>
              {([
                ['Mağaza davet bağlantısı', m.invite_url, 'Satıcı başvurusu; kodla başvuran mağaza onaylanınca bağlanır.'],
                ['Alıcı davet bağlantısı', m.buyer_invite_url, 'Müşteri hesabından kod girer; bağ programın alıcı süresi kadar sürer.'],
              ] as const).map(([label, url, hint]) => (
                <div key={label} style={{ display: 'grid', gridTemplateColumns: '180px 1fr auto', gap: 10, alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{label}</div>
                    <div className="muted" style={{ fontSize: '0.72rem' }}>{hint}</div>
                  </div>
                  <input readOnly value={url} onFocus={(e) => e.target.select()} style={{ fontFamily: 'monospace', fontSize: '0.8rem' }} aria-label={label} />
                  <button className="btn btn--ghost btn--sm" onClick={() => copy(url, label)} disabled={!url}><Copy size={14} /> Kopyala</button>
                </div>
              ))}
            </div>
          )}

          {edit && (
            <div style={{ ...box, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 12, alignItems: 'end' }}>
              <div><label className="field__label">Referans kodu</label><input value={edit.code} maxLength={20} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} style={{ fontFamily: 'monospace' }} /></div>
              <div><label className="field__label">Varsayılan pay (%)</label><input inputMode="decimal" value={edit.rate} onChange={(e) => setEdit({ ...edit, rate: e.target.value })} /></div>
              <div><label className="field__label">Varsayılan süre (ay)</label><input inputMode="numeric" value={edit.months} onChange={(e) => setEdit({ ...edit, months: e.target.value })} /></div>
              <div className="row-actions">
                <button className="btn btn--secondary btn--sm" onClick={() => setEdit(null)}>Vazgeç</button>
                <button className="btn btn--primary btn--sm" onClick={save} disabled={update.isPending}>Kaydet</button>
              </div>
              <p className="muted" style={{ gridColumn: '1 / -1', margin: 0, fontSize: '0.78rem' }}>
                Kod değişince eski kod ve eski davet bağlantıları çalışmaz; kurulmuş bağlar sürer. Yeni pay ve süre yalnız bundan sonraki bağlara ve siparişlere uygulanır.
              </p>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}>
            {([['Bekleyen', st.pending], ['Kesinleşen', st.settled], ['Ödenen', st.paid], ['Bakiye', st.balance]] as const).map(([label, v]) => (
              <div key={label} className="card" style={{ padding: '12px 14px' }}>
                <div className="muted" style={{ fontSize: '0.75rem' }}>{label}</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700, color: label === 'Bakiye' && v < 0 ? 'var(--accent-danger)' : undefined }}>{formatMoney(v)}</div>
              </div>
            ))}
          </div>

          <div className="tabs-navigation" style={{ marginBottom: 16, overflowX: 'auto', whiteSpace: 'nowrap' }} role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={`tabs-navigation__btn ${tab === t.id ? 'active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'sellers' && <SellersTab id={id} marketer={m} sellers={st.sellers} />}
          {tab === 'earnings' && <EarningsTab marketer={m} statement={st} />}
          {tab === 'orders' && <OrdersTable orders={data.orders} />}
          {tab === 'funnel' && <FunnelTab id={id} />}
          {tab === 'buyers' && <BuyersTab id={id} active={m.active} defaultMonths={st.program.buyer_link_months} />}
          {tab === 'payments' && <PaymentsTab id={id} balance={st.balance} payments={st.payments} />}
        </>
      )}
      {deactivating && m && (
        <ConfirmDialog
          title="Pazarlamacılıktan çıkar"
          message={`${m.name} pazarlamacılıktan çıkarılsın mı? Kodu geçersiz olur, bağlı satıcılarının ve alıcılarının yeni siparişleri ona yazılmaz. Bakiyesi görünmeye devam eder.`}
          confirmLabel="Çıkar"
          danger
          loading={update.isPending}
          onConfirm={() => setActive(false)}
          onCancel={() => setDeactivating(false)}
        />
      )}
    </Modal>
  )
}

function SellersTab({ id, marketer: m, sellers }: { id: string; marketer: Marketer; sellers: LinkedSeller[] }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const sellersQ = useQuery({ queryKey: ['sellers'], queryFn: () => api.get<Seller[]>('/admin/v1/marketplace/sellers') })
  const [link, setLink] = useState({ seller: '', search: '', months: '', rate: '' })
  const [unlinking, setUnlinking] = useState<LinkedSeller | null>(null)

  const refresh = () => qc.invalidateQueries({ queryKey: marketerKeys.all })
  const linkSeller = useMutation({
    mutationFn: (body: { seller_id: string; months: number; rate_bps: number | null }) =>
      api.post(`/admin/v1/marketplace/marketers/${id}/sellers`, body),
    onSuccess: () => { notify('Satıcı bağlandı; pay bundan sonraki siparişlere uygulanır.'); setLink({ seller: '', search: '', months: '', rate: '' }); refresh() },
    onError: (e: Error) => notify(e.message, 'error'),
  })
  const unlink = useMutation({
    mutationFn: (sellerId: string) => api.delete(`/admin/v1/marketplace/marketers/${id}/sellers/${sellerId}`),
    onSuccess: () => { notify('Bağ sonlandırıldı; verilmiş siparişler pazarlamacıda kalır.'); setUnlinking(null); refresh() },
    onError: (e: Error) => { setUnlinking(null); notify(e.message, 'error') },
  })

  const linked = useMemo(() => new Set(sellers.map((s) => s.seller_id)), [sellers])
  const candidates = useMemo(() => {
    const q = link.search.trim().toLocaleLowerCase('tr-TR')
    return (sellersQ.data ?? []).filter((s) => !linked.has(s.id) && (!q || s.name.toLocaleLowerCase('tr-TR').includes(q))).slice(0, 50)
  }, [sellersQ.data, linked, link.search])

  function submitLink() {
    if (!link.seller) return notify('Bir satıcı seçin.', 'error')
    const months = link.months.trim() ? toMonths(link.months) : m.link_months
    const rate = link.rate.trim() ? toBps(link.rate) : null
    if (months == null) return notify('Süre 1 ile 60 ay arasında olmalı.', 'error')
    if (link.rate.trim() && rate == null) return notify('Pay 0 ile 100 arasında olmalı.', 'error')
    // Varsayılanla aynı pay: bağ pazarlamacının payını izler
    linkSeller.mutate({ seller_id: link.seller, months, rate_bps: rate === m.rate_bps ? null : rate })
  }

  return (
    <>
      {m.active && (
        <div style={box}>
          <h3 style={h3}><Link2 size={15} style={{ verticalAlign: '-2px' }} /> Satıcı bağla</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: 12, alignItems: 'end' }}>
            <div>
              <label className="field__label">Satıcı</label>
              <input placeholder="Satıcı ara…" value={link.search} onChange={(e) => setLink({ ...link, search: e.target.value })} style={{ marginBottom: 6 }} />
              <select value={link.seller} onChange={(e) => setLink({ ...link, seller: e.target.value })}>
                <option value="">Seçin ({candidates.length})</option>
                {candidates.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div><label className="field__label">Süre (ay)</label><input inputMode="numeric" value={link.months} placeholder={String(m.link_months)} onChange={(e) => setLink({ ...link, months: e.target.value })} /></div>
            <div><label className="field__label">Pay (%)</label><input inputMode="decimal" value={link.rate} placeholder={pctInput(m.rate_bps)} onChange={(e) => setLink({ ...link, rate: e.target.value })} /></div>
            <button className="btn btn--primary" onClick={submitLink} disabled={linkSeller.isPending}>Bağla</button>
          </div>
          <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.78rem' }}>
            Bağ bugünden başlar; boş bırakılan süre ve pay pazarlamacının varsayılanını alır. Başka bir pazarlamacıya bağlı satıcı için önce o bağı sonlandırın.
          </p>
        </div>
      )}

      <div style={box}>
        <h3 style={h3}>Bağlı satıcılar ({sellers.length})</h3>
        {sellers.length === 0 ? <p className="muted" style={{ margin: 0 }}>Bağlı satıcı yok.</p> : (
          <div className="table-container">
            <table>
              <thead><tr><th>Satıcı</th><th>Nasıl</th><th style={right}>Pay</th><th>Bağlandı</th><th>Bitiş</th><th style={right}>Sipariş</th><th style={right}>Hak ediş</th><th /></tr></thead>
              <tbody>
                {sellers.map((s) => (
                  <tr key={s.seller_id}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td>{s.source === 'application' ? 'Başvuruda kod' : 'Elle bağlandı'}</td>
                    <td style={right}>{s.rate_bps != null ? pct(s.rate_bps) : <span className="muted">{pct(m.rate_bps)} (varsayılan)</span>}</td>
                    <td>{formatDateShort(s.linked_at)}</td>
                    <td>{formatDateShort(s.expires_at)}</td>
                    <td style={right}>{s.orders}</td>
                    <td style={right}>{formatMoney(s.earned)}</td>
                    <td style={right}>
                      <button className="btn btn--ghost btn--sm" onClick={() => setUnlinking(s)}><Unlink size={14} /> Sonlandır</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {unlinking && (
        <ConfirmDialog
          title="Bağı sonlandır"
          message={`${unlinking.name} ile bağ sonlandırılsın mı? Verilmiş siparişler pazarlamacıda kalır; bundan sonraki siparişler yazılmaz.`}
          confirmLabel="Sonlandır"
          danger
          loading={unlink.isPending}
          onConfirm={() => unlink.mutate(unlinking.seller_id)}
          onCancel={() => setUnlinking(null)}
        />
      )}
    </>
  )
}

function OrdersTable({ orders }: { orders: MarketerOrder[] }) {
  return (
    <div style={box}>
      <h3 style={h3}>Siparişler ({orders.length})</h3>
      {orders.length === 0 ? <p className="muted" style={{ margin: 0 }}>Pazarlamacıya yazılan sipariş yok.</p> : (
        <div className="table-container" style={{ maxHeight: 420, overflow: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Sipariş</th><th>Satıcı</th><th>Tür</th>
                <th style={right}>Komisyon</th><th style={right}>İade</th><th style={right}>Pay</th>
                <th style={right}>Hak ediş</th><th style={right}>Kademe farkı</th><th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={`${o.seller_order_id}-${o.kind}`} style={o.fulfillment_status === 'canceled' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>
                  <td>#{o.display_id}<div className="muted" style={{ fontSize: '0.75rem' }}>{formatDate(o.created_at)}</div></td>
                  <td>{o.seller_name}</td>
                  <td><Badge status={marketerEarningKind(o.kind)} /></td>
                  <td style={right}>{formatMoney(o.commission)}</td>
                  <td style={right}>{o.returned_commission ? formatMoney(o.returned_commission) : '—'}</td>
                  <td style={right}>{pct(o.rate_bps)}</td>
                  <td style={{ ...right, fontWeight: 600 }}>{formatMoney(o.earned)}</td>
                  <td style={right}>{o.tier_top_up ? formatMoney(o.tier_top_up) : '—'}</td>
                  <td>
                    <Badge status={o.fulfillment_status === 'canceled' ? { label: 'İptal', variant: 'neutral' } : o.settled ? { label: 'Kesinleşti', variant: 'success' } : { label: 'Bekliyor', variant: 'warning' }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.75rem' }}>
        Bir sipariş hem mağaza hem alıcı referansıyla yazıldıysa iki satır görünür. Kademe farkı yalnız mağaza referansı siparişlerindedir.
      </p>
    </div>
  )
}

function PaymentsTab({ id, balance, payments }: { id: string; balance: number; payments: MarketerDetail['statement']['payments'] }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [pay, setPay] = useState({ amount: '', note: '' })
  const payment = useMutation({
    mutationFn: (body: { amount: number; note: string }) => api.post(`/admin/v1/marketplace/marketers/${id}/payments`, body),
    onSuccess: () => { notify('Ödeme kaydedildi.'); setPay({ amount: '', note: '' }); qc.invalidateQueries({ queryKey: marketerKeys.all }) },
    onError: (e: Error) => notify(e.message, 'error'),
  })
  function submitPayment() {
    const n = Number(pay.amount.replace(/\./g, '').replace(',', '.'))
    if (!(n > 0)) return notify('Tutarı girin.', 'error')
    payment.mutate({ amount: toMinor(n), note: pay.note.trim() })
  }
  return (
    <div style={box}>
      <h3 style={h3}><Wallet size={15} style={{ verticalAlign: '-2px' }} /> Ödemeler</h3>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr auto', gap: 12, alignItems: 'end', marginBottom: 10 }}>
        <div><label className="field__label">Tutar (₺)</label><input inputMode="decimal" value={pay.amount} placeholder={balance > 0 ? String(balance / 100).replace('.', ',') : ''} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
        <div><label className="field__label">Not</label><input maxLength={300} value={pay.note} placeholder="ör. Ekim hak edişi, dekont no" onChange={(e) => setPay({ ...pay, note: e.target.value })} /></div>
        <button className="btn btn--primary" onClick={submitPayment} disabled={payment.isPending}>Ödemeyi kaydet</button>
      </div>
      <p className="muted" style={{ margin: '0 0 10px', fontSize: '0.78rem' }}>Ödemeyi havale/EFT ile yaptıktan sonra kaydedin; pazarlamacı panelinde görür.</p>
      {payments.length === 0 && <p className="muted" style={{ margin: 0 }}>Kayıtlı ödeme yok.</p>}
      {payments.map((p) => (
        <div key={p.id} style={{ fontSize: '0.85rem', padding: '4px 0' }}>
          {formatDateShort(p.created_at)} · <b>{formatMoney(p.amount)}</b>{p.note && <span className="muted"> · {p.note}</span>}
        </div>
      ))}
    </div>
  )
}
