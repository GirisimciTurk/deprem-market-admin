import { describe, expect, it } from 'vitest'
import { marketingConsentStatus } from './marketing-consent'

describe('marketingConsentStatus', () => {
  it('an unticked box is no consent', () => {
    expect(marketingConsentStatus({ marketing_consent: false })).toEqual({ label: 'İzin yok', variant: 'neutral', detail: '' })
    expect(marketingConsentStatus({})).toEqual({ label: 'İzin yok', variant: 'neutral', detail: '' })
  })

  it('names the date and the source of a consent', () => {
    const s = marketingConsentStatus({
      marketing_consent: true,
      marketing_consent_at: '2026-12-14T09:30:00Z',
      marketing_consent_source: 'satıcı başvurusu',
    })
    expect(s.label).toBe('İzin verildi')
    expect(s.variant).toBe('success')
    expect(s.detail).toMatch(/^14 Ara 2026, \d\d:\d\d · satıcı başvurusu$/)
  })

  it('an application carries no source', () => {
    const s = marketingConsentStatus({ marketing_consent: true, marketing_consent_at: '2026-12-14T09:30:00Z' })
    expect(s.detail).toMatch(/^14 Ara 2026, \d\d:\d\d$/)
  })

  it('names the withdrawal', () => {
    const s = marketingConsentStatus({
      marketing_consent: false,
      marketing_consent_at: '2026-12-01T09:00:00Z',
      marketing_withdrawn_at: '2026-12-14T09:30:00Z',
    })
    expect(s.label).toBe('Geri alındı')
    expect(s.variant).toBe('warning')
    expect(s.detail).toMatch(/^14 Ara 2026/)
  })
})
