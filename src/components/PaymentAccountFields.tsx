import type { CSSProperties, ReactNode } from 'react'
import {
  PAYMENT_ACCOUNT_TYPES,
  digitsOnly,
  formatIBAN,
  ibanHint,
  needsCompanyFields,
  taxNumberHint,
  tcknHint,
} from '../lib/payment-account'
import type { PaymentAccountInput } from '../lib/types'

/*
 * Ödeme hesabı (iyzico alt üye) form alanları: hesap türü seçimi ve türe göre
 * alanlar. Satıcı panelindeki Ödeme Bilgileri sayfası ile operatör panelindeki
 * satıcı "Ödeme Hesabı (iyzico)" sekmesi aynı bileşeni kullanır (her panelde
 * bir kopya); stiller satır içidir ki iki panelde de aynı görünsün.
 */

const labelStyle: CSSProperties = {
  display: 'block',
  fontSize: '0.8rem',
  fontWeight: 600,
  color: 'var(--text-secondary)',
  marginBottom: 6,
}
const helpStyle: CSSProperties = { fontSize: '0.76rem', marginTop: 4, color: 'var(--text-tertiary)' }
const errStyle: CSSProperties = { fontSize: '0.76rem', marginTop: 4, color: 'var(--accent-danger)' }
const grid2: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }

function FieldBox({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string
  label: string
  help?: ReactNode
  error?: string | null
  children: ReactNode
}) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={labelStyle} htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? <p style={errStyle}>{error}</p> : help ? <p style={helpStyle}>{help}</p> : null}
    </div>
  )
}

