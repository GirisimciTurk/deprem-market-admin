import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Clock, CircleDashed } from 'lucide-react'
import { Badge } from './ui/Badge'
import { formatDate } from '../lib/format'
import { paymentAccountStatus, paymentAccountTypeLabel } from '../lib/payment-account'
import type { PaymentAccount } from '../lib/types'

/*
 * Ödeme hesabının iyzico durumu: Eksik / Kaydediliyor / Hazır / Hata. Satıcı
 * panelinde ve operatör panelinde (hitap `owner` ile değişir) aynı kart.
 */

const TONE = {
  missing: { color: 'var(--accent-warning)', bg: 'var(--accent-warning-light)', Icon: CircleDashed },
  pending: { color: 'var(--accent-info)', bg: 'var(--accent-info-light)', Icon: Clock },
  ready: { color: 'var(--accent-success)', bg: 'var(--accent-success-light)', Icon: CheckCircle2 },
  error: { color: 'var(--accent-danger)', bg: 'var(--accent-danger-light)', Icon: AlertTriangle },
} as const

export function PaymentAccountStatusCard({
  account,
  owner = 'seller',
  actions,
}: {
  account: PaymentAccount
  owner?: 'seller' | 'operator'
  actions?: ReactNode
}) {
  const status = account.status in TONE ? account.status : 'missing'
  const { color, bg, Icon } = TONE[status]
  const you = owner === 'seller'

  let title: string
  let body: ReactNode
  switch (status) {
    case 'ready':
      title = you ? 'iyzico alt üye kaydınız tamam' : 'iyzico alt üye kaydı tamam'
      body = you
        ? 'Ürünleriniz satılabilir; ödemeler iyzico üzerinden alınır ve payınız bu hesaba aktarılır.'
        : 'Satıcının ürünleri satılabilir; hakedişleri iyzico bu hesaba aktarır.'
      break
    case 'pending':
      title = 'Kaydediliyor'
      body = you
        ? 'Bilgileriniz kaydedildi ancak iyzico kaydı henüz tamamlanmadı. Tamamlanınca ürünleriniz satılabilir; gerekirse platform ekibi kaydı yeniden gönderir.'
        : 'Bilgiler kaydedildi ancak iyzico’ya henüz iletilmedi (iyzico bu sunucuda yapılandırılmamış olabilir).'
      break
    case 'error':
      title = 'iyzico kaydı reddetti'
      body = (
        <>
          <span style={{ display: 'block', fontWeight: 600, color, wordBreak: 'break-word' }}>
            {account.error || 'iyzico bir hata bildirdi.'}
          </span>
          <span style={{ display: 'block', marginTop: 4 }}>
            {you
              ? 'Bilgilerinizi düzeltip yeniden kaydedin; kayıt iyzico’ya tekrar gönderilir.'
              : 'Bilgileri düzeltip kaydedin ya da iyzico’ya yeniden gönderin.'}
          </span>
        </>
      )
      break
    default:
      title = you ? 'Ödeme bilgileriniz eksik' : 'Ödeme hesabı eksik'
      body = you
        ? 'Aşağıdaki bilgileri doldurup kaydedin; mağazanız iyzico’ya alt üye olarak kaydedilir. Kayıt tamamlanana kadar ürünleriniz satılamaz.'
        : 'Satıcı ödeme bilgilerini henüz girmedi; iyzico kaydı olmadan ürünleri satılamaz.'
  }

  return (
    <div
      className="card"
      style={{ display: 'flex', gap: 14, alignItems: 'flex-start', borderLeft: `4px solid ${color}`, padding: '16px 18px' }}
    >
      <span
        style={{
          width: 38,
          height: 38,
          borderRadius: '50%',
          background: bg,
          color,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Icon size={20} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Badge status={paymentAccountStatus(status)} />
          <strong style={{ fontSize: '0.95rem' }}>{title}</strong>
        </div>
        <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>{body}</div>
        {(account.type || account.synced_at || account.submerchant_key) && (
          <div className="muted" style={{ fontSize: '0.76rem', marginTop: 8, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {account.type && <span>Hesap türü: {paymentAccountTypeLabel(account.type)}</span>}
            {account.synced_at && <span>Son iyzico işlemi: {formatDate(account.synced_at)}</span>}
            {!you && account.submerchant_key && (
              <span style={{ wordBreak: 'break-all' }}>
                Alt üye anahtarı: <code>{account.submerchant_key}</code>
              </span>
            )}
          </div>
        )}
      </div>
      {actions && <div style={{ flexShrink: 0 }}>{actions}</div>}
    </div>
  )
}
