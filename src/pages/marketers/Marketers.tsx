import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Megaphone, Plus, Info, Copy, Send, Link2, Unlink, Wallet } from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState, EmptyState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { formatDate, formatDateShort, formatMoney, toMinor } from '../../lib/format'
import type { StatusMeta } from '../../lib/statusLabels'
import type { Seller } from '../sellers/seller-detail-types'

// Pazarlamacılar (gobit dtm/marketers.go): pazaryerine satıcı getiren, o satıcıların siparişlerinde platform
// komisyonundan pay alan iş ortakları. Pay (rate_bps) platform komisyonunun baz puanıdır (5000 = komisyonun yarısı).
// Pay, satıcı siparişi oluşurken siparişe yazılır; sonradan değiştirmek verilmiş siparişleri etkilemez.
// Hak ediş satıcının ödemesi olgunlaşınca (eligible/paying/paid) kesinleşir; bakiye = kesinleşen − ödenen.

/** GET /admin/v1/marketplace/marketers öğesi. */
interface Marketer {
  id: string
  email: string
  name: string
  ref_code: string
  rate_bps: number
  link_months: number
  active: boolean
  has_password: boolean
  created_at: string
}

interface MarketerRow extends Marketer {
  sellers: number
  settled: number
  pending: number
  paid: number
  balance: number
}

interface LinkedSeller {
  seller_id: string
  name: string
  handle: string
  source: 'application' | 'operator'
  /** null: pazarlamacının varsayılan payı */
  rate_bps: number | null
  linked_at: string
  expires_at: string
  orders: number
  earned: number
}

interface MarketerMonth {
  month: string
  orders: number
  commission: number
  earned: number
  settled: number
}

interface MarketerPayment {
  id: string
  amount: number
  note: string
  created_at: string
}

interface MarketerOrder {
  seller_order_id: string
  display_id: number
  seller_name: string
  created_at: string
  commission: number
  returned_commission: number
  rate_bps: number
  earned: number
  fulfillment_status: string
  payout_status: string
  settled: boolean
}

/** GET /admin/v1/marketplace/marketers/{id} */
interface MarketerDetail {
  marketer: Marketer
  statement: {
    settled: number
    pending: number
    paid: number
    balance: number
    months: MarketerMonth[]
    sellers: LinkedSeller[]
    payments: MarketerPayment[]
  }
  orders: MarketerOrder[]
}

