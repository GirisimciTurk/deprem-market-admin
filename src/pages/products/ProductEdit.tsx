import { useMemo, useState } from 'react'
import { toReachableImageUrl } from '../../lib/image-url'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Save,
  Plus,
  Trash2,
  Settings,
  Barcode,
  Eye,
  ArrowLeft,
  Calendar,
  Layers,
  Globe,
  Image as ImageIcon,
  Compass,
  Sparkles,
  AlertTriangle,
  Upload,
  Truck,
  ShieldCheck,
} from 'lucide-react'

import { Spinner, LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/toast-context'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import { productStatus } from '../../lib/statusLabels'
import CertificationsManager from './CertificationsManager'
import DeliveryModeCard from './DeliveryModeCard'
import { api } from '../../lib/api'
import { toMajor, toMinor } from '../../lib/format'
import {
  createInventoryFor,
  fetchStockLocations,
  itemLevels,
  readBasePrice,
  setStock,
  uploadImages,
  variantLinks,
  writeBasePrice,
  type GobitProduct,
  type GobitVariant,
  type InventoryLevel,
} from './catalog'

type TabType = 'details' | 'physical' | 'gallery' | 'variants' | 'showcase' | 'certifications' | 'i18n'

interface ShowcaseFeature {
  iconName: string
  title: string
  desc: string
}

interface ShowcaseSpec {
  label: string
  value: string
}

interface ShowcaseHighlight {
  title: string
  desc: string
  image: string
}

// gobit'te fiyat ve stok varyantın kendisinde değil, bağlı fiyat setinde ve
// envanter kaleminde durur; ürün okunurken her varyant için birlikte okunur.
interface VariantInfo {
  priceSetId: string | null
  price?: number
  itemId: string | null
  levels: InventoryLevel[]
}

interface ProductDetail {
  product: GobitProduct
  info: Record<string, VariantInfo>
}

async function loadProduct(productId: string): Promise<ProductDetail> {
  const product = await api.get<GobitProduct>(`/admin/v1/products/${productId}`)
  const entries = await Promise.all(
    (product.variants ?? []).map(async (v): Promise<[string, VariantInfo]> => {
      const links = await variantLinks(v.id).catch(() => ({ price_set_id: null, inventory_item_id: null }))
      const priceSetId = links.price_set_id ?? null
      const itemId = links.inventory_item_id ?? null
      const [price, levels] = await Promise.all([
        priceSetId ? readBasePrice(priceSetId).catch(() => undefined) : Promise.resolve(undefined),
        itemId ? itemLevels(itemId).catch(() => [] as InventoryLevel[]) : Promise.resolve([] as InventoryLevel[]),
      ])
      return [v.id, { priceSetId, price, itemId, levels }]
    })
  )
  return { product, info: Object.fromEntries(entries) }
}

function firstLevel(info: VariantInfo | undefined, targetLocationId?: string): InventoryLevel | undefined {
  const levels = info?.levels ?? []
  return targetLocationId
    ? levels.find((l) => l.location_id === targetLocationId) || levels[0]
    : levels[0]
}

/** Bu ekranın metadata'da okuyup yazdığı anahtarlar. */
interface EditableMetadata {
  critical_threshold?: number | string
  free_shipping?: boolean
  shipping_fee?: number | string
  i18n?: { en?: { title?: string; description?: string } }
  tagline?: string
  video_url?: string
  features?: ShowcaseFeature[]
  specs?: ShowcaseSpec[]
  highlights?: ShowcaseHighlight[]
}

const sellerIdOf = (p?: GobitProduct) => {
  const id = p?.metadata?.depremtek_seller_id
  return typeof id === 'string' && id ? id : null
}

export default function ProductEdit() {
  const { id: productId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  // Tab State
  const [activeTab, setActiveTab] = useState<TabType>('details')

  // Genel Detaylar Form State
  const [generalForm, setGeneralForm] = useState({
    title: '',
    handle: '',
    description: '',
    status: 'draft',
    thumbnail: '',
  })

  // İngilizce çeviri (metadata.i18n.en) — storefront EN dilinde bunları gösterir.
  const [i18nForm, setI18nForm] = useState({ en_title: '', en_description: '' })

  // Fiziksel Özellikler Form State
  const [physicalForm, setPhysicalForm] = useState({
    material: '',
    origin_country: '',
    weight: 0,
    length: 0,
    width: 0,
    height: 0,
    critical_threshold: 10,
    // Kargo (metadata): free_shipping = bu üründe kargo bedava; shipping_fee = ürün-bazlı kargo ücreti (₺).
    free_shipping: false,
    shipping_fee: 0,
  })

  // Galeri Resimleri State
  const [galleryImages, setGalleryImages] = useState<string[]>([])
  const [newGalleryUrl, setNewGalleryUrl] = useState('')
  const [isUploading, setIsUploading] = useState(false)

  // Showcase & Multimedya State (stored in metadata)
  const [showcaseForm, setShowcaseForm] = useState({
    tagline: '',
    video_url: '',
  })
  
  const [showcaseFeatures, setShowcaseFeatures] = useState<ShowcaseFeature[]>([])
  const [newFeature, setNewFeature] = useState<ShowcaseFeature>({ iconName: 'Shield', title: '', desc: '' })

  const [showcaseSpecs, setShowcaseSpecs] = useState<ShowcaseSpec[]>([])
  const [newSpec, setNewSpec] = useState<ShowcaseSpec>({ label: '', value: '' })

  const [showcaseHighlights, setShowcaseHighlights] = useState<ShowcaseHighlight[]>([])
  const [newHighlight, setNewHighlight] = useState<ShowcaseHighlight>({ title: '', desc: '', image: '' })

  // Variants drafts state
  const [variantDrafts, setVariantDrafts] = useState<Record<string, { price: string; stock: string; sku: string; barcode: string }>>({})
  const [deletingVariant, setDeletingVariant] = useState<GobitVariant | null>(null)

  // Load stock locations
  const { data: locations } = useQuery({
    queryKey: ['catalog-stock-locations'],
    queryFn: fetchStockLocations,
  })

  // Load product data
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['product', productId],
    queryFn: async () => {
      const response = await loadProduct(productId!)
      const p = response.product
      const metadata = (p.metadata ?? {}) as EditableMetadata
      // Initialize general form
      setGeneralForm({
        title: p.title || '',
        handle: p.handle || '',
        description: p.description || '',
        status: p.status || 'draft',
        thumbnail: p.thumbnail || '',
      })

      // Initialize physical form
      setPhysicalForm({
        material: p.material || '',
        origin_country: p.origin_country || '',
        weight: p.weight || 0,
        length: p.length || 0,
        width: p.width || 0,
        height: p.height || 0,
        critical_threshold: Number(metadata.critical_threshold) || 10,
        free_shipping: metadata.free_shipping === true,
        shipping_fee: Number(metadata.shipping_fee) || 0,
      })

      // Initialize EN translations (metadata.i18n.en)
      const en = metadata.i18n?.en || {}
      setI18nForm({ en_title: en.title || '', en_description: en.description || '' })

      // Initialize gallery images (rank sırasıyla)
      setGalleryImages([...(p.images ?? [])].sort((a, b) => a.rank - b.rank).map((img) => img.url))

      // Initialize showcase metadata
      setShowcaseForm({
        tagline: metadata.tagline || '',
        video_url: metadata.video_url || '',
      })
      setShowcaseFeatures(metadata.features || [])
      setShowcaseSpecs(metadata.specs || [])
      setShowcaseHighlights(metadata.highlights || [])
      setVariantDrafts({})
      return response
    },
    enabled: !!productId,
  })

  const product = data?.product
  const variantInfo = data?.info
  const variants = useMemo(() => product?.variants ?? [], [product])
  const productOptions = useMemo(() => product?.options ?? [], [product])
  // Tek-varyantlı ürünlerde gizli "Default" seçeneği olabilir; gerçek seçenek sayılmaz.
  const realOptions = useMemo(
    () => productOptions.filter((o) => o.title?.toLowerCase() !== 'default'),
    [productOptions]
  )

  const defaultLocationId = locations?.[0]?.id

  // Yeni varyant ekleme formu
  const [showAddVariant, setShowAddVariant] = useState(false)
  const [newVariant, setNewVariant] = useState<{
    optionValues: Record<string, string>
    price: string
    stock: string
    sku: string
    barcode: string
    manageInventory: boolean
  }>({ optionValues: {}, price: '', stock: '', sku: '', barcode: '', manageInventory: true })

  // Get drafts state for variants
  const getVariantDraft = (v: GobitVariant) => {
    const existing = variantDrafts[v.id]
    if (existing) return existing
    const info = variantInfo?.[v.id]
    const level = firstLevel(info, defaultLocationId)

    return {
      price: info?.price !== undefined ? String(toMajor(info.price)) : '',
      stock: level ? String(level.stocked_quantity) : '0',
      sku: v.sku || '',
      barcode: v.barcode || '',
    }
  }

  const setVariantDraft = (id: string, patch: Partial<{ price: string; stock: string; sku: string; barcode: string }>) => {
    setVariantDrafts((d) => ({
      ...d,
      [id]: {
        ...getVariantDraft(variants.find((v) => v.id === id)!),
        ...d[id],
        ...patch,
      },
    }))
  }

  const invalidateProduct = () => {
    queryClient.invalidateQueries({ queryKey: ['product', productId] })
    queryClient.invalidateQueries({ queryKey: ['products'] })
  }

  // Global details and showcase update mutation
  const updateProductMutation = useMutation({
    mutationFn: async () => {
      if (!product) return
      // 1. Metadata: gobit metadata'yı bütün olarak yazar, okunan değerle birleştir.
      const metadataPayload = {
        ...(product.metadata || {}),
        tagline: showcaseForm.tagline,
        video_url: showcaseForm.video_url,
        features: showcaseFeatures,
        specs: showcaseSpecs,
        highlights: showcaseHighlights,
        critical_threshold: Number(physicalForm.critical_threshold) || 10,
        // Kargo: free_shipping işaretliyse ücret yok sayılır. shipping_fee ₺ (TL) cinsinden saklanır.
        free_shipping: !!physicalForm.free_shipping,
        shipping_fee: physicalForm.free_shipping ? 0 : Number(physicalForm.shipping_fee) || 0,
        // İngilizce çeviri (storefront locale=en ise overlay eder). Boşsa alanlar
        // yine de yazılır; storefront boş başlığı yok sayıp tr'ye düşer.
        i18n: {
          ...((product.metadata?.i18n as Record<string, unknown>) || {}),
          en: {
            title: i18nForm.en_title.trim(),
            description: i18nForm.en_description.trim(),
          },
        },
      }

      // 2. Ürünün kendi alanları. Ölçüler gobit'te pozitif tam sayıdır; 0 gönderilmez.
      const positive = (n: number) => (Number(n) > 0 ? Math.round(Number(n)) : undefined)
      const statusChanged = generalForm.status !== product.status
      const sellerOwned = !!sellerIdOf(product)
      await api.patch(`/admin/v1/products/${productId}`, {
        title: generalForm.title,
        handle: generalForm.handle.trim() || undefined,
        description: generalForm.description,
        thumbnail: generalForm.thumbnail,
        material: physicalForm.material,
        origin_country: physicalForm.origin_country,
        weight: positive(physicalForm.weight),
        length: positive(physicalForm.length),
        width: positive(physicalForm.width),
        height: positive(physicalForm.height),
        metadata: metadataPayload,
        // Satıcı ürününün yayın durumu onay kuyruğundan değişir (aşağıda).
        ...(statusChanged && !sellerOwned ? { status: generalForm.status } : {}),
      })

      // 3. Galeri: gobit görselleri tek tek ekler/siler; sıra rank'tır.
      const current = product.images ?? []
      for (const img of current) {
        if (!galleryImages.includes(img.url)) {
          await api.delete(`/admin/v1/products/${productId}/images/${img.id}`)
        }
      }
      for (const [rank, url] of galleryImages.entries()) {
        const existing = current.find((img) => img.url === url)
        if (!existing) {
          await api.post(`/admin/v1/products/${productId}/images`, { url, rank })
        } else if (existing.rank !== rank) {
          await api.patch(`/admin/v1/products/${productId}/images/${existing.id}`, { rank })
        }
      }

      // 4. Satıcı ürünü: yayına alma / kaldırma pazaryeri onayından geçer (satıcıya bildirim gider).
      if (statusChanged && sellerOwned) {
        await api.post(`/admin/v1/marketplace/product-approvals/${productId}`, {
          action: generalForm.status === 'published' ? 'publish' : 'reject',
          ...(generalForm.status === 'published' ? {} : { reason: 'Ürün operatör tarafından yayından kaldırıldı.' }),
        })
      }
    },
    onSuccess: () => {
      notify('Ürün ayarları başarıyla kaydedildi.')
      invalidateProduct()
      queryClient.invalidateQueries({ queryKey: ['product-approvals'] })
    },
    onError: (e: Error) => {
      notify(e.message, 'error')
      invalidateProduct()
    },
  })

  // Variants update mutation
  const saveVariantMutation = useMutation({
    mutationFn: async (variant: GobitVariant) => {
      const draft = getVariantDraft(variant)
      const info = variantInfo?.[variant.id]
      const newPrice = parseFloat(draft.price)
      const newStock = parseInt(draft.stock, 10)
      const sku = draft.sku.trim()

      await api.patch(`/admin/v1/variants/${variant.id}`, {
        ...(sku ? { sku } : {}),
        barcode: draft.barcode.trim(),
      })

      if (!Number.isNaN(newPrice)) {
        await writeBasePrice(variant.id, info?.priceSetId, toMinor(newPrice))
      }

      if (variant.manage_inventory && !Number.isNaN(newStock) && defaultLocationId) {
        let itemId = info?.itemId ?? null
        if (!itemId) {
          if (!sku) throw new Error('Stok yazmak için önce bir SKU girin.')
          itemId = await createInventoryFor(variant.id, sku, variant.title)
        }
        const level = firstLevel(info, defaultLocationId)
        await setStock(itemId, level?.location_id ?? defaultLocationId, newStock)
      }
    },
    onSuccess: () => {
      notify('Varyant detayları ve envanter kaydedildi.')
      invalidateProduct()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  // Yeni varyant ekleme: gerekirse önce seçeneğe yeni değer ekler, sonra varyant
  // oluşturur, ardından fiyat setini ve stok seviyesini yazar.
  const addVariantMutation = useMutation({
    mutationFn: async () => {
      if (realOptions.length === 0) {
        throw new Error('Bu ürünün seçeneği yok (tek varyantlı). Varyant eklemek için ürünü seçenekli oluşturun.')
      }
      const optionMap: Record<string, string> = {}
      for (const o of realOptions) {
        const val = (newVariant.optionValues[o.title] ?? '').trim()
        if (!val) throw new Error(`"${o.title}" için bir değer girin/seçin.`)
        optionMap[o.title] = val
      }

      // Yeni (mevcut olmayan) seçenek değerlerini önce seçeneğe ekle.
      for (const o of realOptions) {
        const existing = (o.values ?? []).map((v) => v.value)
        const val = optionMap[o.title]
        if (!existing.includes(val)) {
          await api.patch(`/admin/v1/marketplace/products/${productId}/options/${o.id}`, {
            values: [...existing, val],
          })
        }
      }

      const price = parseFloat(newVariant.price)
      const newTitle = Object.values(optionMap).join(' / ') || 'Varyant'
      const sku =
        newVariant.sku.trim() ||
        (newVariant.manageInventory ? `DT-ADM-${Date.now().toString(36).toUpperCase()}` : '')
      const created = await api.post<GobitVariant>(`/admin/v1/products/${productId}/variants`, {
        title: newTitle,
        sku: sku || undefined,
        barcode: newVariant.barcode.trim() || undefined,
        manage_inventory: newVariant.manageInventory,
        options: optionMap,
      })

      if (!Number.isNaN(price)) await writeBasePrice(created.id, null, toMinor(price))

      // Stok: yeni varyanta envanter kalemi açıp seviye yaz.
      if (newVariant.manageInventory && sku) {
        const itemId = await createInventoryFor(created.id, sku, newTitle)
        const n = parseInt(newVariant.stock, 10)
        if (!Number.isNaN(n) && defaultLocationId) await setStock(itemId, defaultLocationId, n)
      }
    },
    onSuccess: () => {
      notify('Yeni varyant eklendi.')
      setShowAddVariant(false)
      setNewVariant({ optionValues: {}, price: '', stock: '', sku: '', barcode: '', manageInventory: true })
      invalidateProduct()
    },
    onError: (e: Error) => {
      notify(e.message, 'error')
      invalidateProduct()
    },
  })

  // Varyant silme (son varyant silinemez — ürün en az bir varyant ister).
  const deleteVariantMutation = useMutation({
    mutationFn: async (variantId: string) => {
      await api.delete(`/admin/v1/variants/${variantId}`)
    },
    onSuccess: () => {
      notify('Varyant silindi.')
      setDeletingVariant(null)
      invalidateProduct()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  // Gallery image actions
  const handleAddGalleryImage = () => {
    if (!newGalleryUrl) return
    if (galleryImages.includes(newGalleryUrl)) {
      notify('Bu resim zaten galeride ekli.', 'warning')
      return
    }
    setGalleryImages([...galleryImages, newGalleryUrl])
    setNewGalleryUrl('')
    notify('Resim galeri listesine eklendi (Kaydet butonuna basmayı unutmayın).')
  }

  const handleDeleteGalleryImage = (index: number) => {
    const updated = galleryImages.filter((_, idx) => idx !== index)
    setGalleryImages(updated)
    notify('Resim listeden kaldırıldı (Kaydet butonuna basmayı unutmayın).')
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    setIsUploading(true)
    try {
      const urls = await uploadImages(files)
      if (urls.length > 0) {
        setGalleryImages((prev) => [...prev, ...urls])
        notify(`${urls.length} adet görsel yüklendi. (Kaydet butonuna basmayı unutmayın)`)
      }
    } catch (err) {
      notify((err as Error).message || 'Görsel yüklenirken bir hata oluştu.', 'error')
    } finally {
      setIsUploading(false)
      e.target.value = ''
    }
  }

  // Showcase features actions
  const handleAddFeature = () => {
    if (!newFeature.title || !newFeature.desc) {
      notify('Lütfen özellik başlığını ve açıklamasını girin.', 'warning')
      return
    }
    setShowcaseFeatures([...showcaseFeatures, newFeature])
    setNewFeature({ iconName: 'Shield', title: '', desc: '' })
    notify('Özellik listeye eklendi (Kaydet butonuna basmayı unutmayın).')
  }

  const handleDeleteFeature = (idx: number) => {
    const updated = showcaseFeatures.filter((_, i) => i !== idx)
    setShowcaseFeatures(updated)
  }

  // Showcase Specs actions
  const handleAddSpec = () => {
    if (!newSpec.label || !newSpec.value) {
      notify('Lütfen özellik adı ve değerini girin.', 'warning')
      return
    }
    setShowcaseSpecs([...showcaseSpecs, newSpec])
    setNewSpec({ label: '', value: '' })
  }

  const handleDeleteSpec = (idx: number) => {
    const updated = showcaseSpecs.filter((_, i) => i !== idx)
    setShowcaseSpecs(updated)
  }

  // Showcase highlights actions
  const handleAddHighlight = () => {
    if (!newHighlight.title || !newHighlight.desc || !newHighlight.image) {
      notify('Lütfen başlık, açıklama ve resim URL girin.', 'warning')
      return
    }
    setShowcaseHighlights([...showcaseHighlights, newHighlight])
    setNewHighlight({ title: '', desc: '', image: '' })
  }

  const handleDeleteHighlight = (idx: number) => {
    const updated = showcaseHighlights.filter((_, i) => i !== idx)
    setShowcaseHighlights(updated)
  }

  const formattedDate = product?.created_at
    ? new Date(product.created_at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
    : '-'

  return (
    <>
      <Header
        title="Ürün Detayları ve Gelişmiş Ayarlar"
        subtitle={product?.title || 'Yükleniyor...'}
        actions={
          <button className="btn btn--secondary" onClick={() => navigate('/products')}>
            <ArrowLeft size={16} /> Geri Dön
          </button>
        }
      />

      <div style={{ padding: '24px' }} className="animate-fadeIn">
        {isLoading ? (
          <LoadingState label="Ürün özellikleri yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1.45fr 0.55fr', gap: '24px', alignItems: 'flex-start' }}>
            
            {/* Left Column: Form Settings and Tabs */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              
              {/* Scrollable Tabs Bar */}
              <div className="tabs-navigation" style={{ marginBottom: 4, overflowX: 'auto', whiteSpace: 'nowrap' }}>
                <button
                  className={`tabs-navigation__btn ${activeTab === 'details' ? 'active' : ''}`}
                  onClick={() => setActiveTab('details')}
                >
                  <Settings size={15} /> Genel Bilgiler
                </button>
                <button
                  className={`tabs-navigation__btn ${activeTab === 'physical' ? 'active' : ''}`}
                  onClick={() => setActiveTab('physical')}
                >
                  <Compass size={15} /> Fiziksel & Nitelik
                </button>
                <button
                  className={`tabs-navigation__btn ${activeTab === 'gallery' ? 'active' : ''}`}
                  onClick={() => setActiveTab('gallery')}
                >
                  <ImageIcon size={15} /> Ürün Galerisi ({galleryImages.length})
                </button>
                <button
                  className={`tabs-navigation__btn ${activeTab === 'variants' ? 'active' : ''}`}
                  onClick={() => setActiveTab('variants')}
                >
                  <Barcode size={15} /> Fiyat, SKU & Stok
                </button>
                <button
                  className={`tabs-navigation__btn ${activeTab === 'showcase' ? 'active' : ''}`}
                  onClick={() => setActiveTab('showcase')}
                >
                  <Sparkles size={15} /> Showcase & Vitrin
                </button>
                <button
                  className={`tabs-navigation__btn ${activeTab === 'certifications' ? 'active' : ''}`}
                  onClick={() => setActiveTab('certifications')}
                >
                  <ShieldCheck size={15} /> Sertifikalar
                </button>
                <button
                  className={`tabs-navigation__btn ${activeTab === 'i18n' ? 'active' : ''}`}
                  onClick={() => setActiveTab('i18n')}
                >
                  <Globe size={15} /> İngilizce (EN)
                </button>
              </div>

              {/* Tab: İngilizce çeviri (metadata.i18n.en) */}
              {activeTab === 'i18n' && (
                <div className="card animate-fadeIn" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Globe size={18} /> İngilizce İçerik
                  </h3>
                  <p className="muted" style={{ fontSize: '0.85rem', marginTop: -6 }}>
                    Site İngilizce'ye geçtiğinde bu alanlar gösterilir. Boş bırakılırsa Türkçe metin kullanılır.
                  </p>
                  <div className="field">
                    <label className="field__label">Başlık (EN)</label>
                    <input
                      type="text"
                      placeholder={generalForm.title || 'English title'}
                      value={i18nForm.en_title}
                      onChange={(e) => setI18nForm({ ...i18nForm, en_title: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field__label">Açıklama (EN)</label>
                    <textarea
                      rows={8}
                      placeholder="English description"
                      value={i18nForm.en_description}
                      onChange={(e) => setI18nForm({ ...i18nForm, en_description: e.target.value })}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-primary)', paddingTop: 14 }}>
                    <button className="btn btn--primary" disabled={updateProductMutation.isPending} onClick={() => updateProductMutation.mutate()}>
                      {updateProductMutation.isPending ? <Spinner size={14} /> : <Save size={15} />} Kaydet
                    </button>
                  </div>
                </div>
              )}

              {/* Tab: Sertifikalar (admin doğrulama) */}
              {activeTab === 'certifications' && (
                <div className="card animate-fadeIn" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ShieldCheck size={18} /> Sertifikalar & Belgeler
                  </h3>
                  <CertificationsManager productId={productId} />
                </div>
              )}

              {/* Tab 1: General Details Form */}
              {activeTab === 'details' && (
                <div className="card animate-fadeIn" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                    Genel Detaylar
                  </h3>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                    <div className="field">
                      <label className="field__label">Ürün Adı</label>
                      <input
                        type="text"
                        value={generalForm.title}
                        onChange={(e) => setGeneralForm({ ...generalForm, title: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label className="field__label">URL Uzantısı (Handle)</label>
                      <input
                        type="text"
                        value={generalForm.handle}
                        onChange={(e) => setGeneralForm({ ...generalForm, handle: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label className="field__label">Durum (Status)</label>
                    <select
                      value={generalForm.status}
                      onChange={(e) => setGeneralForm({ ...generalForm, status: e.target.value })}
                    >
                      <option value="published">Aktif (Yayında)</option>
                      <option value="draft">Pasif (Taslak)</option>
                    </select>
                  </div>

                  <div className="field">
                    <label className="field__label">Küçük Görsel URL (Thumbnail)</label>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <input
                        type="text"
                        placeholder="https://..."
                        value={generalForm.thumbnail}
                        onChange={(e) => setGeneralForm({ ...generalForm, thumbnail: e.target.value })}
                        style={{ flex: 1 }}
                      />
                      <div style={{ position: 'relative', overflow: 'hidden' }}>
                        <button className="btn btn--secondary" type="button" style={{ height: 38, whiteSpace: 'nowrap' }} disabled={isUploading}>
                          <Upload size={14} /> {isUploading ? 'Yükleniyor...' : 'Dosya Yükle'}
                        </button>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={async (e) => {
                            const files = e.target.files
                            if (!files || files.length === 0) return
                            setIsUploading(true)
                            try {
                              const [url] = await uploadImages([files[0]])
                              if (url) {
                                setGeneralForm({ ...generalForm, thumbnail: url })
                                notify('Ana görsel yüklendi.')
                              }
                            } catch (err) {
                              notify((err as Error).message || 'Görsel yüklenirken bir hata oluştu.', 'error')
                            } finally {
                              setIsUploading(false)
                              e.target.value = ''
                            }
                          }}
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            opacity: 0,
                            cursor: 'pointer',
                            width: '100%',
                            height: '100%'
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="field">
                    <label className="field__label">Açıklama (Description)</label>
                    <textarea
                      rows={8}
                      value={generalForm.description}
                      onChange={(e) => setGeneralForm({ ...generalForm, description: e.target.value })}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-primary)', paddingTop: 14 }}>
                    <button
                      className="btn btn--primary"
                      disabled={updateProductMutation.isPending}
                      onClick={() => updateProductMutation.mutate()}
                    >
                      {updateProductMutation.isPending ? <Spinner size={14} /> : <Save size={15} />} Bilgileri Kaydet
                    </button>
                  </div>
                </div>
              )}

              {/* Tab 2: Physical & Technical Specs */}
              {activeTab === 'physical' && (
                <div className="card animate-fadeIn" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                    Fiziksel Özellikler ve Nitelikler
                  </h3>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                    <div className="field">
                      <label className="field__label">Kullanılan Malzeme (Material)</label>
                      <input
                        type="text"
                        placeholder="Örn: 1000D Oxford Kumaş, Metal"
                        value={physicalForm.material}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, material: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label className="field__label">Üretim Ülkesi (Origin Country)</label>
                      <input
                        type="text"
                        placeholder="Örn: TR"
                        value={physicalForm.origin_country}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, origin_country: e.target.value })}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                    <div className="field">
                      <label className="field__label">Ağırlık (Gram)</label>
                      <input
                        type="number"
                        min="0"
                        value={physicalForm.weight}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, weight: parseInt(e.target.value, 10) || 0 })}
                      />
                    </div>
                    <div className="field">
                      <label className="field__label">Uzunluk (cm)</label>
                      <input
                        type="number"
                        min="0"
                        value={physicalForm.length}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, length: parseInt(e.target.value, 10) || 0 })}
                      />
                    </div>
                    <div className="field">
                      <label className="field__label">Genişlik (cm)</label>
                      <input
                        type="number"
                        min="0"
                        value={physicalForm.width}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, width: parseInt(e.target.value, 10) || 0 })}
                      />
                    </div>
                    <div className="field">
                      <label className="field__label">Yükseklik (cm)</label>
                      <input
                        type="number"
                        min="0"
                        value={physicalForm.height}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, height: parseInt(e.target.value, 10) || 0 })}
                      />
                    </div>
                  </div>

                  <div className="field" style={{ maxWidth: '48%', marginTop: 8 }}>
                    <label className="field__label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-warning, #f59e0b)', fontWeight: 600 }}>
                      <AlertTriangle size={15} /> Kritik Stok Alarm Eşiği
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={physicalForm.critical_threshold}
                      onChange={(e) => setPhysicalForm({ ...physicalForm, critical_threshold: parseInt(e.target.value, 10) || 0 })}
                    />
                    <span className="muted" style={{ fontSize: '0.75rem', marginTop: 4, display: 'block' }}>
                      Ürünün toplam stoku bu limitin altına indiğinde katalogda ve panellerde görsel uyarı işareti gösterilir.
                    </span>
                  </div>

                  {/* Kargo (ürün bazlı) */}
                  <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-primary)' }}>
                    <label className="field__label" style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, marginBottom: 8 }}>
                      <Truck size={15} /> Kargo
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: 10 }}>
                      <input
                        type="checkbox"
                        checked={physicalForm.free_shipping}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, free_shipping: e.target.checked })}
                        style={{ width: 16, height: 16 }}
                      />
                      <span style={{ fontWeight: 500 }}>Bu üründe kargo ücretsiz</span>
                    </label>

                    <div className="field" style={{ maxWidth: '48%' }}>
                      <label className="field__label">Kargo Ücreti (₺)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={physicalForm.free_shipping}
                        value={physicalForm.free_shipping ? 0 : physicalForm.shipping_fee}
                        onChange={(e) => setPhysicalForm({ ...physicalForm, shipping_fee: parseFloat(e.target.value) || 0 })}
                      />
                      <span className="muted" style={{ fontSize: '0.75rem', marginTop: 4, display: 'block' }}>
                        Bu ürünün kargo ücreti. Sepette birden çok ürün varsa <strong>en yüksek</strong> kargo ücreti uygulanır;
                        ücretsiz işaretli ürünler 0 sayılır. Boş/0 bırakılırsa varsayılan kargo ücreti geçerli olur.
                        Sepet tutarı ücretsiz kargo eşiğini aşarsa kargo yine bedava olur.
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-primary)', paddingTop: 14, marginTop: 14 }}>
                    <button
                      className="btn btn--primary"
                      disabled={updateProductMutation.isPending}
                      onClick={() => updateProductMutation.mutate()}
                    >
                      {updateProductMutation.isPending ? <Spinner size={14} /> : <Save size={15} />} Özellikleri Kaydet
                    </button>
                  </div>
                </div>
              )}

              {/* Tab 3: Gallery Management */}
              {activeTab === 'gallery' && (
                <div className="card animate-fadeIn" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                    Çoklu Ürün Görselleri (Vitrin Galerisi)
                  </h3>

                  {/* File Upload & URL Addition Zone */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 12 }}>
                    {/* Drag and Drop / Select Card */}
                    <div style={{
                      border: '2px dashed var(--border-primary)',
                      borderRadius: 'var(--radius-md)',
                      padding: '24px 16px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 10,
                      background: 'var(--bg-tertiary)',
                      cursor: 'pointer',
                      position: 'relative',
                      minHeight: 120,
                      transition: 'border-color 0.2s'
                    }}>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={handleFileUpload}
                        disabled={isUploading}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: '100%',
                          opacity: 0,
                          cursor: 'pointer'
                        }}
                      />
                      {isUploading ? (
                        <>
                          <Spinner size={24} />
                          <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            Görseller yükleniyor...
                          </div>
                        </>
                      ) : (
                        <>
                          <Upload size={24} style={{ color: 'var(--text-secondary)' }} />
                          <div style={{ textAlign: 'center' }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                              Bilgisayardan Görsel Seç
                            </div>
                            <div className="muted" style={{ fontSize: '0.74rem', marginTop: 4 }}>
                              Birden fazla dosya seçebilirsiniz.
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* URL Input Card */}
                    <div style={{
                      border: '1px solid var(--border-primary)',
                      borderRadius: 'var(--radius-md)',
                      padding: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: 12,
                      background: 'var(--bg-secondary)'
                    }}>
                      <div className="field" style={{ margin: 0 }}>
                        <label className="field__label" style={{ fontWeight: 600 }}>Görsel URL Adresi ile Ekle</label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            type="text"
                            placeholder="https://images.unsplash.com/..."
                            value={newGalleryUrl}
                            onChange={(e) => setNewGalleryUrl(e.target.value)}
                            style={{ flex: 1 }}
                          />
                          <button className="btn btn--primary" onClick={handleAddGalleryImage} style={{ height: 38, whiteSpace: 'nowrap' }}>
                            <Plus size={15} /> URL Ekle
                          </button>
                        </div>
                      </div>
                      <span className="muted" style={{ fontSize: '0.74rem' }}>
                        Alternatif olarak, internetteki hazır görsel linklerini doğrudan yapıştırarak ekleyebilirsiniz.
                      </span>
                    </div>
                  </div>

                  <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Aktif Galeri Resimleri ({galleryImages.length})</div>
                  {galleryImages.length === 0 ? (
                    <div className="muted" style={{ padding: 20, textAlign: 'center', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)' }}>
                      Galeride hiç detay resmi yok. Ana thumbnail harici resimleri buradan ekleyebilirsiniz.
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                      {galleryImages.map((url, idx) => (
                        <div key={idx} className="card" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 8, position: 'relative' }}>
                          <img
                            src={toReachableImageUrl(url)}
                            alt="Gallery preview"
                            style={{ width: '100%', height: 100, objectFit: 'cover', borderRadius: 'var(--radius-sm)' }}
                          />
                          <button
                            className="btn btn--danger btn--sm"
                            style={{ padding: '4px 8px', fontSize: '0.74rem' }}
                            onClick={() => handleDeleteGalleryImage(idx)}
                          >
                            <Trash2 size={12} /> Kaldır
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-primary)', paddingTop: 14, marginTop: 10 }}>
                    <button
                      className="btn btn--primary"
                      disabled={updateProductMutation.isPending}
                      onClick={() => updateProductMutation.mutate()}
                    >
                      {updateProductMutation.isPending ? <Spinner size={14} /> : <Save size={15} />} Değişiklikleri Kaydet
                    </button>
                  </div>
                </div>
              )}

              {/* Tab 4: Pricing & Variants Matrix */}
              {activeTab === 'variants' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {variants.map((v) => {
                    const draft = getVariantDraft(v)
                    const saving = saveVariantMutation.isPending && saveVariantMutation.variables?.id === v.id
                    return (
                      <div key={v.id} className="card animate-fadeIn">
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', borderBottom: '1px solid var(--border-primary)', paddingBottom: 10, marginBottom: 16, display: 'flex', justifyContent: 'space-between' }}>
                          <span>{v.title || 'Standart Varyant'}</span>
                          <span className="muted" style={{ fontSize: '0.75rem' }}>ID: {v.id}</span>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}>
                          <div className="field">
                            <label className="field__label">Fiyat (TRY)</label>
                            <input
                              type="number"
                              step="0.01"
                              value={draft.price}
                              onChange={(e) => setVariantDraft(v.id, { price: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label className="field__label">Envanter (Stok)</label>
                            <input
                              type="number"
                              value={v.manage_inventory ? draft.stock : ''}
                              disabled={!v.manage_inventory}
                              placeholder={v.manage_inventory ? '' : 'Sınırsız'}
                              onChange={(e) => setVariantDraft(v.id, { stock: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label className="field__label">Stok Kodu (SKU)</label>
                            <input
                              type="text"
                              value={draft.sku}
                              onChange={(e) => setVariantDraft(v.id, { sku: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label className="field__label">Barkod (EAN/UPC)</label>
                            <input
                              type="text"
                              value={draft.barcode}
                              onChange={(e) => setVariantDraft(v.id, { barcode: e.target.value })}
                            />
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-primary)', paddingTop: 14 }}>
                          <button
                            className="btn btn--danger"
                            disabled={variants.length <= 1 || deleteVariantMutation.isPending}
                            title={variants.length <= 1 ? 'Son varyant silinemez' : 'Bu varyantı sil'}
                            onClick={() => {
                              if (variants.length <= 1) {
                                notify('Ürünün en az bir varyantı olmalı; son varyant silinemez.', 'warning')
                                return
                              }
                              setDeletingVariant(v)
                            }}
                          >
                            <Trash2 size={15} /> Sil
                          </button>
                          <button
                            className="btn btn--primary"
                            disabled={saving}
                            onClick={() => saveVariantMutation.mutate(v)}
                          >
                            {saving ? <Spinner size={14} /> : <Barcode size={15} />} Değerleri Kaydet
                          </button>
                        </div>
                      </div>
                    )
                  })}

                  {/* Yeni varyant ekleme */}
                  {realOptions.length === 0 ? (
                    <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AlertTriangle size={16} style={{ color: 'var(--text-tertiary)' }} />
                      <span className="muted" style={{ fontSize: '0.85rem' }}>
                        Bu ürün tek varyantlı (seçeneği yok). Beden/Renk gibi varyantlar için ürünü
                        "Yeni Ürün" akışından seçenekli oluşturun.
                      </span>
                    </div>
                  ) : !showAddVariant ? (
                    <button className="btn btn--secondary" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAddVariant(true)}>
                      <Plus size={15} /> Yeni Varyant Ekle
                    </button>
                  ) : (
                    <div className="card animate-fadeIn" style={{ display: 'flex', flexDirection: 'column', gap: 14, border: '1px solid var(--accent-primary)' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem', borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                        Yeni Varyant
                      </div>

                      {/* Seçenek değerleri */}
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(realOptions.length, 3)}, 1fr)`, gap: 12 }}>
                        {realOptions.map((o) => {
                          const existing = (o.values ?? []).map((x) => x.value)
                          const current = newVariant.optionValues[o.title] ?? ''
                          const isNew = current !== '' && !existing.includes(current)
                          return (
                            <div className="field" key={o.id}>
                              <label className="field__label">{o.title}</label>
                              <select
                                value={isNew ? '__new__' : current}
                                onChange={(e) => {
                                  const val = e.target.value === '__new__' ? '' : e.target.value
                                  setNewVariant((nv) => ({ ...nv, optionValues: { ...nv.optionValues, [o.title]: val } }))
                                }}
                              >
                                <option value="">Seçin...</option>
                                {existing.map((val) => (
                                  <option key={val} value={val}>
                                    {val}
                                  </option>
                                ))}
                                <option value="__new__">+ Yeni değer gir...</option>
                              </select>
                              {(isNew || current === '') && existing.length >= 0 && (
                                <input
                                  type="text"
                                  style={{ marginTop: 6 }}
                                  placeholder={`Yeni ${o.title} değeri`}
                                  value={isNew ? current : ''}
                                  onChange={(e) =>
                                    setNewVariant((nv) => ({ ...nv, optionValues: { ...nv.optionValues, [o.title]: e.target.value } }))
                                  }
                                />
                              )}
                            </div>
                          )
                        })}
                      </div>

                      {/* Fiyat / stok / sku / barkod */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                        <div className="field">
                          <label className="field__label">Fiyat (TRY)</label>
                          <input type="number" step="0.01" value={newVariant.price} onChange={(e) => setNewVariant({ ...newVariant, price: e.target.value })} />
                        </div>
                        <div className="field">
                          <label className="field__label">Stok</label>
                          <input
                            type="number"
                            value={newVariant.manageInventory ? newVariant.stock : ''}
                            disabled={!newVariant.manageInventory}
                            placeholder={newVariant.manageInventory ? '' : 'Sınırsız'}
                            onChange={(e) => setNewVariant({ ...newVariant, stock: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label className="field__label">SKU</label>
                          <input type="text" value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} />
                        </div>
                        <div className="field">
                          <label className="field__label">Barkod</label>
                          <input type="text" value={newVariant.barcode} onChange={(e) => setNewVariant({ ...newVariant, barcode: e.target.value })} />
                        </div>
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem' }}>
                        <input type="checkbox" checked={newVariant.manageInventory} onChange={(e) => setNewVariant({ ...newVariant, manageInventory: e.target.checked })} />
                        Stok takibi yapılsın
                      </label>

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, borderTop: '1px solid var(--border-primary)', paddingTop: 14 }}>
                        <button
                          className="btn btn--secondary"
                          onClick={() => {
                            setShowAddVariant(false)
                            setNewVariant({ optionValues: {}, price: '', stock: '', sku: '', barcode: '', manageInventory: true })
                          }}
                        >
                          İptal
                        </button>
                        <button className="btn btn--primary" disabled={addVariantMutation.isPending} onClick={() => addVariantMutation.mutate()}>
                          {addVariantMutation.isPending ? <Spinner size={14} /> : <Plus size={15} />} Varyantı Ekle
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 5: Showcase & Video Presentation */}
              {activeTab === 'showcase' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} className="animate-fadeIn">
                  
                  {/* General Showcase Info */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                      Multimedya ve Vitrin Tanıtımı
                    </h3>
                    
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <div className="field">
                        <label className="field__label">Slogan (Tagline)</label>
                        <input
                          type="text"
                          placeholder="Örn: 72 SAAT BOYUNCA YAŞAM DESTEĞİ"
                          value={showcaseForm.tagline}
                          onChange={(e) => setShowcaseForm({ ...showcaseForm, tagline: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label className="field__label">Kullanım Videosu Embed URL (YouTube)</label>
                        <input
                          type="text"
                          placeholder="https://www.youtube.com/embed/Yt7aUepwF4w"
                          value={showcaseForm.video_url}
                          onChange={(e) => setShowcaseForm({ ...showcaseForm, video_url: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Showcase Features list */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                      İkonlu Özellik Maddeleri (Showcase Features)
                    </h3>

                    <div style={{ display: 'grid', gridTemplateColumns: '0.6fr 1.4fr 1.5fr 0.5fr', gap: 10, alignItems: 'flex-end' }}>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">İkon Tipi</label>
                        <select
                          value={newFeature.iconName}
                          onChange={(e) => setNewFeature({ ...newFeature, iconName: e.target.value })}
                        >
                          <option value="Shield">Kalkan (Shield)</option>
                          <option value="Activity">Medikal (Activity)</option>
                          <option value="Flame">Ateş/Termal (Flame)</option>
                          <option value="BatteryCharging">Pil/Enerji (Battery)</option>
                          <option value="Sun">Güneş (Sun)</option>
                          <option value="Droplets">Su/Sıvı (Droplets)</option>
                        </select>
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Özellik Başlığı</label>
                        <input
                          type="text"
                          placeholder="Askeri Çanta"
                          value={newFeature.title}
                          onChange={(e) => setNewFeature({ ...newFeature, title: e.target.value })}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Kısa Açıklama</label>
                        <input
                          type="text"
                          placeholder="Su geçirmez Oxford Cordura naylon kumaş"
                          value={newFeature.desc}
                          onChange={(e) => setNewFeature({ ...newFeature, desc: e.target.value })}
                        />
                      </div>
                      <button className="btn btn--primary" onClick={handleAddFeature} style={{ height: 38 }}>
                        <Plus size={15} /> Ekle
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                      {showcaseFeatures.map((feat, idx) => (
                        <div key={idx} className="card" style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-tertiary)' }}>
                          <div>
                            <strong>[{feat.iconName}] {feat.title}</strong>
                            <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>{feat.desc}</p>
                          </div>
                          <button className="btn btn--ghost btn--icon text-danger" onClick={() => handleDeleteFeature(idx)}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Technical specs table */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                      Teknik Detay Tablosu (Key-Value)
                    </h3>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.4fr', gap: 10, alignItems: 'flex-end' }}>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Özellik Adı (Label)</label>
                        <input
                          type="text"
                          placeholder="Örn: Kişi Kapasitesi"
                          value={newSpec.label}
                          onChange={(e) => setNewSpec({ ...newSpec, label: e.target.value })}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Değeri (Value)</label>
                        <input
                          type="text"
                          placeholder="Örn: 4 Kişilik"
                          value={newSpec.value}
                          onChange={(e) => setNewSpec({ ...newSpec, value: e.target.value })}
                        />
                      </div>
                      <button className="btn btn--primary" onClick={handleAddSpec} style={{ height: 38 }}>
                        <Plus size={15} /> Ekle
                      </button>
                    </div>

                    <div className="table-container" style={{ marginTop: 10 }}>
                      <table>
                        <thead>
                          <tr>
                            <th>Özellik</th>
                            <th>Değer</th>
                            <th style={{ textAlign: 'right' }}>İşlem</th>
                          </tr>
                        </thead>
                        <tbody>
                          {showcaseSpecs.map((spec, idx) => (
                            <tr key={idx}>
                              <td><strong>{spec.label}</strong></td>
                              <td>{spec.value}</td>
                              <td style={{ textAlign: 'right' }}>
                                <button className="btn btn--ghost btn--icon text-danger" onClick={() => handleDeleteSpec(idx)}>
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Highlight slides with large images */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700, borderBottom: '1px solid var(--border-primary)', paddingBottom: 10 }}>
                      Detaylı Tanıtım Slaytları (Highlights)
                    </h3>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1.2fr 0.4fr', gap: 10, alignItems: 'flex-end' }}>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Başlık</label>
                        <input
                          type="text"
                          placeholder="Örn: Acil Gıdalar"
                          value={newHighlight.title}
                          onChange={(e) => setNewHighlight({ ...newHighlight, title: e.target.value })}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Geniş Açıklama</label>
                        <input
                          type="text"
                          placeholder="TÜBİTAK onaylı uzun ömürlü yiyecekler"
                          value={newHighlight.desc}
                          onChange={(e) => setNewHighlight({ ...newHighlight, desc: e.target.value })}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field__label">Görsel URL</label>
                        <input
                          type="text"
                          placeholder="https://images.unsplash.com/..."
                          value={newHighlight.image}
                          onChange={(e) => setNewHighlight({ ...newHighlight, image: e.target.value })}
                        />
                      </div>
                      <button className="btn btn--primary" onClick={handleAddHighlight} style={{ height: 38 }}>
                        <Plus size={15} /> Ekle
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                      {showcaseHighlights.map((hl, idx) => (
                        <div key={idx} className="card" style={{ padding: 12, display: 'flex', gap: 12, background: 'var(--bg-tertiary)' }}>
                          <img src={toReachableImageUrl(hl.image)} alt={hl.title} style={{ width: 80, height: 60, objectFit: 'cover', borderRadius: 'var(--radius-sm)' }} />
                          <div style={{ flex: 1 }}>
                            <strong>{hl.title}</strong>
                            <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>{hl.desc}</p>
                          </div>
                          <button className="btn btn--ghost btn--icon text-danger" onClick={() => handleDeleteHighlight(idx)}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Global Save Button for Showcase & Details */}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-primary)', paddingTop: 14 }}>
                    <button
                      className="btn btn--primary"
                      disabled={updateProductMutation.isPending}
                      onClick={() => updateProductMutation.mutate()}
                    >
                      {updateProductMutation.isPending ? <Spinner size={14} /> : <Save size={15} />} Tüm Showcase Bilgilerini Kaydet
                    </button>
                  </div>

                </div>
              )}

            </div>

            {/* Right Column: Live Card Preview & Quick Specs */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              
              {/* Live Preview Card */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h4 style={{ fontWeight: 700, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                  <Eye size={15} /> Vitrin Kart Önizleme
                </h4>
                {generalForm.thumbnail ? (
                  <img
                    src={toReachableImageUrl(generalForm.thumbnail)}
                    alt={generalForm.title}
                    style={{ width: '100%', height: 160, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-primary)' }}
                  />
                ) : (
                  <div style={{ width: '100%', height: 160, background: 'var(--bg-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-sm)' }}>
                    Görsel yok
                  </div>
                )}
                <div>
                  {showcaseForm.tagline && (
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--accent-danger)', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 2 }}>
                      {showcaseForm.tagline}
                    </span>
                  )}
                  <h3 style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: 6, color: 'var(--text-primary)' }}>
                    {generalForm.title || 'İsimsiz Ürün'}
                  </h3>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', marginBottom: 12, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {generalForm.description || 'Açıklama girilmemiş.'}
                  </p>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Badge status={productStatus(generalForm.status)} />
                    {physicalForm.weight > 0 && (
                      <span className="badge badge--info">{physicalForm.weight} gr</span>
                    )}
                    {physicalForm.material && (
                      <span className="badge badge--neutral" style={{ fontSize: '0.74rem' }}>{physicalForm.material}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* System Info & Logistics Specs */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <h4 style={{ fontWeight: 700, fontSize: '0.9rem', borderBottom: '1px solid var(--border-primary)', paddingBottom: 8 }}>
                  Sistem & Boyut Bilgisi
                </h4>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', fontSize: '0.82rem', justifyContent: 'space-between' }}>
                    <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Calendar size={13} /> Kayıt Tarihi</span>
                    <strong>{formattedDate}</strong>
                  </div>
                  
                  <div style={{ display: 'flex', fontSize: '0.82rem', justifyContent: 'space-between' }}>
                    <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Layers size={13} /> Varyantlar</span>
                    <strong>{variants.length} Varyant</strong>
                  </div>

                  <div style={{ display: 'flex', fontSize: '0.82rem', justifyContent: 'space-between' }}>
                    <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Compass size={13} /> Boyutlar (ExBxY)</span>
                    <strong>
                      {physicalForm.length && physicalForm.width && physicalForm.height
                        ? `${physicalForm.length} x ${physicalForm.width} x ${physicalForm.height} cm`
                        : 'Belirtilmemiş'}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', fontSize: '0.82rem', justifyContent: 'space-between' }}>
                    <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Globe size={13} /> Menşei Ülke</span>
                    <strong>{physicalForm.origin_country || 'Belirtilmemiş'}</strong>
                  </div>
                </div>
              </div>

              {/* Teslim şekli: kargo ya da mağazanın kendi aracı (ayrı uçla kaydedilir) */}
              {productId && <DeliveryModeCard productId={productId} />}
            </div>
          </div>
        )}
      </div>

      {deletingVariant && (
        <ConfirmDialog
          title="Varyantı sil"
          message={`"${deletingVariant.title || 'Varyant'}" silinsin mi? Bu işlem geri alınamaz.`}
          confirmLabel="Sil"
          danger
          loading={deleteVariantMutation.isPending}
          onConfirm={() => deleteVariantMutation.mutate(deletingVariant.id)}
          onCancel={() => setDeletingVariant(null)}
        />
      )}
    </>
  )
}
