// Admin oturumu gobit'te: /admin/v1/auth/login'den alınan token saklanır ve
// her /admin isteğine Bearer olarak eklenir. Şifre sıfırlama, giriş
// gerektirmeyen dtm uçlarından (vitrin anahtarıyla) yapılır.

const TOKEN_KEY = 'dm_admin_token'

export const API_BASE = (import.meta.env.VITE_GOBIT_BACKEND_URL || 'http://localhost:9100').replace(/\/$/, '')

/** gobit'in vitrin anahtarı: giriş öncesi uçlar (şifre sıfırlama) için; herkese açıktır. */
export const PUBLISHABLE_KEY = import.meta.env.VITE_GOBIT_PUBLISHABLE_KEY || ''

/** Vitrin adresi (bölge önekiyle): ürün ve profil bağlantıları için. */
export const STOREFRONT_URL = (import.meta.env.VITE_STOREFRONT_URL || 'https://depremtek.market/tr').replace(/\/$/, '')

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

export function isAuthenticated(): boolean {
  return !!getToken()
}

/**
 * Yönetici e-posta/şifresiyle giriş. Başarıda token'ı saklar; olmazsa
 * kullanıcıya gösterilecek Türkçe mesajla hata fırlatır.
 */
export async function login(email: string, password: string): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/admin/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  } catch {
    throw new Error('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.')
  }
  if (res.status === 401) {
    throw new Error('E-posta veya şifre hatalı.')
  }
  if (res.status === 429) {
    throw new Error('Çok fazla deneme yapıldı; biraz sonra tekrar deneyin.')
  }
  const json = await res.json().catch(() => null)
  const token: string | undefined = json?.data?.token
  if (!res.ok || !token) {
    throw new Error(json?.error?.message || `Giriş başarısız (HTTP ${res.status}).`)
  }
  setToken(token)
  return token
}

export function logout(): void {
  const token = getToken()
  if (token) {
    // Oturumu sunucuda da kapat; yanıt beklenmez.
    void fetch(`${API_BASE}/admin/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      keepalive: true,
    }).catch(() => {})
  }
  clearToken()
  // Bellekteki durum ve sorgu önbelleği düşsün diye sayfa yeniden yüklenir.
  window.location.href = '/login'
}

async function storePost(path: string, body: unknown): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-publishable-api-key': PUBLISHABLE_KEY },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.')
  }
}

/**
 * Şifre sıfırlama e-postası ister. Hesabın var olup olmadığını belli etmez:
 * sunucu her adres için aynı yanıtı verir.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const res = await storePost('/store/v1/dtm/panel-accounts/password-reset', { email })
  if (res.status === 429) throw new Error('Çok fazla deneme yapıldı; biraz sonra tekrar deneyin.')
}

/** E-postadaki bağlantının token'ıyla yeni şifreyi belirler. */
export async function resetPassword(token: string, password: string): Promise<void> {
  const res = await storePost('/store/v1/dtm/panel-accounts/password', { token, password })
  if (res.ok) return
  const json = await res.json().catch(() => null)
  const code: string | undefined = json?.error?.code
  if (code === 'depremtek_link_not_usable') {
    throw new Error('Bağlantının süresi dolmuş veya geçersiz. Lütfen yeni bir sıfırlama bağlantısı isteyin.')
  }
  if (code === 'auth_weak_password') {
    throw new Error('Şifre çok kısa ya da çok uzun; lütfen en az 8 karakterlik bir şifre seçin.')
  }
  throw new Error(json?.error?.message || `Şifre güncellenemedi (HTTP ${res.status}).`)
}
