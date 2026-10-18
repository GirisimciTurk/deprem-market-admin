/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** gobit arka ucunun adresi (ör. https://api.depremtek.market). */
  readonly VITE_GOBIT_BACKEND_URL?: string
  /** gobit vitrin anahtarı (pk_…): giriş öncesi şifre sıfırlama uçları için. */
  readonly VITE_GOBIT_PUBLISHABLE_KEY?: string
  /** Vitrin adresi, bölge önekiyle (ör. https://depremtek.market/tr). */
  readonly VITE_STOREFRONT_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
