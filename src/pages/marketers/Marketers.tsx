import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Megaphone, Plus, Info, SlidersHorizontal } from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState, EmptyState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { formatMoney } from '../../lib/format'
import DetailModal from './MarketerDetail'
import ProgramModal from './ProgramModal'
import { activeBadge, marketerKeys, pct, toBps, toMonths, type Marketer, type MarketerRow } from './marketer-types'

// Pazarlamacılar (gobit dtm/marketers.go): pazaryerine satıcı getiren, o satıcıların siparişlerinde platform
// komisyonundan pay alan iş ortakları. Pay (rate_bps) platform komisyonunun baz puanıdır (5000 = komisyonun yarısı).
// Pay, satıcı siparişi oluşurken siparişe yazılır; sonradan değiştirmek verilmiş siparişleri etkilemez.
// Hak ediş satıcının ödemesi olgunlaşınca (eligible/paying/paid) kesinleşir; bakiye = kesinleşen − ödenen.
// Program (dtm/pazarlamaci.go): aylık satış kademeleri, aktivasyon primi ve kurumsal alıcı payı (ProgramModal);
// ayrıntı, sekmeler ve aylık CSV ekstre MarketerDetail.tsx'te. Tipler marketer-types.ts'te.

export default function Marketers() {
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [program, setProgram] = useState(false)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: marketerKeys.all,
    queryFn: () => api.get<MarketerRow[]>('/admin/v1/marketplace/marketers'),
  })
  const rows = data ?? []

  return (
    <>
      <Header
        title="Pazarlamacılar"
        subtitle="Satıcı getiren iş ortakları, satıcı bağları ve hak edişleri"
        actions={
          <>
            <button className="btn btn--secondary" onClick={() => setProgram(true)}>
              <SlidersHorizontal size={15} /> Pazarlamacı programı
            </button>
            <button className="btn btn--primary" onClick={() => setCreating(true)}>
              <Plus size={15} /> Pazarlamacı Ekle
            </button>
          </>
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
            satıcının ödemesi olgunlaşınca kesinleşir. Aylık satış kademeleri, aktivasyon primi ve kurumsal alıcı payı
            “Pazarlamacı programı”ndan yönetilir.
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
      {program && <ProgramModal onClose={() => setProgram(false)} />}
    </>
  )
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [f, setF] = useState({ name: '', email: '', rate: '30', months: '12' }) // onaylanan varsayılan pay: komisyonun %30'u
  const create = useMutation({
    mutationFn: (body: { name: string; email: string; rate_bps: number; link_months: number }) =>
      api.post<Marketer>('/admin/v1/marketplace/marketers', body),
    onSuccess: (m) => {
      notify(`Pazarlamacı eklendi (kod ${m.ref_code}); şifre belirleme bağlantısı ${m.email} adresine gönderildi.`)
      qc.invalidateQueries({ queryKey: marketerKeys.all })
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
