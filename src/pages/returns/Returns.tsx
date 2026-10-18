import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Undo2, Eye, RotateCcw, Store, XCircle, Gavel } from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import Modal from '../../components/ui/Modal'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Pagination from '../../components/ui/Pagination'
import { Spinner, LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api, type Page } from '../../lib/api'
import type { OrderView } from '../../lib/types'
import { returnStatus } from '../../lib/statusLabels'
import { useIdempotencyKey } from '../../lib/useIdempotencyKey'
import { formatDate, formatMoney, toMinor } from '../../lib/format'

const LIMIT = 20

const STATUS_OPTIONS = [
  { value: '', label: 'Tümü' },
  { value: 'requested', label: 'Bekleyen (Satıcıda)' },
  { value: 'received', label: 'Teslim Alındı' },
  { value: 'rejected', label: 'Satıcı Reddetti' },
  { value: 'refunded', label: 'Ücret İade Edildi' },
  { value: 'canceled', label: 'İptal' },
]

/** One seller's share of a return (GET /admin/v1/marketplace/returns). Amounts in kuruş. */
interface ReturnRow {
  id: string
  return_id: string
  order_id: string
  seller_order_id: string
  seller_id: string
  status: string
  /** The return names lines of more than one seller; only the operator can receive it. */
  mixed: boolean
  quantity: number
  sold_for: number
  commission_share: number
  refunded_amount: number
  reject_reason: string
  created_at: string
  seller: { id: string; name: string; handle: string } | null
  payment: { captured_amount: number; refunded_amount: number; currency_code: string } | null
}

/** gobit's return record (GET /admin/v1/orders/{id}/returns/{returnId}). */
interface CoreReturn {
  id: string
  reason?: string
  note?: string
  lines?: { order_line_item_id: string; quantity: number }[]
}

type Pending = 'accept' | 'uphold' | 'refund' | null

const refundableLeft = (r: ReturnRow | null) =>
  r?.payment ? Math.max(0, r.payment.captured_amount - r.payment.refunded_amount) : 0

