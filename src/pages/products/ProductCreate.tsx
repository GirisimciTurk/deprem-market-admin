import { useMemo, useState } from 'react'
import { toReachableImageUrl } from '../../lib/image-url'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus, Trash2, Save, Upload, Layers, Package, X } from 'lucide-react'
import { Spinner } from '../../components/ui/Spinner'
import { useToast } from '../../components/ui/toast-context'
import Header from '../../components/layout/Header'
import { api } from '../../lib/api'
import { toMinor } from '../../lib/format'
import {
  createInventoryFor,
  fetchStockLocations,
  setStock,
  uploadImages,
  writeBasePrice,
  type GobitProduct,
} from './catalog'

interface OptionDraft {
  title: string
  values: string[]
}

interface VariantValues {
  price: string
  stock: string
  sku: string
  barcode: string
  manageInventory: boolean
}

interface Combo {
  key: string
  label: string
  optionMap: Record<string, string>
}

const emptyVariant = (): VariantValues => ({
  price: '',
  stock: '',
  sku: '',
  barcode: '',
  manageInventory: true,
})

// Seçenek (option) değerlerinin kartezyen çarpımı → her kombinasyon bir varyant.
// Örn: Beden[S,M] × Renk[K,M] → S/K, S/M, M/K, M/M
function buildCombos(options: OptionDraft[]): Combo[] {
  const valid = options.filter((o) => o.title.trim() && o.values.length > 0)
  if (valid.length === 0) return []
  let combos: { title: string; value: string }[][] = [[]]
  for (const opt of valid) {
    const next: { title: string; value: string }[][] = []
    for (const c of combos) {
      for (const val of opt.values) {
        next.push([...c, { title: opt.title.trim(), value: val }])
      }
    }
    combos = next
  }
  return combos.map((c) => ({
    key: c.map((x) => x.value).join('|||'),
    label: c.map((x) => x.value).join(' / '),
    optionMap: Object.fromEntries(c.map((x) => [x.title, x.value])),
  }))
}

