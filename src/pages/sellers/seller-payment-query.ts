import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { PaymentAccount } from '../../lib/types'

/** Satıcının ödeme hesabı sorgusu: sekme ve detay başlığındaki rozet aynı anahtarı paylaşır. */
export const paymentAccountKey = (sellerId: string) => ['seller-payment-account', sellerId]

/** GET /admin/v1/marketplace/sellers/{id}/payment-account */
export function useSellerPaymentAccount(sellerId: string) {
  return useQuery({
    queryKey: paymentAccountKey(sellerId),
    queryFn: () => api.get<PaymentAccount>(`/admin/v1/marketplace/sellers/${sellerId}/payment-account`),
    enabled: !!sellerId,
  })
}
