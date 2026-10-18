import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, ArrowLeftRight, SlidersHorizontal } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { Spinner } from '../../components/ui/Spinner'
import { useToast } from '../../components/ui/toast-context'
import { api, ApiError } from '../../lib/api'
import { postStockAdjustment } from '../products/catalog'
import { useIdempotencyKey } from '../../lib/useIdempotencyKey'

interface LevelInfo {
  location_id: string
  stocked_quantity: number
  reserved_quantity: number
}
interface StockLocation {
  id: string
  name: string
}
export interface StockActionRow {
  productTitle: string
  variantTitle: string
  sku: string
  inventoryItemId: string | null
  levels: Record<string, LevelInfo>
}

interface Props {
  row: StockActionRow
  locations: StockLocation[]
  onClose: () => void
}

type Tab = 'count' | 'adjust' | 'transfer'

export default function StockActionModal({ row, locations, onClose }: Props) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('count')

  const firstLevelLoc = Object.keys(row.levels)[0] ?? locations[0]?.id ?? ''
  const [countLoc, setCountLoc] = useState(firstLevelLoc)
  const [counted, setCounted] = useState('')
  const [countNote, setCountNote] = useState('')

  const [adjustLoc, setAdjustLoc] = useState(firstLevelLoc)
  const [delta, setDelta] = useState('')
  const [adjustNote, setAdjustNote] = useState('')

  const [fromLoc, setFromLoc] = useState(firstLevelLoc)
  const [toLoc, setToLoc] = useState(locations.find((l) => l.id !== firstLevelLoc)?.id ?? '')
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState('')

  const systemQty = row.levels[countLoc]?.stocked_quantity ?? 0
  const fromAvail =
    (row.levels[fromLoc]?.stocked_quantity ?? 0) - (row.levels[fromLoc]?.reserved_quantity ?? 0)

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['inventory-matrix'] })
    qc.invalidateQueries({ queryKey: ['products'] })
    qc.invalidateQueries({ queryKey: ['stock-movements'] })
  }

  // Sayım ve düzeltme pazaryerinin stock-adjustments ucuna gider: not ve işlemi
  // yapan operatörün adı defter satırına eklenir. Tekrarlanan istek (çift tık,
  // kopan yanıt) aynı anahtarla gider; gobit stoğu iki kez değiştirmez.
  const adjustKey = useIdempotencyKey()

  // Sayım: sayılan adet lokasyona mutlak yazılır (defterde "sayım").
  const countMutation = useMutation({
    mutationFn: () => {
      const body = {
        inventory_item_id: row.inventoryItemId ?? '',
        location_id: countLoc,
        counted_quantity: parseInt(counted, 10),
        ...(countNote.trim() ? { note: countNote.trim() } : {}),
      }
      return postStockAdjustment(body, adjustKey.optionsFor(body))
    },
    onSuccess: (r) => {
      const d = r?.adjustment.delta ?? 0
      notify(
        d === 0
          ? 'Sayım kaydedildi: sistemle fark yok.'
          : `Sayım kaydedildi: ${d > 0 ? '+' : ''}${d} adet fark düzeltildi.`
      )
      invalidate()
      onClose()
    },
    onError: (e: Error) => notify(e.message, 'error'),
    onSettled: (_d, e) => adjustKey.settle(e),
  })

  // Düzeltme: adet fark kadar değişir (defterde "düzeltme"). Lokasyonda hiç stok
  // kaydı yoksa gobit 409 verir; önce orada sayım yapılmalı.
  const adjustMutation = useMutation({
    mutationFn: () => {
      const body = {
        inventory_item_id: row.inventoryItemId ?? '',
        location_id: adjustLoc,
        delta: parseInt(delta, 10),
        ...(adjustNote.trim() ? { note: adjustNote.trim() } : {}),
      }
      return postStockAdjustment(body, adjustKey.optionsFor(body))
    },
    onSuccess: (r) => {
      const d = r?.adjustment.delta ?? 0
      notify(`Stok düzeltildi: ${d > 0 ? '+' : ''}${d} adet.`)
      invalidate()
      onClose()
    },
    onError: (e: Error) =>
      notify(
        e instanceof ApiError && e.status === 409
          ? 'Bu lokasyonda ürünün stok kaydı yok; önce "Sayım" ile adedi girin.'
          : e.message,
        'error'
      ),
    onSettled: (_d, e) => adjustKey.settle(e),
  })

  // Aynı transfer tekrarlanırsa (çift tık, kopan yanıt) aynı anahtar gider; gobit stoğu iki kez taşımaz.
  const transferKey = useIdempotencyKey()
  const transferMutation = useMutation({
    mutationFn: () => {
      const body = {
        inventory_item_id: row.inventoryItemId,
        from_location_id: fromLoc,
        to_location_id: toLoc,
        quantity: parseInt(qty, 10),
        reason: reason.trim() || undefined,
      }
      return api.post('/admin/v1/marketplace/inventory-transfers', body, transferKey.optionsFor(body))
    },
    onSuccess: () => {
      notify('Transfer tamamlandı.')
      invalidate()
      onClose()
    },
    onError: (e: Error) =>
      notify(
        e instanceof ApiError && e.status === 409
          ? 'Kaynak lokasyonda bu kadar satılabilir (rezerve olmayan) stok yok; liste yenilendi.'
          : e.message,
        'error'
      ),
    onSettled: (_d, e) => {
      transferKey.settle(e)
      if (e) invalidate()
    },
  })

  const busy = countMutation.isPending || adjustMutation.isPending || transferMutation.isPending
  const labelStyle = { display: 'block', fontSize: '0.8rem', color: 'var(--text-tertiary)', marginBottom: 6 } as const

  const countValid = !Number.isNaN(parseInt(counted, 10)) && parseInt(counted, 10) >= 0
  const deltaNum = parseInt(delta, 10)
  const adjustValid = !Number.isNaN(deltaNum) && deltaNum !== 0 && !!row.levels[adjustLoc]
  const adjustAfter = (row.levels[adjustLoc]?.stocked_quantity ?? 0) + (Number.isNaN(deltaNum) ? 0 : deltaNum)
  const transferQty = parseInt(qty, 10)
  const transferValid =
    locations.length >= 2 && fromLoc && toLoc && fromLoc !== toLoc && transferQty > 0 && transferQty <= fromAvail

  return (
    <Modal title="Stok İşlemi" size="md" onClose={onClose}>
      <div style={{ fontSize: '0.875rem', marginBottom: 4 }}>
        <strong>{row.productTitle}</strong>
        {row.variantTitle && <span className="muted"> · {row.variantTitle}</span>}
      </div>
      <div className="muted" style={{ fontSize: '0.78rem', marginBottom: 16 }}>SKU: {row.sku}</div>

      {/* Sekmeler */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        <button
          className={`btn btn--sm ${tab === 'count' ? 'btn--primary' : 'btn--secondary'}`}
          onClick={() => setTab('count')}
        >
          <ClipboardCheck size={14} /> Sayım
        </button>
        <button
          className={`btn btn--sm ${tab === 'adjust' ? 'btn--primary' : 'btn--secondary'}`}
          onClick={() => setTab('adjust')}
        >
          <SlidersHorizontal size={14} /> Düzeltme
        </button>
        <button
          className={`btn btn--sm ${tab === 'transfer' ? 'btn--primary' : 'btn--secondary'}`}
          onClick={() => setTab('transfer')}
        >
          <ArrowLeftRight size={14} /> Transfer
        </button>
      </div>

      {tab === 'count' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {locations.length > 1 && (
            <div>
              <label style={labelStyle}>Lokasyon</label>
              <select value={countLoc} onChange={(e) => setCountLoc(e.target.value)} style={{ width: '100%' }}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="card" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
            <span className="muted">Sistemdeki miktar</span>
            <strong>{systemQty} adet</strong>
          </div>
          <div>
            <label style={labelStyle}>Sayılan (fiziksel) miktar</label>
            <input type="number" min={0} value={counted} onChange={(e) => setCounted(e.target.value)}
              placeholder={String(systemQty)} style={{ width: '100%' }} />
            {countValid && parseInt(counted, 10) !== systemQty && (
              <div className="muted" style={{ fontSize: '0.78rem', marginTop: 6 }}>
                Fark: <strong style={{ color: parseInt(counted, 10) > systemQty ? 'var(--success,#16a34a)' : 'var(--danger,#dc2626)' }}>
                  {parseInt(counted, 10) - systemQty > 0 ? '+' : ''}{parseInt(counted, 10) - systemQty} adet
                </strong>
              </div>
            )}
          </div>
          <div>
            <label style={labelStyle}>Not (opsiyonel)</label>
            <input type="text" value={countNote} maxLength={500} onChange={(e) => setCountNote(e.target.value)}
              placeholder="Örn. yıl sonu sayımı" style={{ width: '100%' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button className="btn btn--secondary" onClick={onClose}>Vazgeç</button>
            <button className="btn btn--primary" disabled={busy || !countValid} onClick={() => countMutation.mutate()}>
              {busy ? <Spinner size={14} /> : <ClipboardCheck size={15} />} Sayımı Kaydet
            </button>
          </div>
        </div>
      ) : tab === 'adjust' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {locations.length > 1 && (
            <div>
              <label style={labelStyle}>Lokasyon</label>
              <select value={adjustLoc} onChange={(e) => setAdjustLoc(e.target.value)} style={{ width: '100%' }}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
          )}
          {row.levels[adjustLoc] ? (
            <div className="card" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
              <span className="muted">Sistemdeki miktar</span>
              <strong>{row.levels[adjustLoc].stocked_quantity} adet</strong>
            </div>
          ) : (
            <div className="card muted" style={{ fontSize: '0.85rem' }}>
              Bu lokasyonda stok kaydı yok; önce "Sayım" ile adedi girin.
            </div>
          )}
          <div>
            <label style={labelStyle}>Fark (artış için +, azalış için − adet)</label>
            <input type="number" step={1} value={delta} onChange={(e) => setDelta(e.target.value)}
              placeholder="-2" style={{ width: '100%' }} />
            {adjustValid && (
              <div className="muted" style={{ fontSize: '0.78rem', marginTop: 6 }}>
                Sonraki miktar: <strong>{adjustAfter} adet</strong>
              </div>
            )}
          </div>
          <div>
            <label style={labelStyle}>Not (opsiyonel)</label>
            <input type="text" value={adjustNote} maxLength={500} onChange={(e) => setAdjustNote(e.target.value)}
              placeholder="Örn. hasarlı ürün ayrıldı" style={{ width: '100%' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button className="btn btn--secondary" onClick={onClose}>Vazgeç</button>
            <button className="btn btn--primary" disabled={busy || !adjustValid} onClick={() => adjustMutation.mutate()}>
              {busy ? <Spinner size={14} /> : <SlidersHorizontal size={15} />} Düzeltmeyi Kaydet
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {locations.length < 2 ? (
            <div className="card muted" style={{ fontSize: '0.85rem' }}>
              Transfer için en az 2 stok lokasyonu gerekir. Şu an tek lokasyon var.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>Kaynak</label>
                  <select value={fromLoc} onChange={(e) => setFromLoc(e.target.value)} style={{ width: '100%' }}>
                    {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>Hedef</label>
                  <select value={toLoc} onChange={(e) => setToLoc(e.target.value)} style={{ width: '100%' }}>
                    {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="muted" style={{ fontSize: '0.78rem' }}>
                Kaynakta taşınabilir: <strong>{fromAvail} adet</strong>
              </div>
              <div>
                <label style={labelStyle}>Miktar</label>
                <input type="number" min={1} max={fromAvail} value={qty} onChange={(e) => setQty(e.target.value)}
                  style={{ width: '100%' }} />
                {fromLoc === toLoc && <div style={{ color: 'var(--danger,#dc2626)', fontSize: '0.78rem', marginTop: 6 }}>Kaynak ve hedef aynı olamaz.</div>}
              </div>
              <div>
                <label style={labelStyle}>Not (opsiyonel)</label>
                <input type="text" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} style={{ width: '100%' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button className="btn btn--secondary" onClick={onClose}>Vazgeç</button>
                <button className="btn btn--primary" disabled={busy || !transferValid} onClick={() => transferMutation.mutate()}>
                  {busy ? <Spinner size={14} /> : <ArrowLeftRight size={15} />} Transfer Et
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
