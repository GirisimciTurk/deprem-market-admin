export interface NavLink {
  label: string
  url: string
}

export interface CookieConsent {
  enabled: boolean
  title: string
  message: string
  acceptLabel: string
  declineLabel: string
}

export interface Announcement {
  enabled: boolean
  message: string
  backgroundColor: string
  textColor: string
}

export interface StoreDetails {
  storeName: string
  email: string
  phone: string
  address: string
}

/** One storefront setting (GET /admin/v1/marketplace/storefront-settings → array). */
export interface StorefrontSetting {
  key: string
  value: unknown
  public: boolean
  updated_at: string
}
