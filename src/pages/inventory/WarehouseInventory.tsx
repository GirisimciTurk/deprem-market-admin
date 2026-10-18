import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Warehouse, AlertTriangle, Search, CheckCircle, TrendingUp, Save, MoreHorizontal } from 'lucide-react'
import StockActionModal from './StockActionModal'
import Header from '../../components/layout/Header'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState, EmptyState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { useIdempotencyKey } from '../../lib/useIdempotencyKey'
import {
  fetchAll,
  fetchStockLocations,
  itemLevels,
  mapLimited,
  postStockAdjustment,
  type GobitProduct,
  type InventoryItem,
  type InventoryLevel,
} from '../products/catalog'
import './WarehouseInventory.css'

interface LevelInfo {
  location_id: string
  stocked_quantity: number
  reserved_quantity: number
}

// Düzleştirilmiş envanter satırı: gobit'te stok, varyanta bağlı envanter kalemi başına tutulur.
interface InvRow {
  key: string
  productId: string
  productTitle: string
  variantTitle: string
  sku: string
  inventoryItemId: string | null
  threshold: number
  levels: Record<string, LevelInfo> // location_id -> level
  total: number // available = stocked - reserved (tüm lokasyonlar)
}

// Envanter kalemlerini ürün/varyantla SKU üzerinden eşler ve her kalemin
// lokasyon seviyelerini okur. gobit'te toplu seviye ucu yok: kalem başına bir
// istek, sınırlı eşzamanlılıkla.
async function loadInventory(): Promise<InvRow[]> {
  const [products, items] = await Promise.all([
    fetchAll<GobitProduct>('/admin/v1/products', { expand: true }),
    fetchAll<InventoryItem>('/admin/v1/inventory-items'),
  ])
  const bySku = new Map<string, { p: GobitProduct; v: NonNullable<GobitProduct['variants']>[number] }>()
  for (const p of products) {
    for (const v of p.variants ?? []) if (v.sku) bySku.set(v.sku, { p, v })
  }
  const tracked = items.filter((it) => {
    const hit = it.sku ? bySku.get(it.sku) : undefined
    return hit?.v.manage_inventory !== false
  })
  const levelLists = await mapLimited(tracked, 8, (it) => itemLevels(it.id).catch(() => [] as InventoryLevel[]))
  return tracked.map((it, i) => {
    const hit = it.sku ? bySku.get(it.sku) : undefined
    const levels: Record<string, LevelInfo> = {}
    let total = 0
    for (const lvl of levelLists[i] ?? []) {
      levels[lvl.location_id] = {
        location_id: lvl.location_id,
        stocked_quantity: lvl.stocked_quantity ?? 0,
        reserved_quantity: lvl.reserved_quantity ?? 0,
      }
      total += (lvl.stocked_quantity ?? 0) - (lvl.reserved_quantity ?? 0)
    }
    return {
      key: it.id,
      productId: hit?.p.id ?? '',
      productTitle: hit?.p.title ?? it.title ?? '—',
      variantTitle: hit?.v.title ?? '',
      sku: it.sku || '—',
      inventoryItemId: it.id,
      threshold: Number(hit?.p.metadata?.critical_threshold) || 10,
      levels,
      total,
    }
  })
}