export default function ProductCreate() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [general, setGeneral] = useState({ title: '', description: '', status: 'draft' })
  const [gallery, setGallery] = useState<string[]>([])
  const [isUploading, setIsUploading] = useState(false)

  // Tek varyantlı (basit) ürün mü, yoksa seçenekli (Beden/Renk) çok-varyantlı mı?
  const [hasVariants, setHasVariants] = useState(false)

  // Seçenekler (yalnız hasVariants iken)
  const [options, setOptions] = useState<OptionDraft[]>([{ title: '', values: [] }])
  const [valueInputs, setValueInputs] = useState<Record<number, string>>({})

  // Tek-varyant alanları (hasVariants kapalıyken)
  const [single, setSingle] = useState<VariantValues>(emptyVariant())

  // Varyant matrisi taslakları — kombinasyon imzasıyla (key) saklanır ki
  // seçenekler değişince girilen değerler korunsun.
  const [variantDrafts, setVariantDrafts] = useState<Record<string, VariantValues>>({})

  const combos = useMemo(() => (hasVariants ? buildCombos(options) : []), [hasVariants, options])

  const { data: locations } = useQuery({
    queryKey: ['catalog-stock-locations'],
    queryFn: fetchStockLocations,
  })
  const defaultLocationId = locations?.[0]?.id

  const getDraft = (key: string): VariantValues => variantDrafts[key] ?? emptyVariant()
  const setDraft = (key: string, patch: Partial<VariantValues>) =>
    setVariantDrafts((d) => ({ ...d, [key]: { ...getDraft(key), ...patch } }))

  // --- Görsel yükleme (gobit POST /admin/v1/uploads, dosya başına bir istek) ---
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setIsUploading(true)
    try {
      const urls = await uploadImages(files)
      if (urls.length) {
        setGallery((prev) => [...prev, ...urls])
        notify(`${urls.length} görsel yüklendi.`)
      }
    } catch (err) {
      notify((err as Error).message || 'Görsel yüklenemedi.', 'error')
    } finally {
      setIsUploading(false)
      e.target.value = ''
    }
  }

  // --- Seçenek yönetimi ---
  const addOption = () => setOptions((o) => [...o, { title: '', values: [] }])
  const removeOption = (idx: number) => setOptions((o) => o.filter((_, i) => i !== idx))
  const setOptionTitle = (idx: number, title: string) =>
    setOptions((o) => o.map((opt, i) => (i === idx ? { ...opt, title } : opt)))
  const addValue = (idx: number) => {
    const raw = (valueInputs[idx] ?? '').trim()
    if (!raw) return
    // virgülle birden çok değer girilebilir
    const parts = raw.split(',').map((p) => p.trim()).filter(Boolean)
    setOptions((o) =>
      o.map((opt, i) =>
        i === idx ? { ...opt, values: Array.from(new Set([...opt.values, ...parts])) } : opt
      )
    )
    setValueInputs((v) => ({ ...v, [idx]: '' }))
  }
  const removeValue = (idx: number, val: string) =>
    setOptions((o) => o.map((opt, i) => (i === idx ? { ...opt, values: opt.values.filter((x) => x !== val) } : opt)))

  // --- Oluşturma ---
  // gobit ürünü varyantlarıyla birlikte açar; fiyat (fiyat seti) ve stok
  // (envanter kalemi + seviye) her varyant için ayrıca yazılıp bağlanır.
  const createMutation = useMutation({
    mutationFn: async () => {
      if (!general.title.trim()) throw new Error('Ürün başlığı zorunludur.')

      const validOptions = options.filter((o) => o.title.trim() && o.values.length > 0)
      const multi = hasVariants && validOptions.length > 0

      // Stok takibi için envanter kalemi SKU ister; boş bırakılırsa üretilir.
      const stamp = Date.now().toString(36).toUpperCase()
      const rows: { title: string; draft: VariantValues; options?: Record<string, string> }[] = multi
        ? combos.map((c) => ({ title: c.label, draft: getDraft(c.key), options: c.optionMap }))
        : [{ title: 'Standart', draft: single }]
      const prepared = rows.map((r, i) => ({
        ...r,
        sku: r.draft.sku.trim() || (r.draft.manageInventory ? `DT-ADM-${stamp}-${i + 1}` : ''),
        price: parseFloat(r.draft.price),
        stock: parseInt(r.draft.stock, 10),
      }))
      if (prepared.every((r) => Number.isNaN(r.price))) {
        throw new Error('En az bir varyant için fiyat girilmelidir.')
      }

      const created = await api.post<GobitProduct>('/admin/v1/products', {
        title: general.title.trim(),
        description: general.description.trim() || undefined,
        status: general.status,
        thumbnail: gallery[0] || undefined,
        images: gallery.map((url, rank) => ({ url, rank })),
        ...(multi ? { options: validOptions.map((o) => ({ title: o.title.trim(), values: o.values })) } : {}),
        variants: prepared.map((r) => ({
          title: r.title,
          sku: r.sku || undefined,
          barcode: r.draft.barcode.trim() || undefined,
          manage_inventory: r.draft.manageInventory,
          ...(r.options ? { options: r.options } : {}),
        })),
      })

      // Varyantları SKU, yoksa başlıkla eşle (gobit sırayı korur ama emin olalım).
      const variants = created.variants ?? []
      const failures: string[] = []
      for (const [i, r] of prepared.entries()) {
        const v = variants.find((x) => (r.sku ? x.sku === r.sku : x.title === r.title)) ?? variants[i]
        if (!v) continue
        try {
          if (!Number.isNaN(r.price)) await writeBasePrice(v.id, null, toMinor(r.price))
          if (r.draft.manageInventory && r.sku) {
            const itemId = await createInventoryFor(v.id, r.sku, r.title)
            if (defaultLocationId && !Number.isNaN(r.stock)) await setStock(itemId, defaultLocationId, r.stock)
          }
        } catch {
          failures.push(r.title)
        }
      }
      if (failures.length) {
        notify(`Ürün oluştu ama şu varyantların fiyatı/stoğu yazılamadı: ${failures.join(', ')}. Düzenleme ekranından tamamlayın.`, 'warning')
      }
      return created.id
    },
    onSuccess: (productId) => {
      notify('Ürün oluşturuldu. Detayları düzenleyebilirsiniz.')
      queryClient.invalidateQueries({ queryKey: ['products'] })
      navigate(`/products/${productId}`)
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  return (
    <>
      <Header
        title="Yeni Ürün Oluştur"
        subtitle="Ürün bilgilerini, görsellerini ve varyantlarını girin"
        actions={
          <button className="btn btn--secondary" onClick={() => navigate('/products')}>
            <ArrowLeft size={16} /> Geri Dön
          </button>
        }
      />

      <div style={{ padding: 24, maxWidth: 1000 }} className="animate-fadeIn">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Genel Bilgiler */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
              Genel Bilgiler
            </h3>
            <div className="field">
              <label className="field__label">Ürün Başlığı *</label>
              <input
                type="text"
                placeholder="Örn: Profesyonel Deprem Çantası"
                value={general.title}
                onChange={(e) => setGeneral({ ...general, title: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field__label">Açıklama</label>
              <textarea
                rows={4}
                placeholder="Ürün açıklaması..."
                value={general.description}
                onChange={(e) => setGeneral({ ...general, description: e.target.value })}
              />
            </div>
            <div className="field" style={{ maxWidth: 240 }}>
              <label className="field__label">Durum</label>
              <select value={general.status} onChange={(e) => setGeneral({ ...general, status: e.target.value })}>
                <option value="draft">Pasif (Taslak)</option>
                <option value="published">Aktif (Yayında)</option>
              </select>
            </div>
          </div>

          {/* Görseller */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
              Görseller
            </h3>
            <div>
              <label className="btn btn--secondary" style={{ cursor: 'pointer', display: 'inline-flex' }}>
                {isUploading ? <Spinner size={14} /> : <Upload size={15} />} Görsel Yükle
                <input type="file" accept="image/*" multiple hidden onChange={handleFileUpload} disabled={isUploading} />
              </label>
              <span className="muted" style={{ marginLeft: 12, fontSize: '0.8rem' }}>
                İlk görsel kapak (thumbnail) olur.
              </span>
            </div>
            {gallery.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {gallery.map((url, idx) => (
                  <div key={url} style={{ position: 'relative' }}>
                    <img
                      src={toReachableImageUrl(url)}
                      alt=""
                      style={{ width: 80, height: 80, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: idx === 0 ? '2px solid var(--accent-primary)' : '1px solid var(--border-primary)' }}
                    />
                    <button
                      className="btn btn--danger btn--sm"
                      style={{ position: 'absolute', top: -8, right: -8, padding: 2, borderRadius: '50%' }}
                      onClick={() => setGallery((g) => g.filter((_, i) => i !== idx))}
                      title="Kaldır"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Varyant yapısı */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Layers size={18} /> Fiyat & Varyantlar
              </h3>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={hasVariants} onChange={(e) => setHasVariants(e.target.checked)} />
                Bu ürünün seçenekleri var (Beden, Renk vb.)
              </label>
            </div>

            {!hasVariants ? (
              // Tek varyant
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                <div className="field">
                  <label className="field__label">Fiyat (TRY) *</label>
                  <input type="number" step="0.01" value={single.price} onChange={(e) => setSingle({ ...single, price: e.target.value })} />
                </div>
                <div className="field">
                  <label className="field__label">Stok</label>
                  <input
                    type="number"
                    value={single.manageInventory ? single.stock : ''}
                    disabled={!single.manageInventory}
                    placeholder={single.manageInventory ? '' : 'Sınırsız'}
                    onChange={(e) => setSingle({ ...single, stock: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label className="field__label">SKU (Stok Kodu)</label>
                  <input type="text" value={single.sku} onChange={(e) => setSingle({ ...single, sku: e.target.value })} />
                </div>
                <div className="field">
                  <label className="field__label">Barkod</label>
                  <input type="text" value={single.barcode} onChange={(e) => setSingle({ ...single, barcode: e.target.value })} />
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', gridColumn: '1 / -1' }}>
                  <input
                    type="checkbox"
                    checked={single.manageInventory}
                    onChange={(e) => setSingle({ ...single, manageInventory: e.target.checked })}
                  />
                  Stok takibi yapılsın (kapalıysa sınırsız satış)
                </label>
              </div>
            ) : (
              <>
                {/* Seçenek tanımları */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {options.map((opt, idx) => (
                    <div key={idx} className="card" style={{ background: 'var(--bg-tertiary)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
                        <div className="field" style={{ marginBottom: 0, flex: 1 }}>
                          <label className="field__label">Seçenek Adı</label>
                          <input
                            type="text"
                            placeholder="Örn: Beden"
                            value={opt.title}
                            onChange={(e) => setOptionTitle(idx, e.target.value)}
                          />
                        </div>
                        <button className="btn btn--danger btn--sm" onClick={() => removeOption(idx)} title="Seçeneği sil">
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Değerler (virgülle birden fazla ekleyebilirsiniz)</label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            type="text"
                            placeholder="Örn: S, M, L"
                            value={valueInputs[idx] ?? ''}
                            onChange={(e) => setValueInputs((v) => ({ ...v, [idx]: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                addValue(idx)
                              }
                            }}
                          />
                          <button className="btn btn--secondary" onClick={() => addValue(idx)}>
                            <Plus size={14} /> Ekle
                          </button>
                        </div>
                      </div>
                      {opt.values.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {opt.values.map((val) => (
                            <span
                              key={val}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-sm)', padding: '3px 8px', fontSize: '0.8rem' }}
                            >
                              {val}
                              <button onClick={() => removeValue(idx, val)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-tertiary)', display: 'flex' }} title="Kaldır">
                                <X size={12} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  <button className="btn btn--secondary btn--sm" style={{ alignSelf: 'flex-start' }} onClick={addOption}>
                    <Plus size={14} /> Seçenek Ekle
                  </button>
                </div>

                {/* Varyant matrisi */}
                {combos.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="muted" style={{ fontSize: '0.82rem' }}>
                      {combos.length} varyant oluşturulacak. Her biri için fiyat/stok girin:
                    </div>
                    <div className="table-container">
                      <table>
                        <thead>
                          <tr>
                            <th>Varyant</th>
                            <th>Fiyat (TRY)</th>
                            <th>Stok</th>
                            <th>SKU</th>
                            <th>Barkod</th>
                          </tr>
                        </thead>
                        <tbody>
                          {combos.map((c) => {
                            const d = getDraft(c.key)
                            return (
                              <tr key={c.key}>
                                <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{c.label}</td>
                                <td>
                                  <input type="number" step="0.01" style={{ width: 100 }} value={d.price} onChange={(e) => setDraft(c.key, { price: e.target.value })} />
                                </td>
                                <td>
                                  <input type="number" style={{ width: 80 }} value={d.stock} onChange={(e) => setDraft(c.key, { stock: e.target.value })} />
                                </td>
                                <td>
                                  <input type="text" style={{ width: 110 }} value={d.sku} onChange={(e) => setDraft(c.key, { sku: e.target.value })} />
                                </td>
                                <td>
                                  <input type="text" style={{ width: 110 }} value={d.barcode} onChange={(e) => setDraft(c.key, { barcode: e.target.value })} />
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="muted" style={{ fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Package size={16} /> Varyantların oluşması için en az bir seçenek ve değer girin.
                  </div>
                )}
              </>
            )}
          </div>

          {/* Kaydet */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <button className="btn btn--secondary" onClick={() => navigate('/products')}>
              İptal
            </button>
            <button className="btn btn--primary" disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>
              {createMutation.isPending ? <Spinner size={14} /> : <Save size={15} />} Ürünü Oluştur
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