export function PaymentAccountFields({
  value,
  onChange,
  disabled,
  owner = 'seller',
}: {
  value: PaymentAccountInput
  onChange: (next: PaymentAccountInput) => void
  disabled?: boolean
  /** Metinlerin hitabı: satıcının kendisi ("sizin") ya da operatör ("satıcının"). */
  owner?: 'seller' | 'operator'
}) {
  const set = <K extends keyof PaymentAccountInput>(k: K, v: PaymentAccountInput[K]) => onChange({ ...value, [k]: v })
  const t = value.type
  const company = needsCompanyFields(t)
  const you = owner === 'seller'

  const ibanHelp =
    t === 'PERSONAL'
      ? you
        ? 'IBAN, yukarıdaki ad soyadla sizin adınıza açılmış bir hesaba ait olmalı; iyzico başkasına ait IBAN’ı kabul etmez.'
        : 'IBAN, satıcının kendi adına (yukarıdaki ad soyad) açılmış bir hesaba ait olmalı; iyzico başkasına ait IBAN’ı kabul etmez.'
      : 'IBAN, ticari unvanla aynı adı taşıyan şirket hesabına ait olmalı; iyzico unvanla eşleşmeyen IBAN’ı reddeder.'

  return (
    <div>
      <div role="radiogroup" aria-label="Hesap türü" style={{ ...grid2, gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', marginBottom: 20 }}>
        {PAYMENT_ACCOUNT_TYPES.map((o) => {
          const active = t === o.value
          return (
            <label
              key={o.value}
              style={{
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
                padding: '12px 14px',
                borderRadius: 'var(--radius-md, 8px)',
                border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                background: active ? 'var(--accent-primary-light, var(--bg-secondary))' : 'transparent',
                cursor: disabled ? 'default' : 'pointer',
              }}
            >
              <input
                type="radio"
                name="payment-account-type"
                value={o.value}
                checked={active}
                disabled={disabled}
                onChange={() => set('type', o.value)}
                style={{ width: 'auto', marginTop: 3, flexShrink: 0 }}
              />
              <span>
                <strong style={{ fontSize: '0.9rem' }}>{o.label}</strong>
                <span style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                  {o.hint}
                </span>
              </span>
            </label>
          )
        })}
      </div>

      {!t ? (
        <p className="muted" style={{ fontSize: '0.86rem', marginBottom: 8 }}>
          {you ? 'Devam etmek için hesap türünüzü seçin.' : 'Devam etmek için satıcının hesap türünü seçin.'}
        </p>
      ) : (
        <>
          {company && (
            <>
              <FieldBox id="pa-title" label="Ticari Unvan" help="Vergi levhasındaki tam unvan.">
                <input
                  id="pa-title"
                  type="text"
                  value={value.legal_company_title}
                  onChange={(e) => set('legal_company_title', e.target.value)}
                  placeholder={t === 'PRIVATE_COMPANY' ? 'ör. Ali Veli Ticaret' : 'ör. Deneme Teknoloji Ltd. Şti.'}
                  disabled={disabled}
                />
              </FieldBox>
              <div style={grid2}>
                <FieldBox id="pa-office" label="Vergi Dairesi">
                  <input
                    id="pa-office"
                    type="text"
                    value={value.tax_office}
                    onChange={(e) => set('tax_office', e.target.value)}
                    placeholder="ör. Çankaya"
                    disabled={disabled}
                  />
                </FieldBox>
                <FieldBox
                  id="pa-tax"
                  label={t === 'LIMITED_OR_JOINT_STOCK_COMPANY' ? 'Vergi Kimlik No (VKN)' : 'Vergi No (opsiyonel)'}
                  help={
                    t === 'LIMITED_OR_JOINT_STOCK_COMPANY'
                      ? 'Şirketin 10 haneli vergi kimlik numarası.'
                      : '10 haneli VKN ya da 11 haneli T.C. Kimlik No.'
                  }
                  error={taxNumberHint(value.tax_number, t)}
                >
                  <input
                    id="pa-tax"
                    type="text"
                    inputMode="numeric"
                    maxLength={11}
                    value={value.tax_number}
                    onChange={(e) => set('tax_number', digitsOnly(e.target.value))}
                    disabled={disabled}
                  />
                </FieldBox>
              </div>
            </>
          )}

          {t !== 'LIMITED_OR_JOINT_STOCK_COMPANY' && (
            <FieldBox
              id="pa-tckn"
              label={t === 'PRIVATE_COMPANY' ? 'İşletme Sahibinin T.C. Kimlik No’su' : 'T.C. Kimlik No'}
              error={tcknHint(value.identity_number)}
            >
              <input
                id="pa-tckn"
                type="text"
                inputMode="numeric"
                maxLength={11}
                value={value.identity_number}
                onChange={(e) => set('identity_number', digitsOnly(e.target.value))}
                disabled={disabled}
                style={{ maxWidth: 260 }}
              />
            </FieldBox>
          )}

          <div style={grid2}>
            <FieldBox id="pa-name" label={t === 'PERSONAL' ? 'Ad' : 'Yetkili Adı'}>
              <input
                id="pa-name"
                type="text"
                value={value.contact_name}
                onChange={(e) => set('contact_name', e.target.value)}
                disabled={disabled}
              />
            </FieldBox>
            <FieldBox id="pa-surname" label={t === 'PERSONAL' ? 'Soyad' : 'Yetkili Soyadı'}>
              <input
                id="pa-surname"
                type="text"
                value={value.contact_surname}
                onChange={(e) => set('contact_surname', e.target.value)}
                disabled={disabled}
              />
            </FieldBox>
          </div>

          <FieldBox id="pa-iban" label="IBAN" help={ibanHelp} error={ibanHint(value.iban)}>
            <input
              id="pa-iban"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={value.iban}
              onChange={(e) => set('iban', formatIBAN(e.target.value))}
              placeholder="TR00 0000 0000 0000 0000 0000 00"
              disabled={disabled}
              style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', letterSpacing: '0.02em' }}
            />
          </FieldBox>

          <div style={grid2}>
            <FieldBox id="pa-gsm" label="Cep Telefonu">
              <input
                id="pa-gsm"
                type="tel"
                value={value.gsm_number}
                onChange={(e) => set('gsm_number', e.target.value)}
                placeholder="+90 5xx xxx xx xx"
                disabled={disabled}
              />
            </FieldBox>
            <FieldBox id="pa-email" label="E-posta">
              <input
                id="pa-email"
                type="email"
                value={value.email}
                onChange={(e) => set('email', e.target.value)}
                placeholder="ornek@firma.com"
                disabled={disabled}
              />
            </FieldBox>
          </div>

          <FieldBox id="pa-address" label="Adres" help={company ? 'Vergi levhasındaki işletme adresi.' : 'Yerleşim adresi.'}>
            <textarea
              id="pa-address"
              rows={2}
              value={value.address}
              onChange={(e) => set('address', e.target.value)}
              disabled={disabled}
            />
          </FieldBox>
        </>
      )}
    </div>
  )
}