export default function Returns() {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [offset, setOffset] = useState(0)
  const [statusFilter, setStatusFilter] = useState('')
  const [selected, setSelected] = useState<ReturnRow | null>(null)
  const [pending, setPending] = useState<Pending>(null)
  const [refundAmount, setRefundAmount] = useState('')

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['seller-returns', offset, statusFilter],
    queryFn: () =>
      api.get<Page<ReturnRow>>('/admin/v1/marketplace/returns', {
        limit: LIMIT,
        offset,
        status: statusFilter || undefined,
      }),
    placeholderData: keepPreviousData,
  })

  // Detay: siparişin kendisi (numara, müşteri, kalemler) ve gobit'teki iade kaydı (gerekçe, kalemler).
  const orderQ = useQuery({
    queryKey: ['order', selected?.order_id],
    queryFn: () => api.get<OrderView>(`/admin/v1/orders/${selected!.order_id}`),
    enabled: !!selected,
  })
  const coreReturnQ = useQuery({
    queryKey: ['order-return', selected?.return_id],
    queryFn: () => api.get<CoreReturn>(`/admin/v1/orders/${selected!.order_id}/returns/${selected!.return_id}`),
    enabled: !!selected,
    retry: false,
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['seller-returns'] })
  const done = () => {
    refresh()
    setSelected(null)
    setPending(null)
    setRefundAmount('')
  }

  const arbitrateMutation = useMutation({
    mutationFn: ({ ret, decision }: { ret: ReturnRow; decision: 'accept' | 'uphold_reject' }) =>
      api.post(`/admin/v1/marketplace/returns/${ret.id}/arbitrate`, { decision }),
    onSuccess: (_r, vars) => {
      notify(
        vars.decision === 'accept'
          ? 'İade satıcı adına teslim alındı ve müşteriye ücret iadesi yapıldı.'
          : 'Satıcının reddi kesinleşti; iade kapatıldı.'
      )
      done()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  // Aynı iade denemesi tekrarlanırsa aynı anahtar gider; gobit ikinci kez iade yapmaz.
  const refundKey = useIdempotencyKey()
  const refundMutation = useMutation({
    mutationFn: ({ ret, amount }: { ret: ReturnRow; amount?: number }) => {
      const body = { order_id: ret.order_id, ...(amount ? { amount } : {}) }
      return api.post('/admin/v1/marketplace/order-refunds', body, refundKey.optionsFor(body))
    },
    onSettled: (_d, e) => refundKey.settle(e),
    onSuccess: () => {
      notify('Para iadesi yapıldı. Siparişin satıcı ödemeleri bekletmeye alındı.')
      done()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const busy = arbitrateMutation.isPending || refundMutation.isPending
  const returns = data?.items ?? []
  const order = orderQ.data
  const cur = selected?.payment?.currency_code ?? order?.currency_code
  const displayNo = order ? `#${order.display_id}` : ''
  const lineTitle = (lineId: string) => {
    const it = order?.items?.find((i) => i.id === lineId)
    return it ? it.product_title || it.title : 'Ürün'
  }
  const canArbitrate = selected && (selected.status === 'requested' || selected.status === 'rejected')

  return (
    <>
      <Header
        title="İadeler"
        subtitle="Tüm satıcıların iade taleplerini izleyin; gerekirse hakem olarak müdahale edin"
      />
      <div style={{ padding: '24px' }}>
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: 200 }}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <LoadingState label="İadeler yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : returns.length === 0 ? (
          <EmptyState
            icon={<Undo2 size={26} />}
            title="İade yok"
            description={statusFilter ? 'Bu duruma uygun iade bulunmuyor.' : 'Henüz hiç iade talebi oluşturulmamış.'}
          />
        ) : (
          <>
            <div
              className="table-container"
              style={{ opacity: isFetching ? 0.6 : 1, transition: 'opacity 0.15s' }}
            >
              <table>
                <thead>
                  <tr>
                    <th>Satıcı</th>
                    <th>Adet</th>
                    <th>Durum</th>
                    <th>Satış Tutarı</th>
                    <th>Tarih</th>
                    <th style={{ textAlign: 'right' }}>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {returns.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.875rem' }}>
                          <Store size={13} className="muted" /> {r.seller?.name ?? <span className="muted">—</span>}
                        </span>
                        {r.mixed && (
                          <div className="muted" style={{ fontSize: '0.74rem' }}>Birden çok satıcılı iade</div>
                        )}
                      </td>
                      <td className="nowrap">{r.quantity}</td>
                      <td>
                        <Badge status={returnStatus(r.status)} />
                      </td>
                      <td className="nowrap">{formatMoney(r.sold_for, r.payment?.currency_code)}</td>
                      <td className="nowrap muted" style={{ fontSize: '0.8rem' }}>
                        {formatDate(r.created_at)}
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          <button className="btn btn--secondary btn--sm" onClick={() => setSelected(r)}>
                            <Eye size={15} /> Detay
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination offset={offset} limit={LIMIT} count={data?.total ?? 0} onChange={setOffset} />
          </>
        )}
      </div>

      {selected && (
        <Modal
          title={`İade · Sipariş ${displayNo}`}
          size="md"
          onClose={() => setSelected(null)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 10, flexWrap: 'wrap' }}>
              <div className="row-actions">
                {canArbitrate && (
                  <button className="btn btn--primary" disabled={busy} onClick={() => setPending('accept')}>
                    {busy ? <Spinner size={14} /> : <Gavel size={15} />} Satıcı Adına Kabul Et
                  </button>
                )}
                {selected.status === 'rejected' && (
                  <button
                    className="btn btn--secondary"
                    style={{ color: 'var(--accent-danger)' }}
                    disabled={busy}
                    onClick={() => setPending('uphold')}
                  >
                    <XCircle size={15} /> Reddi Kesinleştir
                  </button>
                )}
                {refundableLeft(selected) > 0 && (
                  <button className="btn btn--secondary" disabled={busy} onClick={() => setPending('refund')}>
                    {busy ? <Spinner size={14} /> : <RotateCcw size={15} />} Manuel Para İadesi
                  </button>
                )}
              </div>
              <button className="btn btn--secondary" onClick={() => setSelected(null)}>
                Kapat
              </button>
            </div>
          }
        >
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
            <Badge status={returnStatus(selected.status)} />
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.85rem' }} className="muted">
              <Store size={13} /> {selected.seller?.name}
            </span>
            <span className="muted" style={{ marginLeft: 'auto', fontSize: '0.8rem' }}>
              {formatDate(selected.created_at)}
            </span>
          </div>

          {order?.email && (
            <div className="muted" style={{ fontSize: '0.82rem', marginBottom: 12 }}>
              Müşteri: {order.email}
            </div>
          )}

          {coreReturnQ.data?.reason && (
            <div className="card" style={{ marginBottom: 14, padding: '12px 14px', fontSize: '0.86rem' }}>
              <strong>Müşterinin İade Gerekçesi: </strong>
              {coreReturnQ.data.reason}
            </div>
          )}

          {selected.status === 'rejected' && selected.reject_reason && (
            <div
              className="card"
              style={{ marginBottom: 14, padding: '12px 14px', color: 'var(--accent-danger)', fontSize: '0.86rem' }}
            >
              <strong>Satıcının Ret Gerekçesi: </strong>
              {selected.reject_reason}
            </div>
          )}

          <div className="card">
            <h4 style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: 12 }}>
              İade Edilen Ürünler
            </h4>
            {orderQ.isLoading || coreReturnQ.isLoading ? (
              <LoadingState label="Yükleniyor..." />
            ) : (coreReturnQ.data?.lines ?? []).length === 0 ? (
              <div className="muted" style={{ fontSize: '0.84rem' }}>{selected.quantity} adet</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {(coreReturnQ.data?.lines ?? []).map((l) => (
                  <div key={l.order_line_item_id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ flex: 1, fontSize: '0.875rem' }}>{lineTitle(l.order_line_item_id)}</div>
                    <div className="muted nowrap" style={{ fontSize: '0.82rem' }}>x{l.quantity}</div>
                  </div>
                ))}
              </div>
            )}
            {selected.mixed && (
              <p className="muted" style={{ fontSize: '0.76rem', marginTop: 10, marginBottom: 0 }}>
                Bu iade birden çok satıcının ürününü içeriyor; satıcı tek başına teslim alamaz, karar operatöründür.
              </p>
            )}
          </div>

          <div
            className="card"
            style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.86rem' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Satış tutarı (bu satıcının payı)</span>
              <span style={{ fontWeight: 600 }}>{formatMoney(selected.sold_for, cur)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }} className="muted">
              <span>Komisyon payı / iade edilen</span>
              <span>{formatMoney(selected.commission_share, cur)} / {formatMoney(selected.refunded_amount, cur)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border-primary)', paddingTop: 6 }} className="muted">
              <span>İade edilebilir kalan (sipariş)</span>
              <span>{selected.payment ? formatMoney(refundableLeft(selected), cur) : 'Okunamadı'}</span>
            </div>
          </div>

          <p className="muted" style={{ fontSize: '0.78rem', marginTop: 14, lineHeight: 1.6 }}>
            {selected.status === 'received' || selected.status === 'refunded'
              ? 'Bu iade teslim alınmış; stok geri eklenmiş, müşteriye ücret iadesi yapılmış ve satıcı bakiyesinden düşülmüştür.'
              : selected.status === 'rejected'
              ? 'Satıcı bu iadeyi reddetti. Müşteri haklıysa "Satıcı Adına Kabul Et" ile iadeyi onaylayıp ücret iadesi yapabilir; satıcı haklıysa "Reddi Kesinleştir" ile kapatabilirsiniz.'
              : selected.status === 'canceled'
              ? 'Bu iade kapatılmış.'
              : 'İade satıcının onayını bekliyor. Gerekirse hakem olarak satıcı adına kabul edebilirsiniz (teslim al + ücret iadesi).'}
          </p>

          {pending === 'accept' && (
            <ConfirmDialog
              title="Satıcı Adına Kabul Et"
              message={`Sipariş ${displayNo} iadesi satıcı adına teslim alınacak: stok geri eklenecek, müşteriye ücret iadesi yapılacak ve satıcı bakiyesinden düşülecek. Onaylıyor musunuz?`}
              confirmLabel="Satıcı Adına Kabul Et"
              loading={busy}
              onConfirm={() => arbitrateMutation.mutate({ ret: selected, decision: 'accept' })}
              onCancel={() => setPending(null)}
            />
          )}

          {pending === 'uphold' && (
            <ConfirmDialog
              title="Reddi Kesinleştir"
              message={`Sipariş ${displayNo} iadesinde satıcının reddi kesinleşecek: müşteriye ücret iadesi YAPILMAZ, stok geri eklenmez. Emin misiniz?`}
              confirmLabel="Reddi Kesinleştir"
              danger
              loading={busy}
              onConfirm={() => arbitrateMutation.mutate({ ret: selected, decision: 'uphold_reject' })}
              onCancel={() => setPending(null)}
            />
          )}

          {pending === 'refund' && (
            <ConfirmDialog
              title="Manuel Para İadesi"
              message={`Sipariş ${displayNo} için iade tutarını girin. İade edilebilir kalan: ${formatMoney(
                refundableLeft(selected),
                cur
              )}. Boş bırakırsanız kalanın tamamı iade edilir. Bu iade bir satıcıya bağlanmaz: siparişin satıcı ödemeleri bekletmeye alınır.`}
              confirmLabel="İadeyi Onayla"
              danger
              loading={busy}
              onConfirm={() => {
                const tl = parseFloat(refundAmount.replace(',', '.'))
                const amount = refundAmount.trim() && !Number.isNaN(tl) && tl > 0 ? toMinor(tl) : undefined
                const rem = refundableLeft(selected)
                if (amount && amount > rem) {
                  notify(`Girilen tutar iade edilebilir kalandan (${formatMoney(rem, cur)}) fazla.`, 'error')
                  return
                }
                refundMutation.mutate({ ret: selected, amount })
              }}
              onCancel={() => {
                setPending(null)
                setRefundAmount('')
              }}
            >
              <div style={{ marginTop: 14 }}>
                <label htmlFor="admin-refund-amount" style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-tertiary)', marginBottom: 6 }}>
                  İade Tutarı (₺) — boş = tamamı
                </label>
                <input
                  id="admin-refund-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  placeholder={(refundableLeft(selected) / 100).toFixed(2)}
                  disabled={busy}
                  style={{ width: '100%' }}
                />
              </div>
            </ConfirmDialog>
          )}
        </Modal>
      )}
    </>
  )
}
