import { formatDate } from './format'

/**
 * Ticari elektronik ileti izni (gobit dtm/marketing_consent.go): başvuruda
 * sözleşmeden ayrı ve isteğe bağlı verilir, onayda mağazaya geçer, satıcı
 * panelinden açılıp kapatılır. Yönetim paneli yalnız okur.
 */
export interface MarketingConsentFields {
  marketing_consent?: boolean
  marketing_consent_at?: string | null
  /** "satıcı başvurusu" ya da "satıcı paneli". */
  marketing_consent_source?: string
  marketing_withdrawn_at?: string | null
}

/** İznin durumu: rozet etiketi, varyantı ve tarih/kaynak satırı. */
export function marketingConsentStatus(c: MarketingConsentFields): {
  label: string
  variant: 'success' | 'neutral' | 'warning'
  detail: string
} {
  if (c.marketing_consent) {
    const parts = [c.marketing_consent_at ? formatDate(c.marketing_consent_at) : '', c.marketing_consent_source ?? '']
    return { label: 'İzin verildi', variant: 'success', detail: parts.filter(Boolean).join(' · ') }
  }
  if (c.marketing_withdrawn_at) {
    return { label: 'Geri alındı', variant: 'warning', detail: formatDate(c.marketing_withdrawn_at) }
  }
  return { label: 'İzin yok', variant: 'neutral', detail: '' }
}
