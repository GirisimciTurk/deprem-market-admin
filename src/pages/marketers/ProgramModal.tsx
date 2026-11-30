import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, Plus, Trash2 } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { formatDate } from '../../lib/format'
import {
  liraInput,
  liraToKurus,
  marketerKeys,
  pctInput,
  toBps,
  toMonths,
  type MarketerProgram,
  type MarketerProgramInput,
  type MarketerTier,
} from './marketer-types'

// Pazarlamacı programı (gobit dtm/pazarlamaci.go, GET/PUT /admin/v1/marketplace/marketer-program):
// aktivasyon eşiği ve primi, aylık satışa göre pay kademeleri, alıcı referansı payı ve süresi.
// Kademe değişikliği yalnız içinde bulunulan ayı (İstanbul) yeniden fiyatlar; kapanmış aylar
// kendi kademeleriyle kalır.

const PROGRAM_PATH = '/admin/v1/marketplace/marketer-program'
/** Sunucunun sınırı (marketerTiersMax). */
const TIERS_MAX = 20

interface TierRow {
  min: string
  rate: string
}

interface ProgramForm {
  threshold: string
  bonus: string
  buyerRate: string
  buyerMonths: string
  tiers: TierRow[]
}

function toForm(p: MarketerProgram): ProgramForm {
  return {
    threshold: liraInput(p.activation_threshold),
    bonus: liraInput(p.activation_bonus),
    buyerRate: pctInput(p.buyer_rate_bps),
    buyerMonths: String(p.buyer_link_months),
    tiers: p.tiers.map((t) => ({ min: liraInput(t.min_gmv), rate: pctInput(t.rate_bps) })),
  }
}

/** Formu PUT gövdesine çevirir; ilk hatada Türkçe mesaj döner. */
function fromForm(f: ProgramForm): MarketerProgramInput | string {
  const threshold = liraToKurus(f.threshold)
  if (threshold == null || threshold <= 0) return 'Aktivasyon eşiği sıfırdan büyük bir tutar olmalı.'
  const bonus = f.bonus.trim() === '' ? 0 : liraToKurus(f.bonus)
  if (bonus == null) return 'Aktivasyon primi geçerli bir tutar olmalı (0: prim yok).'
  const buyerRate = toBps(f.buyerRate)
  if (buyerRate == null) return 'Alıcı payı %0 ile %100 arasında olmalı.'
  const buyerMonths = toMonths(f.buyerMonths)
  if (buyerMonths == null) return 'Alıcı bağı süresi 1 ile 60 ay arasında olmalı.'
  const tiers: MarketerTier[] = []
  for (const [i, t] of f.tiers.entries()) {
    const min = liraToKurus(t.min)
    if (min == null) return `${i + 1}. kademenin aylık satış alt sınırı geçerli bir tutar olmalı.`
    const rate = toBps(t.rate)
    if (rate == null) return `${i + 1}. kademenin payı %0 ile %100 arasında olmalı.`
    tiers.push({ min_gmv: min, rate_bps: rate })
  }
  // Sunucu artan sıra ister; sırayı biz koruruz, tekrarı sunucu reddeder (422).
  tiers.sort((a, b) => a.min_gmv - b.min_gmv)
  return {
    activation_threshold: threshold,
    activation_bonus: bonus,
    tiers,
    buyer_rate_bps: buyerRate,
    buyer_link_months: buyerMonths,
  }
}

export default function ProgramModal({ onClose }: { onClose: () => void }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: marketerKeys.program,
    queryFn: () => api.get<MarketerProgram>(PROGRAM_PATH),
  })

  if (isLoading || !data) {
    return (
      <Modal title="Pazarlamacı programı" onClose={onClose} size="lg">
        {isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} /> : <LoadingState label="Yükleniyor..." />}
      </Modal>
    )
  }
  // Sunucudaki her yeni sürüm formu baştan kurar.
  return <ProgramEditor key={data.updated_at} program={data} onClose={onClose} />
}

