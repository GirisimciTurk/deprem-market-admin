import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Cookie, Megaphone, Menu, Store, RefreshCw } from 'lucide-react'
import Header from '../../components/layout/Header'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import type { Announcement, CookieConsent, NavLink, StoreDetails, StorefrontSetting } from './settings-types'
import { StoreTab, NavTab, AnnouncementTab, CookieTab } from './settings-tabs'
import SettingsPreview from './settings-preview'
import './Settings.css'

// Vitrin ayarları gobit dtm'nin anahtar → değer deposunda durur. Vitrinin
// okuyabildiği anahtarlar beyaz listededir: announcement, cookie-consent, menu,
// store. Mağaza bilgileri `store`, navigasyon `menu` anahtarına yazılır; eski
// adlarla (store-details, nav-links) kaydedilmiş değer varsa yalnız okunur.
const KEY = {
  store: 'store',
  nav: 'menu',
  announcement: 'announcement',
  cookie: 'cookie-consent',
} as const
const LEGACY_KEY: Record<string, string> = { 'store-details': KEY.store, 'nav-links': KEY.nav }

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export default function SettingsPage() {
  const { notify } = useToast()
  const [activeTab, setActiveTab] = useState<'store' | 'nav' | 'announcement' | 'cookie'>('store')
  const [saving, setSaving] = useState(false)

  // Local Form States
  const [storeDetails, setStoreDetails] = useState<StoreDetails>({
    storeName: 'depremtek.com',
    email: 'bilgi@depremtek.com',
    phone: '0850 241 70 00',
    address: 'Halkalı Merkez Mah. Fatih Cad. No:112/2 Küçükçekmece / İstanbul'
  })

  const [navLinks, setNavLinks] = useState<NavLink[]>([
    { label: 'Ana Sayfa', url: '/' },
    { label: 'Ürünler', url: '/products' }
  ])

  const [announcement, setAnnouncement] = useState<Announcement>({
    enabled: true,
    message: "Deprem hazırlığınız için doğru ürünler depremtek.com'da",
    backgroundColor: '#F08C1A',
    textColor: '#ffffff'
  })

  const [cookieConsent, setCookieConsent] = useState<CookieConsent>({
    enabled: true,
    title: 'Çerez Tercihleri',
    message: 'Sitemizde yalnızca çalışması için zorunlu çerezler ile onayınıza bağlı analitik çerezler (Google Analytics ve kendi ziyaret istatistiklerimiz) kullanılır; reklam/pazarlama çerezi kullanılmaz. Tercihinizi sayfa altındaki "Çerez tercihleri" bağlantısından değiştirebilirsiniz.',
    acceptLabel: 'Kabul Et',
    declineLabel: 'Reddet'
  })

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['storefront-settings'],
    queryFn: () => api.get<StorefrontSetting[]>('/admin/v1/marketplace/storefront-settings'),
  })

  // Populating states when data is fetched
  useEffect(() => {
    if (!Array.isArray(data)) return
    // Eski adlı kayıtlar önce, güncel adlılar sonra uygulanır: ikisi de varsa güncel kazanır.
    const ordered = [...data].sort((a, b) => Number(!(a.key in LEGACY_KEY)) - Number(!(b.key in LEGACY_KEY)))
    ordered.forEach((setting) => {
      const key = LEGACY_KEY[setting.key] ?? setting.key
      const value = setting.value
      if (key === KEY.store && isObject(value)) {
        setStoreDetails((prev) => ({ ...prev, ...(value as Partial<StoreDetails>) }))
      } else if (key === KEY.nav && Array.isArray(value)) {
        setNavLinks(value as NavLink[])
      } else if (key === KEY.announcement && isObject(value)) {
        setAnnouncement((prev) => ({ ...prev, ...(value as Partial<Announcement>) }))
      } else if (key === KEY.cookie && isObject(value)) {
        setCookieConsent((prev) => ({ ...prev, ...(value as Partial<CookieConsent>) }))
      }
    })
  }, [data])

  // Save Settings handler — bir anahtar, bir kayıt.
  const handleSave = async (key: string, value: unknown) => {
    setSaving(true)
    try {
      await api.put(`/admin/v1/marketplace/storefront-settings/${encodeURIComponent(key)}`, { value })
      notify('Ayarlar başarıyla kaydedildi.', 'success')
      refetch()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Kaydedilirken bir hata oluştu.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const header = (
    <Header
      title="Ayarlar"
      subtitle="Mağaza genel bilgilerini ve vitrin bileşenlerini düzenleyin"
      actions={
        <button className="btn btn--secondary btn--sm" onClick={() => refetch()}>
          <RefreshCw size={14} /> Yenile
        </button>
      }
    />
  )

  if (isLoading) {
    return (
      <>
        {header}
        <LoadingState label="Ayarlar yükleniyor..." />
      </>
    )
  }

  if (isError) {
    return (
      <>
        {header}
        <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
      </>
    )
  }

  return (
    <>
      {header}

      <div style={{ padding: '24px' }}>
        <div className="settings-grid">
          {/* Settings Form Card (Left) */}
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="settings-tabs-header">
              <button
                className={`settings-tab-btn ${activeTab === 'store' ? 'settings-tab-btn--active' : ''}`}
                onClick={() => setActiveTab('store')}
              >
                <Store size={16} /> Mağaza Bilgileri
              </button>
              <button
                className={`settings-tab-btn ${activeTab === 'nav' ? 'settings-tab-btn--active' : ''}`}
                onClick={() => setActiveTab('nav')}
              >
                <Menu size={16} /> Navigasyon
              </button>
              <button
                className={`settings-tab-btn ${activeTab === 'announcement' ? 'settings-tab-btn--active' : ''}`}
                onClick={() => setActiveTab('announcement')}
              >
                <Megaphone size={16} /> Duyuru Barı
              </button>
              <button
                className={`settings-tab-btn ${activeTab === 'cookie' ? 'settings-tab-btn--active' : ''}`}
                onClick={() => setActiveTab('cookie')}
              >
                <Cookie size={16} /> Çerez Politikası
              </button>
            </div>

            <div className="settings-tab-content">
              {activeTab === 'store' && (
                <StoreTab
                  value={storeDetails}
                  onChange={setStoreDetails}
                  onSave={() => handleSave(KEY.store, storeDetails)}
                  saving={saving}
                />
              )}
              {activeTab === 'nav' && (
                <NavTab
                  value={navLinks}
                  onChange={setNavLinks}
                  onSave={() => handleSave(KEY.nav, navLinks)}
                  saving={saving}
                />
              )}
              {activeTab === 'announcement' && (
                <AnnouncementTab
                  value={announcement}
                  onChange={setAnnouncement}
                  onSave={() => handleSave(KEY.announcement, announcement)}
                  saving={saving}
                />
              )}
              {activeTab === 'cookie' && (
                <CookieTab
                  value={cookieConsent}
                  onChange={setCookieConsent}
                  onSave={() => handleSave(KEY.cookie, cookieConsent)}
                  saving={saving}
                />
              )}
            </div>
          </div>

          {/* Live Mockup Preview Panel (Right) */}
          <SettingsPreview
            announcement={announcement}
            navLinks={navLinks}
            storeDetails={storeDetails}
            cookieConsent={cookieConsent}
          />
        </div>
      </div>
    </>
  )
}
