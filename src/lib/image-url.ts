// Yüklenen dosya adresleri. Kural: SAKLANAN değer yükleme ucunun döndüğü
// adresin kendisidir — yerelde göreli ("/files/…", "/dtm/documents/…"),
// üretimde (R2) mutlak https. Panel göreli adresi yalnızca GÖSTERİRKEN
// (<img src>, bağlantı) arka ucun adresine bağlar; bu biçim asla kaydedilmez.
//
// Cloudflare R2'nin public geliştirme alan adı (pub-*.r2.dev) Türkiye'de bazı
// internet sağlayıcılarınca SNI bazlı TCP RST ile engellenebiliyor → görseller
// "ERR_CONNECTION_RESET" verir. Çözüm: bu URL'leri kendi alan adımızdaki nginx
// /r2/ reverse-proxy'si üzerinden sun (api.depremtek.market TR'den erişilebilir).
import { API_BASE } from './auth'

const R2_PUBLIC_HOST = 'pub-972575e25eda4755b1250ca6be181153.r2.dev'

/** Arka ucun kendi sakladığı dosyaların göreli önekleri. */
const OWN_PREFIXES = ['/files/', '/dtm/documents/']

/** Adres arka ucun kendi göreli yükleme adresi mi ("/files/…", "/dtm/documents/…"). */
export function isOwnUploadPath(url: string): boolean {
  return OWN_PREFIXES.some((p) => url.startsWith(p))
}

/**
 * Gösterim adresi: arka ucun göreli yükleme adresinin önüne `base`, r2.dev
 * adresine `base`/r2/ vekili gelir. Eş-güçlüdür — zaten `base` ile başlayan
 * adrese dokunmaz; diğer mutlak (https:, data:, blob:, "//") ve başka göreli
 * (/static, …) adresleri olduğu gibi bırakır.
 */
export function displayUrlWith(base: string, url: string): string {
  if (!url) return url
  if (base && (url === base || url.startsWith(`${base}/`))) return url
  if (isOwnUploadPath(url)) return `${base}${url}`
  const marker = `://${R2_PUBLIC_HOST}/`
  const i = url.indexOf(marker)
  if (i !== -1 && /^https?:\/\//i.test(url)) return `${base}/r2/${url.slice(i + marker.length)}`
  return url
}

/** Gösterim adresi (<img src>, bağlantı) — bkz. displayUrlWith. */
export function toReachableImageUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  return displayUrlWith(API_BASE, url)
}