export default function WarehouseInventory() {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const debounced = useDebounce(search)
  // Hücre düzenleme tamponu: `${invItemId}:${locId}` -> stringvalue
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [actionRow, setActionRow] = useState<InvRow | null>(null)

  const { data: locResp } = useQuery({
    queryKey: ['catalog-stock-locations'],
    queryFn: fetchStockLocations,
  })
  const locations = useMemo(() => locResp ?? [], [locResp])

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['inventory-matrix'],
    queryFn: loadInventory,
  })
  const rows = useMemo(() => data ?? [], [data])

  const filtered = useMemo(() => {
    const q = debounced.toLowerCase().trim()
    if (!q) return rows
    return rows.filter(
      (r) => r.productTitle.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q) || r.variantTitle.toLowerCase().includes(q)
    )
  }, [rows, debounced])

  // Manuel düzeltme pazaryerinin stock-adjustments ucundan yapılır (işlemi
  // yapanın adı deftere geçer): seviye varsa fark kadar ayarlanır (defterde
  // "düzeltme"), yoksa adet sayım olarak mutlak yazılır. Not için Sayım /
  // Düzeltme penceresi kullanılır.
  const saveKey = useIdempotencyKey()
  const saveLevel = useMutation({
    mutationFn: (args: { invItemId: string; locationId: string; stocked: number; current?: number }) => {
      const body =
        args.current === undefined
          ? { inventory_item_id: args.invItemId, location_id: args.locationId, counted_quantity: args.stocked }
          : { inventory_item_id: args.invItemId, location_id: args.locationId, delta: args.stocked - args.current }
      return postStockAdjustment(body, saveKey.optionsFor(body))
    },
    onSettled: (_d, e) => saveKey.settle(e),
    onSuccess: () => {
      notify('Stok güncellendi (hareket kaydedildi).')
      qc.invalidateQueries({ queryKey: ['inventory-matrix'] })
      qc.invalidateQueries({ queryKey: ['products'] })
      qc.invalidateQueries({ queryKey: ['stock-movements'] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const cellKey = (invItemId: string, locId: string) => `${invItemId}:${locId}`

  const commitCell = (row: InvRow, locId: string) => {
    if (!row.inventoryItemId) return
    const k = cellKey(row.inventoryItemId, locId)
    const raw = edits[k]
    if (raw === undefined) return
    const stocked = parseInt(raw, 10)
    const current = row.levels[locId]?.stocked_quantity ?? 0
    if (Number.isNaN(stocked) || stocked < 0 || stocked === current) {
      setEdits((p) => { const n = { ...p }; delete n[k]; return n })
      return
    }
    saveLevel.mutate(
      { invItemId: row.inventoryItemId, locationId: locId, stocked, current: row.levels[locId]?.stocked_quantity },
      { onSettled: () => setEdits((p) => { const n = { ...p }; delete n[k]; return n }) }
    )
  }

  const totalUnits = rows.reduce((s, r) => s + r.total, 0)
  const critical = rows.filter((r) => r.total <= r.threshold)

  return (
    <>
      <Header title="Depo & Envanter" subtitle="Lokasyon bazlı stok seviyelerini görüntüle ve güncelle" />
      <div className="inventory-page animate-fadeIn">
        {/* Summary */}
        <div className="inventory-stats">
          <div className="inventory-stat-card">
            <div className="inventory-stat-card__icon bg-primary-light text-primary"><Warehouse size={20} /></div>
            <div className="inventory-stat-card__content">
              <span className="inventory-stat-card__label">Stok Lokasyonu</span>
              <span className="inventory-stat-card__value">{locations.length} Konum</span>
            </div>
          </div>
          <div className="inventory-stat-card">
            <div className="inventory-stat-card__icon bg-success-light text-success"><TrendingUp size={20} /></div>
            <div className="inventory-stat-card__content">
              <span className="inventory-stat-card__label">Toplam Kullanılabilir Adet</span>
              <span className="inventory-stat-card__value">{totalUnits.toLocaleString('tr-TR')} Adet</span>
            </div>
          </div>
          <div className="inventory-stat-card">
            <div className="inventory-stat-card__icon bg-danger-light text-danger"><AlertTriangle size={20} /></div>
            <div className="inventory-stat-card__content">
              <span className="inventory-stat-card__label">Kritik Stok</span>
              <span className="inventory-stat-card__value text-danger">{critical.length} Varyant</span>
            </div>
          </div>
        </div>

        {/* Matrix */}
        <div className="inventory-matrix-section">
          <div className="card matrix-card">
            <div className="matrix-card__header">
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Lokasyon Bazlı Stok</h3>
                <p className="subtitle">Hücreye yeni adet yazıp Enter'a basın veya alandan çıkın — anında kaydedilir.</p>
              </div>
              <div className="header__search" style={{ width: 260 }}>
                <Search size={14} />
                <input
                  type="text"
                  placeholder="Ürün, varyant veya SKU ara..."
                  className="header__search-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            {isLoading ? (
              <LoadingState label="Envanter yükleniyor..." />
            ) : isError ? (
              <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
            ) : filtered.length === 0 ? (
              <EmptyState icon={<Warehouse size={26} />} title="Stok takipli ürün bulunamadı" description="Arama kriterine uygun, envanteri yönetilen ürün yok." />
            ) : (
              <div className="table-container" style={{ opacity: isFetching ? 0.7 : 1 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Ürün / Varyant</th>
                      <th style={{ textAlign: 'center' }}>Toplam</th>
                      {locations.map((loc) => (
                        <th key={loc.id} style={{ textAlign: 'center' }}>{loc.name}</th>
                      ))}
                      <th style={{ textAlign: 'center' }}>Eşik</th>
                      <th>Durum</th>
                      <th style={{ textAlign: 'center' }}>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => {
                      const isLow = r.total <= r.threshold
                      return (
                        <tr key={r.key} className={isLow ? 'row--critical' : ''}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{r.productTitle}</div>
                            <div className="muted" style={{ fontSize: '0.74rem' }}>
                              {r.variantTitle && `${r.variantTitle} • `}{r.sku}
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <strong className={isLow ? 'text-danger' : 'text-success'}>{r.total}</strong>
                          </td>
                          {locations.map((loc) => {
                            const lvl = r.levels[loc.id]
                            const k = r.inventoryItemId ? cellKey(r.inventoryItemId, loc.id) : ''
                            const editing = edits[k]
                            const val = editing !== undefined ? editing : String(lvl?.stocked_quantity ?? 0)
                            const reserved = lvl?.reserved_quantity ?? 0
                            return (
                              <td key={loc.id} style={{ width: 120, textAlign: 'center' }}>
                                {r.inventoryItemId ? (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'center' }}>
                                    <input
                                      type="number"
                                      min={0}
                                      className="matrix-stock-input"
                                      value={val}
                                      disabled={saveLevel.isPending}
                                      onChange={(e) => setEdits((p) => ({ ...p, [k]: e.target.value }))}
                                      onBlur={() => commitCell(r, loc.id)}
                                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                                    />
                                    {editing !== undefined && <Save size={13} className="text-warning" />}
                                  </div>
                                ) : (
                                  <span className="muted">—</span>
                                )}
                                {reserved > 0 && (
                                  <div className="muted" style={{ fontSize: '0.68rem' }}>{reserved} rezerve</div>
                                )}
                              </td>
                            )
                          })}
                          <td style={{ textAlign: 'center', color: 'var(--text-tertiary)' }}>{r.threshold}</td>
                          <td>
                            <span className={`badge ${isLow ? 'badge--danger' : 'badge--success'}`}>
                              {isLow ? 'Kritik Stok' : 'Güvenli'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {r.inventoryItemId && (
                              <button
                                className="btn btn--secondary btn--sm"
                                title="Sayım / Düzeltme / Transfer"
                                onClick={() => setActionRow(r)}
                              >
                                <MoreHorizontal size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Critical stock list */}
        <div className="inventory-bottom-grid">
          <div className="card planner-card">
            <div className="planner-card__header">
              <div>
                <h3 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={16} className="text-warning" /> Tedarik Önerileri
                </h3>
                <p className="subtitle">Eşik değerin altındaki varyantlar</p>
              </div>
            </div>
            <div className="planner-list">
              {critical.length === 0 ? (
                <div className="planner-empty">
                  <CheckCircle size={28} className="text-success" />
                  <p>Tüm stoklar güvenli seviyede. Ek tedarik gerekmiyor.</p>
                </div>
              ) : (
                critical.map((r) => {
                  const suggested = Math.max(r.threshold * 2 - r.total, 0)
                  return (
                    <div key={r.key} className="planner-item">
                      <div className="planner-item__info">
                        <span className="planner-item__name">{r.productTitle}{r.variantTitle ? ` — ${r.variantTitle}` : ''}</span>
                        <div className="planner-item__details">
                          <span className="badge badge--danger-light text-danger">Mevcut: {r.total}</span>
                          <span className="muted">Eşik: {r.threshold}</span>
                        </div>
                      </div>
                      <div className="planner-item__action">
                        <div className="planner-item__suggestion">Önerilen tamamlama: +{suggested} adet</div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {actionRow && (
        <StockActionModal
          row={{
            productTitle: actionRow.productTitle,
            variantTitle: actionRow.variantTitle,
            sku: actionRow.sku,
            inventoryItemId: actionRow.inventoryItemId,
            levels: actionRow.levels,
          }}
          locations={locations}
          onClose={() => setActionRow(null)}
        />
      )}
    </>
  )
}
