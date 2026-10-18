import { useEffect, useRef, useState } from 'react'
import { Percent } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { Spinner } from '../../components/ui/Spinner'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'

/** POST /admin/v1/marketplace/vat-sync yanıtı (katalog2-API §1): bir sayfanın sonucu. */
interface VatSyncPage {
  synced: number
  bracketed: number
  failed: string[]
  next_offset: number | null
}

const PAGE = 100

interface Progress {
  pages: number
  synced: number
  bracketed: number
  failed: string[]
}

const EMPTY: Progress = { pages: 0, synced: 0, bracketed: 0, failed: [] }

/**
 * KDV eşitleme: ürünlerin `metadata.vat_rate` değerini gobit'in vergi kurallarına
 * yazar. Uç sayfalıdır; `next_offset` boşalana kadar sayfa sayfa çağrılır.
 * Normalde ürün her kaydedildiğinde kendiliğinden eşitlenir — bu, geçişten
 * sonra (ya da vergi yetkisi eksikken kaydedilen ürünler için) toplu düzeltmedir.
 */
export function VatSyncButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn btn--secondary" onClick={() => setOpen(true)} title="Ürünlerin KDV oranlarını vergi kurallarına eşitle">
        <Percent size={16} /> KDV Eşitle
      </button>
      {open && <VatSyncDialog onClose={() => setOpen(false)} />}
    </>
  )
}

function VatSyncDialog({ onClose }: { onClose: () => void }) {
  const { notify } = useToast()
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress>(EMPTY)
  const stopRef = useRef(false)

  // Pencere kapanırsa döngü bir sonraki sayfadan önce durur.
  useEffect(() => () => { stopRef.current = true }, [])

  async function run() {
    stopRef.current = false
    setRunning(true)
    setDone(false)
    setError(null)
    setProgress(EMPTY)
    let acc = EMPTY
    let offset: number | null = 0
    try {
      while (offset !== null && !stopRef.current) {
        const page: VatSyncPage = await api.post<VatSyncPage>(
          `/admin/v1/marketplace/vat-sync?limit=${PAGE}&offset=${offset}`,
        )
        acc = {
          pages: acc.pages + 1,
          synced: acc.synced + (page.synced ?? 0),
          bracketed: acc.bracketed + (page.bracketed ?? 0),
          failed: [...acc.failed, ...(page.failed ?? [])],
        }
        setProgress(acc)
        offset = page.next_offset ?? null
      }
      if (offset === null) {
        setDone(true)
        notify(
          acc.failed.length
            ? `KDV eşitlendi; ${acc.failed.length} ürün eşitlenemedi.`
            : `KDV eşitlendi: ${acc.synced} ürün.`,
          acc.failed.length ? 'warning' : 'success',
        )
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setRunning(false)
    }
  }

  return (
    <Modal
      title="KDV Eşitleme"
      onClose={running ? () => {} : onClose}
      footer={
        <>
          {running ? (
            <button className="btn btn--secondary" onClick={() => { stopRef.current = true }}>
              Durdur
            </button>
          ) : (
            <button className="btn btn--secondary" onClick={onClose}>
              Kapat
            </button>
          )}
          <button className="btn btn--primary" disabled={running} onClick={run}>
            {running ? <><Spinner size={14} /> Eşitleniyor...</> : done || error ? 'Yeniden Çalıştır' : 'Başlat'}
          </button>
        </>
      }
    >
      <p style={{ fontSize: '0.88rem', lineHeight: 1.6, marginBottom: 12 }}>
        Satıcıların ürünlerde seçtiği KDV oranı (<code>vat_rate</code>) gobit'in vergi kurallarına yazılır; sepette bu oran
        uygulanır. Varsayılan orandan (normalde %20) farklı olan ürünler ayrı bir orana bağlanır, diğerleri varsayılana düşer.
      </p>
      <p className="muted" style={{ fontSize: '0.8rem', lineHeight: 1.5, marginBottom: 16 }}>
        Ürün her kaydedildiğinde bu eşitleme kendiliğinden yapılır. Toplu çalıştırma geçişten sonra bir kez (ya da arka uç
        anahtarına vergi yetkisi sonradan eklendiyse) gereklidir. Tekrar çalıştırmak zararsızdır.
      </p>

      {(running || progress.pages > 0) && (
        <div style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '12px 16px', fontSize: '0.86rem', display: 'grid', gap: 4 }}>
          <div>İşlenen sayfa: <b>{progress.pages}</b> ({PAGE} ürün/sayfa)</div>
          <div>Eşitlenen ürün: <b>{progress.synced}</b></div>
          <div>Farklı orana bağlanan: <b>{progress.bracketed}</b></div>
          <div style={{ color: progress.failed.length ? 'var(--accent-danger)' : undefined }}>
            Eşitlenemeyen: <b>{progress.failed.length}</b>
          </div>
          {done && <div style={{ color: 'var(--accent-success)', fontWeight: 600, marginTop: 4 }}>Tamamlandı.</div>}
          {!running && !done && !error && progress.pages > 0 && (
            <div className="muted" style={{ marginTop: 4 }}>Durduruldu.</div>
          )}
        </div>
      )}

      {progress.failed.length > 0 && (
        <details style={{ marginTop: 10, fontSize: '0.78rem' }}>
          <summary style={{ cursor: 'pointer' }}>Eşitlenemeyen ürünler</summary>
          <div style={{ marginTop: 6, wordBreak: 'break-all', lineHeight: 1.6 }}>{progress.failed.join(', ')}</div>
        </details>
      )}

      {error && (
        <p style={{ marginTop: 12, color: 'var(--accent-danger)', fontSize: '0.84rem' }}>
          {error} Yeniden çalıştırabilirsiniz; işlem baştan, zararsızca tekrarlanır.
        </p>
      )}
    </Modal>
  )
}
