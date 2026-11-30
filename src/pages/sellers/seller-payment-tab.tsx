import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Save, Send } from 'lucide-react'
import { LoadingState, Spinner } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { PaymentAccountFields } from '../../components/PaymentAccountFields'
import { PaymentAccountStatusCard } from '../../components/PaymentAccountStatusCard'
import { api } from '../../lib/api'
import { toPaymentForm, toPaymentPayload, validatePaymentAccount } from '../../lib/payment-account'
import type { PaymentAccount } from '../../lib/types'
import { Section } from './seller-detail-ui'
import { paymentAccountKey, useSellerPaymentAccount } from './seller-payment-query'

/** "Ödeme Hesabı (iyzico)" sekmesi: durum, iyzico'ya yeniden gönderme ve düzenleme formu. */
export function PaymentTab({ sellerId }: { sellerId: string }) {
  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useSellerPaymentAccount(sellerId)

  if (isLoading) return <LoadingState label="Ödeme hesabı yükleniyor..." />
  if (isError || !data) return <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />

  // Sunucudan her yeni okuma formu baştan kurar (kaydetme, yeniden gönderme, Yenile sonrası).
  return <PaymentAccountEditor key={dataUpdatedAt} sellerId={sellerId} account={data} onReload={() => refetch()} />
}

function PaymentAccountEditor({
  sellerId,
  account,
  onReload,
}: {
  sellerId: string
  account: PaymentAccount
  onReload: () => void
}) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [form, setForm] = useState(() => toPaymentForm(account))
  const base = `/admin/v1/marketplace/sellers/${sellerId}/payment-account`

  const announce = (a: PaymentAccount, saved: boolean) => {
    const prefix = saved ? 'Ödeme hesabı kaydedildi' : 'iyzico kaydı yeniden gönderildi'
    if (a.status === 'ready') notify(`${prefix}; iyzico alt üye kaydı tamam.`, 'success')
    else if (a.status === 'error') notify(`${prefix} ancak iyzico reddetti: ${a.error}`, 'error')
    else notify(`${prefix}; iyzico kaydı henüz tamamlanmadı.`, 'warning')
  }

  const save = useMutation({
    mutationFn: () => api.put<PaymentAccount>(base, toPaymentPayload(form)),
    onSuccess: (a) => {
      qc.setQueryData(paymentAccountKey(sellerId), a)
      qc.invalidateQueries({ queryKey: ['seller-overview', sellerId] })
      announce(a, true)
    },
    // 422'de sunucunun Türkçe mesajı olduğu gibi gösterilir.
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const sync = useMutation({
    mutationFn: () => api.post<PaymentAccount>(`${base}/sync`, {}),
    onSuccess: (a) => {
      qc.setQueryData(paymentAccountKey(sellerId), a)
      announce(a, false)
    },
    onError: (e: Error) => {
      // iyzico reddettiyse sunucu ret mesajını hesaba yazar: kart yenilenince görünür.
      notify(`iyzico'ya gönderilemedi: ${e.message}`, 'error')
      qc.invalidateQueries({ queryKey: paymentAccountKey(sellerId) })
    },
  })

  function submit() {
    const problem = validatePaymentAccount(form)
    if (problem) {
      notify(problem, 'error')
      return
    }
    save.mutate()
  }

  const busy = save.isPending || sync.isPending

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: 880 }}>
      <PaymentAccountStatusCard
        account={account}
        owner="operator"
        actions={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'stretch' }}>
            <button
              className="btn btn--primary btn--sm"
              onClick={() => sync.mutate()}
              disabled={busy || account.status === 'missing'}
              title={account.status === 'missing' ? 'Önce ödeme hesabı bilgileri girilmeli.' : 'Kayıtlı bilgileri iyzico’ya yeniden gönderir.'}
            >
              {sync.isPending ? <Spinner size={14} /> : <Send size={14} />} iyzico'ya yeniden gönder
            </button>
            <button className="btn btn--secondary btn--sm" onClick={onReload} disabled={busy}>
              <RefreshCw size={14} /> Yenile
            </button>
          </div>
        }
      />

      <Section title="Ödeme Hesabı (iyzico)">
        <p className="muted" style={{ fontSize: '0.8rem', marginTop: '-8px' }}>
          Satıcının iyzico alt üye bilgileri. Kaydedince bilgiler hemen iyzico’ya gönderilir; müşteri ödemesini iyzico
          alır, satıcının payını teslim ve iade süresinden sonra platform onaylayınca iyzico bu IBAN’a aktarır.
          Bilgiler resmî kayıtlarla (vergi levhası, kimlik, banka hesabı) birebir aynı olmalıdır.
        </p>
        <PaymentAccountFields value={form} onChange={setForm} disabled={busy} owner="operator" />
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button className="btn btn--primary" onClick={submit} disabled={busy || !form.type}>
            {save.isPending ? <Spinner size={14} /> : <Save size={16} />}{' '}
            {save.isPending ? 'Kaydediliyor...' : 'Kaydet ve iyzico’ya Gönder'}
          </button>
        </div>
      </Section>
    </div>
  )
}
