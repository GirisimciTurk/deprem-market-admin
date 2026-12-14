import { describe, expect, it } from 'vitest'
import { phasePaymentState, releaseReached, stopajLabel } from './service-payment'
import { serviceEscrowStatus } from './statusLabels'

describe('stopajLabel', () => {
  it('varsayılan %1', () => {
    expect(stopajLabel(100)).toBe('E-ticaret stopajı (%1)')
    expect(stopajLabel(undefined)).toBe('E-ticaret stopajı (%1)')
  })
  it('farklı oranı yazar', () => {
    expect(stopajLabel(150)).toBe('E-ticaret stopajı (%1,5)')
  })
})

describe('phasePaymentState', () => {
  it('tahsilat yoksa bekliyor', () => {
    expect(phasePaymentState('deposit', [], []).label).toBe('Ödeme bekliyor')
  })
  it('iyzico ile ödenen faz emanette', () => {
    expect(phasePaymentState('deposit', [{ phase: 'deposit', method: 'iyzico', status: 'paid' }], []).label).toBe(
      "Ödendi – iyzico'da tutuluyor",
    )
  })
  it('onaylanan ve iade edilen fazlar', () => {
    expect(phasePaymentState('balance', [{ phase: 'balance', method: 'iyzico', status: 'approved' }], []).variant).toBe('success')
    expect(phasePaymentState('balance', [{ phase: 'balance', method: 'iyzico', status: 'refunded' }], []).label).toBe('İade edildi')
  })
  it('en yeni başarısız deneme gerekçesiyle döner', () => {
    const s = phasePaymentState('survey', null, [
      { phase: 'survey', status: 'failed', failure: 'Kart reddedildi' },
      { phase: 'survey', status: 'pending' },
    ])
    expect(s.label).toBe('Başarısız')
    expect(s.failure).toBe('Kart reddedildi')
  })
  it('kesin tahsilat denemeyi ezer', () => {
    expect(
      phasePaymentState('survey', [{ phase: 'survey', method: 'manual', status: 'paid' }], [{ phase: 'survey', status: 'failed' }]).label,
    ).toBe('Ödendi (manuel kayıt)')
  })
})

describe('releaseReached', () => {
  const now = new Date('2026-12-14T12:00:00Z')
  it('tarih yoksa ya da gelecekteyse hayır', () => {
    expect(releaseReached(null, now)).toBe(false)
    expect(releaseReached('2026-12-20T00:00:00Z', now)).toBe(false)
  })
  it('geçmişteyse evet', () => {
    expect(releaseReached('2026-12-01T00:00:00Z', now)).toBe(true)
  })
})

describe('serviceEscrowStatus', () => {
  it('Türkçe etiket ve bilinmeyen anahtar', () => {
    expect(serviceEscrowStatus('waiting_window').label).toBe('İş bitti, iptal/iade süresi işliyor')
    expect(serviceEscrowStatus('xyz').label).toBe('xyz')
  })
})
