/** Hizmet işlerinin iyzico tahsilatı ve %1 e-ticaret stopajı için saf yardımcılar.
 *  Tutarlar kuruş, oranlar baz puandır (100 = %1). */
import type { StatusMeta } from './statusLabels'

/** Platformun varsayılan e-ticaret stopajı oranı (GVK md. 94, STOPAJ_BPS = 100). */
export const DEFAULT_STOPAJ_BPS = 100

/** "E-ticaret stopajı (%1)" — oran verilmezse varsayılan %1 yazılır. */
export function stopajLabel(rateBps?: number | null): string {
  const bps = rateBps == null || rateBps <= 0 ? DEFAULT_STOPAJ_BPS : rateBps
  return `E-ticaret stopajı (%${(bps / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })})`
}

export type ServicePhase = 'survey' | 'deposit' | 'balance'

export interface ServicePaymentLike {
  phase: ServicePhase
  method: 'manual' | 'iyzico'
  status: 'paid' | 'approved' | 'refunded'
}

export interface ServiceCheckoutLike {
  phase: ServicePhase
  status: 'pending' | 'paid' | 'failed' | 'refunded' | 'approved'
  failure?: string
}

/** Bir fazın ödeme durumu: önce kesinleşmiş tahsilat (payments), yoksa en yeni iyzico denemesi
 *  (checkouts en yeniden eskiye gelir). */
export function phasePaymentState(
  phase: ServicePhase,
  payments: ServicePaymentLike[] | null | undefined,
  checkouts: ServiceCheckoutLike[] | null | undefined,
): StatusMeta & { failure?: string } {
  const p = (payments ?? []).find((x) => x.phase === phase)
  if (p) {
    if (p.status === 'refunded') return { label: 'İade edildi', variant: 'neutral' }
    if (p.status === 'approved') return { label: 'Onaylandı – satıcıya aktarıldı', variant: 'success' }
    return p.method === 'iyzico'
      ? { label: "Ödendi – iyzico'da tutuluyor", variant: 'info' }
      : { label: 'Ödendi (manuel kayıt)', variant: 'success' }
  }
  const c = (checkouts ?? []).find((x) => x.phase === phase)
  if (!c) return { label: 'Ödeme bekliyor', variant: 'neutral' }
  switch (c.status) {
    case 'failed':
      return { label: 'Başarısız', variant: 'danger', failure: c.failure || undefined }
    case 'refunded':
      return { label: 'İade edildi', variant: 'neutral' }
    case 'approved':
      return { label: 'Onaylandı – satıcıya aktarıldı', variant: 'success' }
    case 'paid':
      return { label: "Ödendi – iyzico'da tutuluyor", variant: 'info' }
    default:
      return { label: 'Bekliyor (iyzico ödeme sayfası açık)', variant: 'warning' }
  }
}

/** iyzico onayına izin verilen ana (release_at) gelindi mi? */
export function releaseReached(releaseAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!releaseAt) return false
  const t = new Date(releaseAt).getTime()
  return Number.isFinite(t) && t <= now.getTime()
}
