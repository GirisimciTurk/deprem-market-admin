import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { KeyRound, Copy } from 'lucide-react'
import Badge from '../../components/ui/Badge'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/toast-context'
import { api } from '../../lib/api'
import { toMajor, toMinor } from '../../lib/format'
import type { Seller, SellerStatus, InviteResult } from './seller-detail-types'
import { Section, Grid, Field } from './seller-detail-ui'

interface SettingsForm {
  name: string
  legal_name: string
  email: string
  phone: string
  description: string
  logo: string
  tax_number: string
  tax_office: string
  iban: string
  account_holder: string
  /** Yüzde (arayüz); baz puan olarak gönderilir. */
  commission_rate: number
  /** TL (arayüz); boş = kargo ücretli. Kuruş olarak gönderilir. */
  free_shipping: string
  status: SellerStatus
  featured: boolean
}

export function SettingsTab({ seller, accountCount, onSaved }: { seller: Seller; accountCount: number; onSaved: () => void }) {
  const { notify } = useToast()
  const [inviteLink, setInviteLink] = useState<string | null>(null)
  const [inviteEmail, setInviteEmail] = useState(seller.email)
  const [confirmInvite, setConfirmInvite] = useState(false)
  const [form, setForm] = useState<SettingsForm>({
    name: seller.name,
    legal_name: seller.legal_name,
    email: seller.email,
    phone: seller.phone,
    description: seller.description,
    logo: seller.logo,
    tax_number: seller.tax_number,
    tax_office: seller.tax_office,
    iban: seller.iban,
    account_holder: seller.account_holder,
    commission_rate: seller.commission_rate_bps / 100,
    free_shipping: seller.free_shipping_threshold == null ? '' : String(toMajor(seller.free_shipping_threshold)),
    status: seller.status,
    featured: seller.featured,
  })

  const save = useMutation({
    mutationFn: async () => {
      const raw = form.free_shipping.trim().replace(',', '.')
      await api.patch<Seller>(`/admin/v1/marketplace/sellers/${seller.id}`, {
        name: form.name.trim(),
        legal_name: form.legal_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        description: form.description.trim(),
        logo: form.logo.trim(),
        tax_number: form.tax_number.trim(),
        tax_office: form.tax_office.trim(),
        iban: form.iban.replace(/\s+/g, '').toUpperCase(),
        account_holder: form.account_holder.trim(),
        free_shipping_threshold: raw === '' ? null : toMinor(Number(raw)),
        // default_carrier gönderilmez: kargo firması seçimi şimdilik kilitli (herkes
        // platformun anlaşmalı Yurtiçi kargosuyla gönderir), mevcut değer korunur.
        ...(seller.is_house ? {} : { commission_rate_bps: Math.round(Number(form.commission_rate) * 100) }),
      })
      if (form.status !== seller.status) {
        await api.post(`/admin/v1/marketplace/sellers/${seller.id}/status`, { status: form.status })
      }
      if (form.featured !== seller.featured) {
        await api.post(`/admin/v1/marketplace/sellers/${seller.id}/featured`, { featured: form.featured })
      }
    },
    onSuccess: () => { notify('Satıcı bilgileri kaydedildi.'); onSaved() },
    onError: (e: Error) => { notify(e.message, 'error'); onSaved() },
  })

  const invite = useMutation({
    mutationFn: () =>
      api.post<InviteResult>(`/admin/v1/marketplace/sellers/${seller.id}/users`, {
        email: inviteEmail.trim(),
        is_owner: true,
      }),
    onSuccess: (r) => {
      setConfirmInvite(false)
      setInviteLink(r.reset_link ?? null)
      notify(r.invited
        ? 'Mağaza sahibi davet edildi; şifre belirleme bağlantısı e-posta ile gönderildi.'
        : 'Hesap zaten vardı; yetkisi mağaza sahibi olarak güncellendi.')
      onSaved()
    },
    onError: (e: Error) => { setConfirmInvite(false); notify(e.message, 'error') },
  })

  function set<K extends keyof SettingsForm>(k: K, v: SettingsForm[K]) {
    setForm((f) => ({ ...f, [k]: v }))
  }

  function submit() {
    if (!form.name.trim()) { notify('Satıcı adı zorunludur.', 'error'); return }
    const rate = Number(form.commission_rate)
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) { notify('Komisyon oranı 0 ile 100 arasında olmalıdır.', 'error'); return }
    const fs = form.free_shipping.trim().replace(',', '.')
    if (fs !== '' && (!Number.isFinite(Number(fs)) || Number(fs) < 0)) { notify('Ücretsiz kargo eşiği geçerli bir tutar olmalıdır.', 'error'); return }
    save.mutate()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: 880 }}>
      <Section title="Mağaza Bilgileri">
        <Grid>
          <Field label="Satıcı Adı *"><input value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Yasal Unvan"><input value={form.legal_name} onChange={(e) => set('legal_name', e.target.value)} placeholder="Ticari unvan" /></Field>
          <Field label="E-posta"><input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Telefon"><input value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="05XX XXX XX XX" /></Field>
          <Field label="Logo URL"><input value={form.logo} onChange={(e) => set('logo', e.target.value)} placeholder="https://..." /></Field>
          <Field label="Durum">
            <select value={form.status} onChange={(e) => set('status', e.target.value as SellerStatus)}>
              <option value="pending">Beklemede</option>
              <option value="active">Aktif</option>
              <option value="suspended">Askıda</option>
            </select>
          </Field>
          <Field label="Mağazada Öne Çıkar">
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) => set('featured', e.target.checked)}
              />
              Mağazalar dizininde "Öne Çıkan Satıcılar" arasında göster
            </label>
          </Field>
        </Grid>
        <Field label="Mağaza Açıklaması">
          <textarea rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Mağaza hakkında kısa tanıtım..." />
        </Field>
      </Section>

      <Section title="Komisyon & Kargo">
        <Grid>
          <Field label={seller.is_house ? 'Sabit Komisyon Oranı (%) — ana mağaza %0' : 'Sabit Komisyon Oranı (%) — standart %8 + KDV'}>
            <input type="number" min={0} max={100} step={0.5} value={form.commission_rate} disabled={seller.is_house}
              onChange={(e) => set('commission_rate', Number(e.target.value))} />
          </Field>
          <Field label="Varsayılan Kargo Firması">
            <input type="text" value="Yurtiçi Kargo (anlaşmalı — seçim kapalı)" disabled readOnly />
          </Field>
          <Field label="Ücretsiz Kargo Eşiği (₺)">
            <input type="text" inputMode="decimal" value={form.free_shipping} onChange={(e) => set('free_shipping', e.target.value)}
              placeholder="Boş = kargo ücretli, 0 = her zaman ücretsiz" />
          </Field>
        </Grid>
        <p className="muted" style={{ fontSize: '0.78rem', marginTop: '-4px' }}>
          Standart komisyon tüm kategorilerde %8 + KDV'dir. İstisnai bir kategori kuralı olan ürünlerde o kural önceliklidir; kural yoksa bu sabit oran uygulanır.
          Ücretsiz kargo eşiği müşterinin bu satıcının ürünleri için ödeyeceği kargo ücretini belirler: sepetteki her
          satıcının ürünleri ayrı bir koli sayılır ve desi tarifesine göre ücretlendirilir. Satıcının ürünlerinin ara
          toplamı eşiğe ulaşırsa o satıcının kargosu müşteriye ücretsizdir ve kargo maliyetini satıcı üstlenir.
          Boş bırakılırsa kargo her zaman ücretli, 0 girilirse her zaman ücretsizdir.
        </p>
      </Section>

      <Section title="Ödeme / Fatura Bilgileri">
        <Grid>
          <Field label="Vergi / TC No"><input value={form.tax_number} onChange={(e) => set('tax_number', e.target.value)} /></Field>
          <Field label="Vergi Dairesi"><input value={form.tax_office} onChange={(e) => set('tax_office', e.target.value)} /></Field>
          <Field label="IBAN"><input value={form.iban} onChange={(e) => set('iban', e.target.value)} placeholder="TR.." /></Field>
          <Field label="Hesap Sahibi"><input value={form.account_holder} onChange={(e) => set('account_holder', e.target.value)} /></Field>
        </Grid>
        <p className="muted" style={{ fontSize: '0.78rem', marginTop: '-4px' }}>
          Buradaki değişiklik iyzico'ya iletilmez. Ödemelerde kullanılan iyzico alt üye bilgileri (IBAN dahil)
          "Ödeme Hesabı (iyzico)" sekmesinden düzenlenir ve oradan iyzico'ya gönderilir.
        </p>
      </Section>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn btn--primary" onClick={submit} disabled={save.isPending}>
          {save.isPending ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
        </button>
      </div>

      <Section title="Satıcı Paneli Girişi">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <Badge status={accountCount > 0 ? { label: `${accountCount} Panel Hesabı`, variant: 'success' } : { label: 'Giriş Yok', variant: 'warning' }} />
          <span className="muted" style={{ fontSize: '0.84rem' }}>
            {accountCount > 0
              ? 'Mağazanın panel hesabı var. Ekip üyelerini ve şifre yenilemeyi mağaza sahibi kendi panelinden yönetir.'
              : 'Mağazanın henüz panel hesabı yok. Mağaza sahibini e-posta ile davet edin.'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Mağaza sahibinin e-postası">
            <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="sahip@firma.com" style={{ minWidth: 260 }} />
          </Field>
          <button
            className="btn btn--primary"
            disabled={invite.isPending || !inviteEmail.includes('@')}
            onClick={() => setConfirmInvite(true)}
          >
            <KeyRound size={16} /> {invite.isPending ? 'Gönderiliyor...' : 'Mağaza Sahibini Davet Et'}
          </button>
        </div>
        {inviteLink && (
          <div style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '14px 16px' }}>
            <div className="muted" style={{ fontSize: '0.76rem', marginBottom: '6px' }}>
              Şifre belirleme bağlantısı (72 saat geçerli, tek kullanımlık; e-posta ulaşmazsa elle iletebilirsiniz):
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <code style={{ background: '#0f172a', color: '#fff', padding: '5px 12px', borderRadius: '6px', fontSize: '0.78rem', wordBreak: 'break-all', flex: 1 }}>{inviteLink}</code>
              <button className="btn btn--secondary btn--icon btn--sm" title="Kopyala"
                onClick={() => { navigator.clipboard?.writeText(inviteLink); notify('Bağlantı kopyalandı.') }}>
                <Copy size={14} />
              </button>
            </div>
          </div>
        )}
      </Section>

      {confirmInvite && (
        <ConfirmDialog
          title="Mağaza Sahibini Davet Et"
          message={`${inviteEmail.trim()} adresine mağaza sahibi hesabı açılıp şifre belirleme bağlantısı gönderilecek. Devam edilsin mi?`}
          confirmLabel="Davet Et"
          loading={invite.isPending}
          onConfirm={() => invite.mutate()}
          onCancel={() => setConfirmInvite(false)}
        />
      )}
    </div>
  )
}