const pct = (bps: number) => '%' + (bps / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })
const pctInput = (bps: number) => String(bps / 100).replace('.', ',')
/** "50" / "12,5" → 5000 / 1250; geçersizse null. */
function toBps(raw: string): number | null {
  const n = Number(raw.trim().replace(',', '.'))
  if (raw.trim() === '' || Number.isNaN(n) || n < 0 || n > 100) return null
  return Math.round(n * 100)
}
function toMonths(raw: string): number | null {
  const n = Number(raw.trim())
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : null
}
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`
const activeBadge = (a: boolean): StatusMeta => (a ? { label: 'Etkin', variant: 'success' } : { label: 'Çıkarıldı', variant: 'neutral' })
const storefrontUrl = (import.meta.env.VITE_STOREFRONT_URL || '').replace(/\/$/, '')

export default function Marketers() {
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['marketers'],
    queryFn: () => api.get<MarketerRow[]>('/admin/v1/marketplace/marketers'),
  })
  const rows = data ?? []

  return (
    <>
      <Header
        title="Pazarlamacılar"
        subtitle="Satıcı getiren iş ortakları, satıcı bağları ve hak edişleri"
        actions={
          <button className="btn btn--primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> Pazarlamacı Ekle
          </button>
        }
      />
      <div style={{ padding: '24px' }}>
        <div
          style={{
            display: 'flex', alignItems: 'flex-start', gap: '12px', background: 'var(--bg-secondary)',
            border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '14px 16px',
            marginBottom: '20px', fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.5,
          }}
        >
          <Info size={18} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--accent-primary)' }} />
          <span>
            Pay, platformun satıcıdan aldığı komisyonun yüzdesidir (iade edilen komisyon düşülür). Başvurusunda pazarlamacının
            kodunu veren satıcı, onaylanınca varsayılan süre ve payla bağlanır; satıcıyı elle de bağlayabilirsiniz. Hak ediş,
            satıcının ödemesi olgunlaşınca kesinleşir.
          </span>
        </div>

        {isLoading ? (
          <LoadingState label="Pazarlamacılar yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={<Megaphone size={26} />} title="Henüz pazarlamacı yok" description="Satıcı getirecek ilk pazarlamacıyı ekleyin." />
        ) : (
          <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
            <table>
              <thead>
                <tr>
                  <th>Pazarlamacı</th>
                  <th>Kod</th>
                  <th style={{ textAlign: 'right' }}>Varsayılan</th>
                  <th style={{ textAlign: 'right' }}>Satıcı</th>
                  <th style={{ textAlign: 'right' }}>Bekleyen</th>
                  <th style={{ textAlign: 'right' }}>Kesinleşen</th>
                  <th style={{ textAlign: 'right' }}>Ödenen</th>
                  <th style={{ textAlign: 'right' }}>Bakiye</th>
                  <th>Durum</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => setSelected(r.id)} style={{ cursor: 'pointer' }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.name}</div>
                      <div className="muted" style={{ fontSize: '0.78rem' }}>
                        {r.email}
                        {!r.has_password && ' · şifre belirlenmedi'}
                      </div>
                    </td>
                    <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{r.ref_code}</td>
                    <td style={{ textAlign: 'right' }}>{pct(r.rate_bps)} · {r.link_months} ay</td>
                    <td style={{ textAlign: 'right' }}>{r.sellers}</td>
                    <td style={{ textAlign: 'right' }}>{formatMoney(r.pending)}</td>
                    <td style={{ textAlign: 'right' }}>{formatMoney(r.settled)}</td>
                    <td style={{ textAlign: 'right' }}>{formatMoney(r.paid)}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600, color: r.balance < 0 ? 'var(--accent-danger)' : undefined }}>
                      {formatMoney(r.balance)}
                    </td>
                    <td><Badge status={activeBadge(r.active)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {creating && <CreateModal onClose={() => setCreating(false)} />}
      {selected && <DetailModal id={selected} onClose={() => setSelected(null)} />}
    </>
  )
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [f, setF] = useState({ name: '', email: '', rate: '', months: '12' })
  const create = useMutation({
    mutationFn: (body: { name: string; email: string; rate_bps: number; link_months: number }) =>
      api.post<Marketer>('/admin/v1/marketplace/marketers', body),
    onSuccess: (m) => {
      notify(`Pazarlamacı eklendi (kod ${m.ref_code}); şifre belirleme bağlantısı ${m.email} adresine gönderildi.`)
      qc.invalidateQueries({ queryKey: ['marketers'] })
      onClose()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })
  function submit() {
    const rate = toBps(f.rate)
    const months = toMonths(f.months)
    if (!f.name.trim() || !f.email.trim()) return notify('Ad ve e-posta gerekli.', 'error')
    if (rate == null) return notify('Pay 0 ile 100 arasında olmalı.', 'error')
    if (months == null) return notify('Süre 1 ile 60 ay arasında olmalı.', 'error')
    create.mutate({ name: f.name.trim(), email: f.email.trim(), rate_bps: rate, link_months: months })
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal
      title="Pazarlamacı Ekle"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--secondary" onClick={onClose}>Vazgeç</button>
          <button className="btn btn--primary" onClick={submit} disabled={create.isPending}>Ekle</button>
        </>
      }
    >
      <div className="field"><label className="field__label">Ad soyad / unvan</label><input value={f.name} onChange={set('name')} /></div>
      <div className="field"><label className="field__label">E-posta</label><input type="email" value={f.email} onChange={set('email')} /></div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="field">
          <label className="field__label">Varsayılan pay (komisyonun %'si)</label>
          <input inputMode="decimal" value={f.rate} onChange={set('rate')} placeholder="ör. 20" />
        </div>
        <div className="field"><label className="field__label">Varsayılan süre (ay)</label><input inputMode="numeric" value={f.months} onChange={set('months')} /></div>
      </div>
      <p className="muted" style={{ fontSize: '0.8rem' }}>
        Referans kodu otomatik üretilir. Pazarlamacıya şifre belirleme bağlantısı (72 saat) e-postayla gider; vitrindeki
        pazarlamacı sayfasından girer.
      </p>
    </Modal>
  )
}

function DetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['marketers', id],
    queryFn: () => api.get<MarketerDetail>(`/admin/v1/marketplace/marketers/${id}`),
  })
  const sellersQ = useQuery({ queryKey: ['sellers'], queryFn: () => api.get<Seller[]>('/admin/v1/marketplace/sellers') })
  const [edit, setEdit] = useState<{ code: string; rate: string; months: string } | null>(null)
  const [link, setLink] = useState({ seller: '', search: '', months: '', rate: '' })
  const [pay, setPay] = useState({ amount: '', note: '' })
  const [unlinking, setUnlinking] = useState<LinkedSeller | null>(null)
  const [deactivating, setDeactivating] = useState(false)

  const refresh = () => qc.invalidateQueries({ queryKey: ['marketers'] })
  const onError = (e: Error) => notify(e.message, 'error')
  const update = useMutation({
    mutationFn: (body: { ref_code: string; rate_bps: number; link_months: number; active: boolean }) =>
      api.patch<Marketer>(`/admin/v1/marketplace/marketers/${id}`, body),
    onSuccess: () => { notify('Kaydedildi; yeni pay ve süre bundan sonraki bağlara ve siparişlere uygulanır.'); setEdit(null); setDeactivating(false); refresh() },
    onError: (e: Error) => { setDeactivating(false); onError(e) },
  })
  const invite = useMutation({
    mutationFn: () => api.post<{ email: string }>(`/admin/v1/marketplace/marketers/${id}/invite`, {}),
    onSuccess: (r) => notify(`Şifre belirleme bağlantısı ${r.email} adresine gönderildi.`),
    onError,
  })
  const linkSeller = useMutation({
    mutationFn: (body: { seller_id: string; months: number; rate_bps: number | null }) =>
      api.post(`/admin/v1/marketplace/marketers/${id}/sellers`, body),
    onSuccess: () => { notify('Satıcı bağlandı; pay bundan sonraki siparişlere uygulanır.'); setLink({ seller: '', search: '', months: '', rate: '' }); refresh() },
    onError,
  })
  const unlink = useMutation({
    mutationFn: (sellerId: string) => api.delete(`/admin/v1/marketplace/marketers/${id}/sellers/${sellerId}`),
    onSuccess: () => { notify('Bağ sonlandırıldı; verilmiş siparişler pazarlamacıda kalır.'); setUnlinking(null); refresh() },
    onError: (e: Error) => { setUnlinking(null); onError(e) },
  })
  const payment = useMutation({
    mutationFn: (body: { amount: number; note: string }) => api.post(`/admin/v1/marketplace/marketers/${id}/payments`, body),
    onSuccess: () => { notify('Ödeme kaydedildi.'); setPay({ amount: '', note: '' }); refresh() },
    onError,
  })

  const m = data?.marketer
  const st = data?.statement
  const linked = useMemo(() => new Set((st?.sellers ?? []).map((s) => s.seller_id)), [st])
  const candidates = useMemo(() => {
    const q = link.search.trim().toLocaleLowerCase('tr-TR')
    return (sellersQ.data ?? []).filter((s) => !linked.has(s.id) && (!q || s.name.toLocaleLowerCase('tr-TR').includes(q))).slice(0, 50)
  }, [sellersQ.data, linked, link.search])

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
  function submitLink() {
    if (!m || !link.seller) return notify('Bir satıcı seçin.', 'error')
    const months = link.months.trim() ? toMonths(link.months) : m.link_months
    const rate = link.rate.trim() ? toBps(link.rate) : null
    if (months == null) return notify('Süre 1 ile 60 ay arasında olmalı.', 'error')
    if (link.rate.trim() && rate == null) return notify('Pay 0 ile 100 arasında olmalı.', 'error')
    // Varsayılanla aynı pay: bağ pazarlamacının payını izler
    linkSeller.mutate({ seller_id: link.seller, months, rate_bps: rate === m.rate_bps ? null : rate })
  }
  function submitPayment() {
    const n = Number(pay.amount.replace(/\./g, '').replace(',', '.'))
    if (!(n > 0)) return notify('Tutarı girin.', 'error')
    payment.mutate({ amount: toMinor(n), note: pay.note.trim() })
  }
  async function copyLink() {
    if (!m) return
    const url = `${storefrontUrl}/tr/firma-ol?ref=${m.ref_code}`
    try { await navigator.clipboard.writeText(url); notify('Bağlantı kopyalandı.') } catch { notify(url) }
  }

  const box = { border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '14px 16px', marginBottom: 16 }
  const h3 = { fontSize: '0.9rem', fontWeight: 700, margin: '0 0 10px' } as const

  return (
    <Modal title={m ? m.name : 'Pazarlamacı'} onClose={onClose} size="lg">
      {isLoading || !m || !st ? (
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
              {m.active && <button className="btn btn--ghost btn--sm" onClick={copyLink}><Copy size={14} /> Başvuru bağlantısı</button>}
              <button className="btn btn--ghost btn--sm" onClick={() => invite.mutate()} disabled={invite.isPending}><Send size={14} /> Şifre bağlantısı</button>
              <button className="btn btn--secondary btn--sm" onClick={() => setEdit({ code: m.ref_code, rate: pctInput(m.rate_bps), months: String(m.link_months) })}>Düzenle</button>
              {m.active
                ? <button className="btn btn--danger btn--sm" onClick={() => setDeactivating(true)}>Pazarlamacılıktan çıkar</button>
                : <button className="btn btn--secondary btn--sm" onClick={() => setActive(true)} disabled={update.isPending}>Yeniden etkinleştir</button>}
            </div>
          </div>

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
                Kod değişince eski kod çalışmaz; kurulmuş bağlar sürer. Yeni pay ve süre yalnız bundan sonraki bağlara ve siparişlere uygulanır.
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
            <h3 style={h3}>Bağlı satıcılar ({st.sellers.length})</h3>
            {st.sellers.length === 0 ? <p className="muted" style={{ margin: 0 }}>Bağlı satıcı yok.</p> : (
              <div className="table-container">
                <table>
                  <thead><tr><th>Satıcı</th><th>Nasıl</th><th style={{ textAlign: 'right' }}>Pay</th><th>Bağlandı</th><th>Bitiş</th><th style={{ textAlign: 'right' }}>Sipariş</th><th style={{ textAlign: 'right' }}>Hak ediş</th><th /></tr></thead>
                  <tbody>
                    {st.sellers.map((s) => (
                      <tr key={s.seller_id}>
                        <td style={{ fontWeight: 600 }}>{s.name}</td>
                        <td>{s.source === 'application' ? 'Başvuruda kod' : 'Elle bağlandı'}</td>
                        <td style={{ textAlign: 'right' }}>{s.rate_bps != null ? pct(s.rate_bps) : <span className="muted">{pct(m.rate_bps)} (varsayılan)</span>}</td>
                        <td>{formatDateShort(s.linked_at)}</td>
                        <td>{formatDateShort(s.expires_at)}</td>
                        <td style={{ textAlign: 'right' }}>{s.orders}</td>
                        <td style={{ textAlign: 'right' }}>{formatMoney(s.earned)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="btn btn--ghost btn--sm" onClick={() => setUnlinking(s)}><Unlink size={14} /> Sonlandır</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div style={box}>
            <h3 style={h3}>Aylık hak ediş</h3>
            {st.months.length === 0 ? <p className="muted" style={{ margin: 0 }}>Henüz sipariş yok.</p> : (
              <div className="table-container">
                <table>
                  <thead><tr><th>Ay</th><th style={{ textAlign: 'right' }}>Sipariş</th><th style={{ textAlign: 'right' }}>Platform komisyonu</th><th style={{ textAlign: 'right' }}>Hak ediş</th><th style={{ textAlign: 'right' }}>Kesinleşen</th></tr></thead>
                  <tbody>
                    {st.months.map((mo) => (
                      <tr key={mo.month}>
                        <td>{monthLabel(mo.month)}</td>
                        <td style={{ textAlign: 'right' }}>{mo.orders}</td>
                        <td style={{ textAlign: 'right' }}>{formatMoney(mo.commission)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(mo.earned)}</td>
                        <td style={{ textAlign: 'right' }}>{formatMoney(mo.settled)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div style={box}>
            <h3 style={h3}>Siparişler</h3>
            {data.orders.length === 0 ? <p className="muted" style={{ margin: 0 }}>Pazarlamacıya yazılan sipariş yok.</p> : (
              <div className="table-container" style={{ maxHeight: 320, overflow: 'auto' }}>
                <table>
                  <thead><tr><th>Sipariş</th><th>Satıcı</th><th style={{ textAlign: 'right' }}>Komisyon</th><th style={{ textAlign: 'right' }}>İade</th><th style={{ textAlign: 'right' }}>Pay</th><th style={{ textAlign: 'right' }}>Hak ediş</th><th>Durum</th></tr></thead>
                  <tbody>
                    {data.orders.map((o) => (
                      <tr key={o.seller_order_id} style={o.fulfillment_status === 'canceled' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>
                        <td>#{o.display_id}<div className="muted" style={{ fontSize: '0.75rem' }}>{formatDate(o.created_at)}</div></td>
                        <td>{o.seller_name}</td>
                        <td style={{ textAlign: 'right' }}>{formatMoney(o.commission)}</td>
                        <td style={{ textAlign: 'right' }}>{o.returned_commission ? formatMoney(o.returned_commission) : '—'}</td>
                        <td style={{ textAlign: 'right' }}>{pct(o.rate_bps)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(o.earned)}</td>
                        <td>
                          <Badge status={o.fulfillment_status === 'canceled' ? { label: 'İptal', variant: 'neutral' } : o.settled ? { label: 'Kesinleşti', variant: 'success' } : { label: 'Bekliyor', variant: 'warning' }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div style={box}>
            <h3 style={h3}><Wallet size={15} style={{ verticalAlign: '-2px' }} /> Ödemeler</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr auto', gap: 12, alignItems: 'end', marginBottom: 10 }}>
              <div><label className="field__label">Tutar (₺)</label><input inputMode="decimal" value={pay.amount} placeholder={st.balance > 0 ? String(st.balance / 100).replace('.', ',') : ''} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
              <div><label className="field__label">Not</label><input maxLength={300} value={pay.note} placeholder="ör. Ekim hak edişi, dekont no" onChange={(e) => setPay({ ...pay, note: e.target.value })} /></div>
              <button className="btn btn--primary" onClick={submitPayment} disabled={payment.isPending}>Ödemeyi kaydet</button>
            </div>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: '0.78rem' }}>Ödemeyi havale/EFT ile yaptıktan sonra kaydedin; pazarlamacı panelinde görür.</p>
            {st.payments.map((p) => (
              <div key={p.id} style={{ fontSize: '0.85rem', padding: '4px 0' }}>
                {formatDateShort(p.created_at)} · <b>{formatMoney(p.amount)}</b>{p.note && <span className="muted"> · {p.note}</span>}
              </div>
            ))}
          </div>
        </>
      )}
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
      {deactivating && m && (
        <ConfirmDialog
          title="Pazarlamacılıktan çıkar"
          message={`${m.name} pazarlamacılıktan çıkarılsın mı? Kodu geçersiz olur, bağlı satıcılarının yeni siparişleri ona yazılmaz. Bakiyesi görünmeye devam eder.`}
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