function ProgramEditor({ program, onClose }: { program: MarketerProgram; onClose: () => void }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [f, setF] = useState<ProgramForm>(() => toForm(program))
  const [problem, setProblem] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (body: MarketerProgramInput) => api.put<MarketerProgram>(PROGRAM_PATH, body),
    onSuccess: (p) => {
      qc.setQueryData(marketerKeys.program, p)
      qc.invalidateQueries({ queryKey: marketerKeys.program })
      // Ekstrelerdeki program durumu ve bu ayın kademe farkı değişir.
      qc.invalidateQueries({ queryKey: marketerKeys.all })
      notify('Program kaydedildi; kademe değişikliği bu aya uygulanır.')
      onClose()
    },
    onError: (e: Error) => {
      setProblem(e.message)
      notify(e.message, 'error')
    },
  })

  function submit() {
    const body = fromForm(f)
    if (typeof body === 'string') {
      setProblem(body)
      return notify(body, 'error')
    }
    setProblem(null)
    save.mutate(body)
  }

  const set = (k: Exclude<keyof ProgramForm, 'tiers'>) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const setTier = (i: number, k: keyof TierRow, v: string) =>
    setF({ ...f, tiers: f.tiers.map((t, j) => (j === i ? { ...t, [k]: v } : t)) })
  const addTier = () => setF({ ...f, tiers: [...f.tiers, { min: '', rate: '' }] })
  const removeTier = (i: number) => setF({ ...f, tiers: f.tiers.filter((_, j) => j !== i) })

  const h3 = { fontSize: '0.9rem', fontWeight: 700, margin: '4px 0 10px' } as const
  const grid2 = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 } as const

  return (
    <Modal
      title="Pazarlamacı programı"
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button className="btn btn--secondary" onClick={onClose}>Vazgeç</button>
          <button className="btn btn--primary" onClick={submit} disabled={save.isPending}>Kaydet</button>
        </>
      }
    >
      <div
        style={{
          display: 'flex', gap: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)',
          borderRadius: 'var(--radius-md)', padding: '10px 12px', marginBottom: 16, fontSize: '0.8rem',
          color: 'var(--text-secondary)', lineHeight: 1.5,
        }}
      >
        <Info size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent-primary)' }} />
        <span>
          Kademe değişikliği içinde bulunulan aya uygulanır; kapanmış aylar kendi kademeleriyle kalır. Mağaza referansının
          taban payı her pazarlamacıya ayrı tanımlanır (pazarlamacının ayrıntısındaki “Varsayılan pay”); kademe, ay içindeki
          mağaza referansı satışı eşiği geçince aradaki farkı ekler.
        </span>
      </div>

      <h3 style={h3}>Aktivasyon primi</h3>
      <div style={grid2}>
        <div className="field">
          <label className="field__label">Aktivasyon eşiği (TL)</label>
          <input inputMode="decimal" value={f.threshold} onChange={set('threshold')} placeholder="ör. 5000" />
        </div>
        <div className="field">
          <label className="field__label">Aktivasyon primi (TL)</label>
          <input inputMode="decimal" value={f.bonus} onChange={set('bonus')} placeholder="0: prim yok" />
        </div>
      </div>
      <p className="muted" style={{ margin: '-4px 0 14px', fontSize: '0.78rem' }}>
        Getirdiği mağazanın kesinleşmiş satışı (iadeler düşülür) eşiğe ulaşınca pazarlamacı primi mağaza başına bir kez,
        o anda geçerli tutarla kazanır. Prim 0 ise kimse kazanmaz.
      </p>

      <h3 style={h3}>Alıcı referansı</h3>
      <div style={grid2}>
        <div className="field">
          <label className="field__label">Alıcı payı (komisyonun %'si)</label>
          <input inputMode="decimal" value={f.buyerRate} onChange={set('buyerRate')} placeholder="ör. 10" />
        </div>
        <div className="field">
          <label className="field__label">Alıcı bağı süresi (ay)</label>
          <input inputMode="numeric" value={f.buyerMonths} onChange={set('buyerMonths')} />
        </div>
      </div>

      <h3 style={h3}>Aylık satış kademeleri</h3>
      {f.tiers.length === 0 ? (
        <p className="muted" style={{ margin: '0 0 10px', fontSize: '0.85rem' }}>Kademe yok; pazarlamacılar yalnız taban paylarını alır.</p>
      ) : (
        <div className="table-container" style={{ marginBottom: 10 }}>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Aylık satış en az (TL)</th>
                <th>Pay (%)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {f.tiers.map((t, i) => (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  <td>
                    <input inputMode="decimal" value={t.min} onChange={(e) => setTier(i, 'min', e.target.value)} placeholder="ör. 100000" aria-label={`${i + 1}. kademe aylık satış en az (TL)`} />
                  </td>
                  <td>
                    <input inputMode="decimal" value={t.rate} onChange={(e) => setTier(i, 'rate', e.target.value)} placeholder="ör. 30" aria-label={`${i + 1}. kademe pay (%)`} />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn btn--ghost btn--sm" onClick={() => removeTier(i)} aria-label={`${i + 1}. kademeyi sil`}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button className="btn btn--secondary btn--sm" onClick={addTier} disabled={f.tiers.length >= TIERS_MAX}>
        <Plus size={14} /> Kademe ekle
      </button>
      <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.78rem' }}>
        Pay, platform komisyonunun yüzdesidir. Ayın kademesi, mağaza referansı satışının ulaştığı en yüksek kademedir. Kademeler kayıtta alt sınıra göre sıralanır; aynı alt sınır
        iki kez olamaz. En fazla {TIERS_MAX} kademe.
      </p>

      {problem && (
        <div
          role="alert"
          style={{
            marginTop: 14, padding: '10px 12px', borderRadius: 'var(--radius-md)', fontSize: '0.85rem',
            background: 'var(--accent-danger-light)', color: 'var(--accent-danger)',
          }}
        >
          {problem}
        </div>
      )}
      <p className="muted" style={{ margin: '12px 0 0', fontSize: '0.75rem' }}>Son değişiklik: {formatDate(program.updated_at)}</p>
    </Modal>
  )
}
