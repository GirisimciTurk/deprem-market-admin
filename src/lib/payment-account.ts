/**
 * Ödeme hesabı (iyzico pazaryeri alt üye kaydı) yardımcıları: hesap türleri,
 * durum etiketleri, IBAN biçimleme/doğrulama, VKN/TCKN sağlaması ve formun
 * istemci tarafı denetimi.
 *
 * Doğrulama gobit'teki dtm/iyzico.go (PaymentAccount.normalize), dtm/taxid.go
 * ve dtm/hesap_profile.go (validTRIBAN) ile AYNI kuralları uygular; mesajlar da
 * sunucununkilerle aynıdır. Aynı dosya satıcı ve operatör panelinde durur —
 * değiştirirken ikisini birlikte değiştirin. Asıl denetim sunucudadır (422).
 */
import type { StatusMeta } from './statusLabels'
import type { PaymentAccount, PaymentAccountInput, PaymentAccountStatus, PaymentAccountType } from './types'

export const PAYMENT_ACCOUNT_TYPES: { value: PaymentAccountType; label: string; hint: string }[] = [
  {
    value: 'PERSONAL',
    label: 'Şahıs',
    hint: 'Şirketi olmayan bireysel satıcı; T.C. Kimlik No ile kayıt olur.',
  },
  {
    value: 'PRIVATE_COMPANY',
    label: 'Şahıs şirketi',
    hint: 'Şahıs işletmesi: ticari unvan, vergi dairesi ve işletme sahibinin T.C. Kimlik No’su.',
  },
  {
    value: 'LIMITED_OR_JOINT_STOCK_COMPANY',
    label: 'Limited veya anonim şirket',
    hint: 'Ltd. Şti. ya da A.Ş.: ticari unvan, vergi dairesi ve 10 haneli vergi kimlik no.',
  },
]

export function paymentAccountTypeLabel(t: string | undefined | null): string {
  return PAYMENT_ACCOUNT_TYPES.find((o) => o.value === t)?.label ?? '—'
}

const STATUS: Record<PaymentAccountStatus, StatusMeta> = {
  missing: { label: 'Eksik', variant: 'warning' },
  pending: { label: 'Kaydediliyor', variant: 'info' },
  ready: { label: 'Hazır', variant: 'success' },
  error: { label: 'Hata', variant: 'danger' },
}

export function paymentAccountStatus(s: string | undefined | null): StatusMeta {
  if (!s) return { label: '-', variant: 'neutral' }
  return STATUS[s as PaymentAccountStatus] ?? { label: s, variant: 'neutral' }
}

// --- VKN / TCKN (dtm/taxid.go'nun birebir kopyası) ---

/** Yalnız rakamlar: kimlik/vergi numarasının kanonik biçimi. */
export const digitsOnly = (s: string): string => s.replace(/\D/g, '')

function pow2mod9(n: number): number {
  let v = 1
  for (let i = 0; i < n; i++) v = (v * 2) % 9
  return v
}

/** 10 haneli vergi kimlik numarası (VKN) sağlaması. */
export function validVKN(raw: string): boolean {
  const s = digitsOnly(raw)
  if (s.length !== 10) return false
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const d = s.charCodeAt(i) - 48
    let tmp = (d + (9 - i)) % 10
    if (tmp !== 0) {
      tmp = (tmp * pow2mod9(9 - i)) % 9
      if (tmp === 0) tmp = 9
    }
    sum += tmp
  }
  return (10 - (sum % 10)) % 10 === s.charCodeAt(9) - 48
}

/** 11 haneli T.C. Kimlik No sağlaması. */
export function validTCKN(raw: string): boolean {
  const s = digitsOnly(raw)
  if (s.length !== 11 || s[0] === '0') return false
  const d = Array.from(s, (c) => c.charCodeAt(0) - 48)
  const odd = d[0] + d[2] + d[4] + d[6] + d[8]
  const even = d[1] + d[3] + d[5] + d[7]
  const tenth = (((odd * 7 - even) % 10) + 10) % 10
  if (tenth !== d[9]) return false
  const sum = d.slice(0, 10).reduce((a, b) => a + b, 0)
  return sum % 10 === d[10]
}

// --- IBAN ---

/** Boşluksuz, büyük harf IBAN (sunucunun normalizeIBAN'ı). */
export const normalizeIBAN = (s: string): string => s.replace(/\s+/g, '').toUpperCase()

/** Yazarken: harf/rakam dışını atar, 26 karakterle sınırlar, 4'lü gruplar ("TR12 0006 …"). */
export function formatIBAN(s: string): string {
  const raw = s.replace(/[^0-9a-zA-Z]/g, '').toUpperCase().slice(0, 26)
  return raw.replace(/(.{4})(?=.)/g, '$1 ')
}

/** TR IBAN: TR + 24 rakam ve ISO 13616 mod-97 kontrolü tutuyor. */
export function validTRIBAN(s: string): boolean {
  const iban = normalizeIBAN(s)
  if (!/^TR\d{24}$/.test(iban)) return false
  const rearranged = iban.slice(4) + iban.slice(0, 4)
  let rem = 0
  for (const ch of rearranged) {
    const v = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch
    for (const c of v) rem = (rem * 10 + (c.charCodeAt(0) - 48)) % 97
  }
  return rem === 1
}

/** IBAN alanının altındaki ipucu; boş ya da geçerliyse null. */
export function ibanHint(s: string): string | null {
  const iban = normalizeIBAN(s)
  if (!iban) return null
  if (!iban.startsWith('TR')) return 'IBAN “TR” ile başlamalı.'
  if (!/^TR\d*$/.test(iban)) return 'TR’den sonra yalnız rakam olmalı.'
  if (iban.length < 26) return `TR IBAN 26 karakterdir (şu an ${iban.length}).`
  if (!validTRIBAN(iban)) return 'IBAN kontrol haneleri tutmuyor; numarayı kontrol edin.'
  return null
}

