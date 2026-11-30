// gobit API client for the admin panel. Every authenticated call goes to
// /admin/v1/... with the operator's bearer token. gobit wraps every answer as
// {data: ...} and every failure as {error: {code, message}}: this client
// unwraps data and turns failures into ApiError with a Turkish message.
import { API_BASE, getToken, clearToken } from './auth'

type Params = Record<string, string | number | boolean | undefined | null | (string | number)[]>

interface FetchOptions extends RequestInit {
  params?: Params
  /** Keep gobit's whole envelope ({data, count, …}) instead of unwrapping data. */
  envelope?: boolean
}

/** Per-request extras for the write methods, e.g. { headers: idempotencyHeader(key) }. */
export interface RequestOptions {
  headers?: Record<string, string>
}

/** gobit's admin ring replays a write that repeats this header's key with the same body. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key'

export const idempotencyHeader = (key: string): Record<string, string> => ({ [IDEMPOTENCY_HEADER]: key })

export class ApiError extends Error {
  status: number
  /** gobit's error code, e.g. depremtek_conflict; empty when there was none. */
  code: string
  constructor(message: string, status: number, code = '') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/** A paged list as the backbone returns it. */
export interface Page<T> {
  items: T[]
  total: number
}

/** A gobit core list: the rows plus the total `count` the envelope carries beside data. */
export interface Counted<T> {
  items: T[]
  count: number
}

function buildUrl(endpoint: string, params?: Params): string {
  let url = `${API_BASE}${endpoint}`
  if (params) {
    const searchParams = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return
      if (Array.isArray(value)) value.forEach((v) => searchParams.append(key, String(v)))
      else searchParams.set(key, String(value))
    })
    const qs = searchParams.toString()
    if (qs) url += `?${qs}`
  }
  return url
}

// The backbone's messages are English; the operator reads Turkish. The common
// statuses get a Turkish sentence, anything else keeps the server's words.
function turkish(status: number, code: string, message: string): string {
  if (status === 403) return 'Bu işlem için yetkiniz yok.'
  if (status === 404) return message ? `Kayıt bulunamadı (${message}).` : 'Kayıt bulunamadı.'
  if (status === 409 && /updated|changed|version|stale/i.test(message)) {
    return 'Kayıt siz okuduktan sonra değişmiş; liste yenilendi, tekrar deneyin.'
  }
  if (status === 429) return 'Çok fazla istek; biraz sonra tekrar deneyin.'
  if (/names why|reason is required/i.test(message)) return 'Bu işlem için bir gerekçe yazın.'
  if (status === 503 && code === 'depremtek_ai_off') return 'Yapay zekâ yardımcısı bu sunucuda kapalı.'
  if (status === 503) return message || 'Servis şu an kullanılamıyor; biraz sonra tekrar deneyin.'
  return message || `İşlem başarısız (HTTP ${status}).`
}

async function apiFetch<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { params, envelope, ...fetchOptions } = options
  const url = buildUrl(endpoint, params)

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((fetchOptions.headers as Record<string, string>) ?? {}),
  }
  if (fetchOptions.body !== undefined && !(fetchOptions.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }
  const token = getToken()
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  let response: Response
  try {
    response = await fetch(url, { ...fetchOptions, headers })
  } catch {
    throw new ApiError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.', 0)
  }

  // Session expired / unauthorized → drop token and bounce to login.
  if (response.status === 401) {
    clearToken()
    if (window.location.pathname !== '/login') {
      window.location.href = '/login'
    }
    throw new ApiError('Oturum süresi doldu. Lütfen tekrar giriş yapın.', 401)
  }

  const json = response.status === 204 ? null : await response.json().catch(() => null)

  if (!response.ok) {
    const err = json?.error ?? {}
    throw new ApiError(turkish(response.status, err.code ?? '', err.message ?? ''), response.status, err.code ?? '')
  }

  if (envelope) return json as T
  return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T
}

/**
 * The file name a Content-Disposition header gives: RFC 5987's filename*
 * (UTF-8, percent-encoded) first, else the quoted or bare filename.
 */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header)
  if (star) {
    try {
      return decodeURIComponent(star[2].trim().replace(/^"|"$/g, ''))
    } catch {
      // fall through to the plain filename
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(header)
  if (!plain) return null
  const name = (plain[2] ?? plain[1]).trim()
  return name || null
}

/**
 * Downloads a file from an authenticated endpoint (e.g. a CSV export) and
 * hands it to the browser under the server's Content-Disposition name, or
 * fallbackName. Failures throw ApiError like the JSON calls.
 */
async function apiDownload(endpoint: string, params: Params | undefined, fallbackName: string): Promise<string> {
  const headers: Record<string, string> = {}
  const token = getToken()
  if (token) headers['Authorization'] = `Bearer ${token}`

  let response: Response
  try {
    response = await fetch(buildUrl(endpoint, params), { method: 'GET', headers })
  } catch {
    throw new ApiError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.', 0)
  }
  if (response.status === 401) {
    clearToken()
    if (window.location.pathname !== '/login') {
      window.location.href = '/login'
    }
    throw new ApiError('Oturum süresi doldu. Lütfen tekrar giriş yapın.', 401)
  }
  if (!response.ok) {
    const json = await response.json().catch(() => null)
    const err = json?.error ?? {}
    throw new ApiError(turkish(response.status, err.code ?? '', err.message ?? ''), response.status, err.code ?? '')
  }

  const name = filenameFromDisposition(response.headers.get('Content-Disposition')) ?? fallbackName
  const blob = await response.blob()
  const href = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Give the browser a moment to start the download before the URL goes.
  setTimeout(() => URL.revokeObjectURL(href), 1000)
  return name
}

const jsonBody = (body: unknown) => (body === undefined ? undefined : JSON.stringify(body))

export const api = {
  get: <T>(endpoint: string, params?: Params) => apiFetch<T>(endpoint, { method: 'GET', params }),

  /** A gobit core list ({data: [...], count}): the rows with the total count. */
  list: <T>(endpoint: string, params?: Params) =>
    apiFetch<{ data?: T[]; count?: number }>(endpoint, { method: 'GET', params, envelope: true }).then(
      (r): Counted<T> => ({ items: r?.data ?? [], count: r?.count ?? 0 })
    ),

  post: <T>(endpoint: string, body?: unknown, opts?: RequestOptions) =>
    apiFetch<T>(endpoint, { method: 'POST', body: jsonBody(body ?? {}), headers: opts?.headers }),

  put: <T>(endpoint: string, body?: unknown, opts?: RequestOptions) =>
    apiFetch<T>(endpoint, { method: 'PUT', body: jsonBody(body ?? {}), headers: opts?.headers }),

  patch: <T>(endpoint: string, body?: unknown, opts?: RequestOptions) =>
    apiFetch<T>(endpoint, { method: 'PATCH', body: jsonBody(body ?? {}), headers: opts?.headers }),

  delete: <T>(endpoint: string, params?: Params, opts?: RequestOptions) =>
    apiFetch<T>(endpoint, { method: 'DELETE', params, headers: opts?.headers }),

  /** Multipart upload (e.g. gobit's POST /admin/v1/uploads). */
  upload: <T>(endpoint: string, form: FormData) => apiFetch<T>(endpoint, { method: 'POST', body: form }),

  /** Authenticated file download (CSV …), saved under the server's file name; resolves to that name. */
  download: (endpoint: string, params: Params | undefined, fallbackName: string) =>
    apiDownload(endpoint, params, fallbackName),
}

export default api
