import { describe, expect, it } from 'vitest'
import {
  EMPTY_PAYMENT_ACCOUNT,
  formatIBAN,
  ibanHint,
  taxNumberHint,
  toPaymentPayload,
  validTCKN,
  validTRIBAN,
  validVKN,
  validatePaymentAccount,
} from './payment-account'
import type { PaymentAccountInput } from './types'

/**
 * Vektörler gobit'in dtm/taxid_test.go ve dtm/hesap_test.go dosyalarındakilerle
 * aynıdır: sunucu ile panel aynı numarayı aynı biçimde kabul/ret etmeli.
 */
describe('VKN / TCKN', () => {
  it('geçerli TCKN', () => {
    expect(validTCKN('10000000146')).toBe(true)
    expect(validTCKN('100-000-00-146')).toBe(true)
  })
  it('son hanesi bozuk ya da 0 ile başlayan TCKN geçersiz', () => {
    expect(validTCKN('10000000145')).toBe(false)
    expect(validTCKN('00000000146')).toBe(false)
    expect(validTCKN('1000000014')).toBe(false)
  })
  it('geçerli VKN', () => {
    expect(validVKN('6120539939')).toBe(true)
    expect(validVKN('0480168206')).toBe(true)
  })
  it('son hanesi bozuk VKN geçersiz', () => {
    expect(validVKN('6120539938')).toBe(false)
    expect(validVKN('612053993')).toBe(false)
  })
})

describe('IBAN', () => {
  const iban = 'TR330006100519786457841326'
  it('mod-97 tutan TR IBAN geçerli; boşluk ve küçük harf kabul', () => {
    expect(validTRIBAN(iban)).toBe(true)
    expect(validTRIBAN('tr33 0006 1005 1978 6457 8413 26')).toBe(true)
  })
  it('bir hanesi değişen IBAN geçersiz', () => {
    expect(validTRIBAN('TR330006100519786457841327')).toBe(false)
    expect(validTRIBAN('DE89370400440532013000')).toBe(false)
  })
  it('yazarken 4’lü gruplar, 26 karakter sınırı', () => {
    expect(formatIBAN('tr3300061005197864578413261234')).toBe('TR33 0006 1005 1978 6457 8413 26')
    expect(formatIBAN('TR33-0006')).toBe('TR33 0006')
  })
  it('ipucu: eksik, yanlış ülke, kontrol hanesi', () => {
    expect(ibanHint('')).toBeNull()
    expect(ibanHint(iban)).toBeNull()
    expect(ibanHint('DE89')).toContain('TR')
    expect(ibanHint('TR33 0006')).toContain('26')
    expect(ibanHint('TR330006100519786457841327')).toContain('kontrol')
  })
})

describe('vergi no ipucu', () => {
  it('limited/anonim için 10 haneli VKN', () => {
    expect(taxNumberHint('6120539939', 'LIMITED_OR_JOINT_STOCK_COMPANY')).toBeNull()
    expect(taxNumberHint('10000000146', 'LIMITED_OR_JOINT_STOCK_COMPANY')).not.toBeNull()
  })
  it('şahıs şirketinde VKN ya da TCKN', () => {
    expect(taxNumberHint('6120539939', 'PRIVATE_COMPANY')).toBeNull()
    expect(taxNumberHint('10000000146', 'PRIVATE_COMPANY')).toBeNull()
    expect(taxNumberHint('123', 'PRIVATE_COMPANY')).not.toBeNull()
  })
})

describe('validatePaymentAccount — sunucunun kuralları', () => {
  const base: PaymentAccountInput = {
    ...EMPTY_PAYMENT_ACCOUNT,
    type: 'PERSONAL',
    contact_name: 'Ali',
    contact_surname: 'Veli',
    iban: 'TR33 0006 1005 1978 6457 8413 26',
    gsm_number: '+905551112233',
    email: 'ali@example.com',
    address: 'Ankara',
    identity_number: '10000000146',
  }

  it('eksiksiz şahıs hesabı geçer', () => {
    expect(validatePaymentAccount(base)).toBeNull()
  })
  it('tür seçilmemiş', () => {
    expect(validatePaymentAccount({ ...base, type: '' })).toBe('Hesap türünü seçin.')
  })
  it('zorunlu alanlar sunucunun sırasıyla', () => {
    expect(validatePaymentAccount({ ...base, email: ' ' })).toBe('E-posta gerekli.')
    expect(validatePaymentAccount({ ...base, gsm_number: '' })).toBe('Cep telefonu gerekli.')
    expect(validatePaymentAccount({ ...base, contact_surname: '' })).toBe('Yetkili soyadı gerekli.')
  })
  it('geçersiz IBAN ve TCKN', () => {
    expect(validatePaymentAccount({ ...base, iban: 'TR330006100519786457841327' })).toBe(
      'IBAN geçerli bir TR IBAN değil.'
    )
    expect(validatePaymentAccount({ ...base, identity_number: '10000000145' })).toBe(
      'Şahıs hesabı için geçerli bir T.C. Kimlik No gerekli.'
    )
  })
  it('limited/anonim: unvan, vergi dairesi, VKN', () => {
    const ltd: PaymentAccountInput = { ...base, type: 'LIMITED_OR_JOINT_STOCK_COMPANY', identity_number: '' }
    expect(validatePaymentAccount(ltd)).toBe('Ticari unvan gerekli.')
    expect(validatePaymentAccount({ ...ltd, legal_company_title: 'Deneme Ltd. Şti.' })).toBe('Vergi dairesi gerekli.')
    const filled = { ...ltd, legal_company_title: 'Deneme Ltd. Şti.', tax_office: 'Çankaya' }
    expect(validatePaymentAccount(filled)).toContain('vergi kimlik no')
    expect(validatePaymentAccount({ ...filled, tax_number: '6120539939' })).toBeNull()
  })
  it('şahıs şirketi: sahibin TCKN’si zorunlu, vergi no opsiyonel', () => {
    const pc: PaymentAccountInput = {
      ...base,
      type: 'PRIVATE_COMPANY',
      legal_company_title: 'Ali Veli Ticaret',
      tax_office: 'Kadıköy',
      identity_number: '',
    }
    expect(validatePaymentAccount(pc)).toContain('işletme sahibinin')
    expect(validatePaymentAccount({ ...pc, identity_number: '10000000146' })).toBeNull()
    expect(validatePaymentAccount({ ...pc, identity_number: '10000000146', tax_number: '123' })).toBe('Vergi no geçersiz.')
  })
  it('gövde: boşluksuz IBAN, yalnız rakam kimlik no', () => {
    const p = toPaymentPayload({ ...base, identity_number: '100 000 001 46' })
    expect(p.iban).toBe('TR330006100519786457841326')
    expect(p.identity_number).toBe('10000000146')
  })
})