/** T.C. Kimlik No alanının ipucu (tamamlanmış ama sağlaması tutmayan numara). */
export function tcknHint(s: string): string | null {
  const d = digitsOnly(s)
  if (!d) return null
  if (d.length !== 11) return `T.C. Kimlik No 11 hanedir (şu an ${d.length}).`
  return validTCKN(d) ? null : 'T.C. Kimlik No geçersiz; numarayı kontrol edin.'
}

/** Vergi no ipucu: şirket için 10 haneli VKN; şahıs şirketinde VKN ya da TCKN (opsiyonel). */
export function taxNumberHint(s: string, type: PaymentAccountType | ''): string | null {
  const d = digitsOnly(s)
  if (!d) return null
  if (type === 'LIMITED_OR_JOINT_STOCK_COMPANY') {
    if (d.length !== 10) return `Vergi kimlik no 10 hanedir (şu an ${d.length}).`
    return validVKN(d) ? null : 'Vergi kimlik no geçersiz; numarayı kontrol edin.'
  }
  if (d.length === 10) return validVKN(d) ? null : 'Vergi kimlik no geçersiz; numarayı kontrol edin.'
  if (d.length === 11) return validTCKN(d) ? null : 'T.C. Kimlik No geçersiz; numarayı kontrol edin.'
  return '10 haneli vergi kimlik no ya da 11 haneli T.C. Kimlik No girin.'
}

// --- form ---

export const EMPTY_PAYMENT_ACCOUNT: PaymentAccountInput = {
  type: '',
  legal_company_title: '',
  tax_office: '',
  tax_number: '',
  identity_number: '',
  contact_name: '',
  contact_surname: '',
  iban: '',
  gsm_number: '',
  email: '',
  address: '',
}

/** Sunucudaki hesabı forma çevirir (IBAN gruplu gösterilir). */
export function toPaymentForm(a: PaymentAccount | undefined | null): PaymentAccountInput {
  if (!a) return { ...EMPTY_PAYMENT_ACCOUNT }
  return {
    type: a.type ?? '',
    legal_company_title: a.legal_company_title ?? '',
    tax_office: a.tax_office ?? '',
    tax_number: a.tax_number ?? '',
    identity_number: a.identity_number ?? '',
    contact_name: a.contact_name ?? '',
    contact_surname: a.contact_surname ?? '',
    iban: formatIBAN(a.iban ?? ''),
    gsm_number: a.gsm_number ?? '',
    email: a.email ?? '',
    address: a.address ?? '',
  }
}

/** PUT gövdesi: kırpılmış alanlar, boşluksuz IBAN, yalnız rakam kimlik/vergi no. */
export function toPaymentPayload(f: PaymentAccountInput): PaymentAccountInput {
  return {
    type: f.type,
    legal_company_title: f.legal_company_title.trim(),
    tax_office: f.tax_office.trim(),
    tax_number: digitsOnly(f.tax_number),
    identity_number: digitsOnly(f.identity_number),
    contact_name: f.contact_name.trim(),
    contact_surname: f.contact_surname.trim(),
    iban: normalizeIBAN(f.iban),
    gsm_number: f.gsm_number.trim(),
    email: f.email.trim(),
    address: f.address.trim(),
  }
}

/** Türün gerektirdiği alanlar (formda gösterilecekler). */
export function needsCompanyFields(type: PaymentAccountType | ''): boolean {
  return type === 'PRIVATE_COMPANY' || type === 'LIMITED_OR_JOINT_STOCK_COMPANY'
}

/**
 * Sunucunun sırasıyla ilk hatayı döner (yoksa null). Mesajlar dtm/iyzico.go'dakilerle
 * aynıdır; e-posta biçimi burada ek olarak denetlenir.
 */
export function validatePaymentAccount(input: PaymentAccountInput): string | null {
  const f = toPaymentPayload(input)
  if (!f.type) return 'Hesap türünü seçin.'
  const required: [string, string][] = [
    [f.email, 'E-posta'],
    [f.gsm_number, 'Cep telefonu'],
    [f.address, 'Adres'],
    [f.iban, 'IBAN'],
    [f.contact_name, 'Yetkili adı'],
    [f.contact_surname, 'Yetkili soyadı'],
  ]
  for (const [v, what] of required) if (!v) return `${what} gerekli.`
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return 'Geçerli bir e-posta adresi girin.'
  if (!validTRIBAN(f.iban)) return 'IBAN geçerli bir TR IBAN değil.'
  if (f.type === 'PERSONAL') {
    if (!validTCKN(f.identity_number)) return 'Şahıs hesabı için geçerli bir T.C. Kimlik No gerekli.'
    return null
  }
  if (!f.legal_company_title) return 'Ticari unvan gerekli.'
  if (!f.tax_office) return 'Vergi dairesi gerekli.'
  if (f.type === 'LIMITED_OR_JOINT_STOCK_COMPANY' && !validVKN(f.tax_number)) {
    return 'Limited/anonim şirket için geçerli bir vergi kimlik no (10 hane) gerekli.'
  }
  if (f.type === 'PRIVATE_COMPANY') {
    if (f.tax_number && !validVKN(f.tax_number) && !validTCKN(f.tax_number)) return 'Vergi no geçersiz.'
    if (!validTCKN(f.identity_number)) return "Şahıs şirketi için işletme sahibinin T.C. Kimlik No'su gerekli."
  }
  return null
}
