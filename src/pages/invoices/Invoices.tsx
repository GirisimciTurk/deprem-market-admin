import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Receipt, Search, Eye, Send, Info, ArrowRight, Printer, CheckCircle } from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { LoadingState, Spinner } from '../../components/ui/Spinner'
import { ErrorState, EmptyState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api, ApiError, type Page } from '../../lib/api'
import { formatMoney, formatDate } from '../../lib/format'
import { printInvoice, type PrintableInvoice } from '../../lib/invoice-print'
import type { StatusMeta } from '../../lib/statusLabels'

const LIMIT = 20

type InvoiceType = 'sale' | 'commission'
/** Satış satırı: pending → issued (satıcı numarasını girer). Komisyon belgesi: issued → sent | error. */
type InvoiceStatus = 'pending' | 'issued' | 'sent' | 'error'

/** GET /admin/v1/marketplace/invoices öğesi. Satış satırında id = alt-sipariş id'si, komisyonda gobit belge id'si. */
interface InvoiceRow {
  id: string
  type: InvoiceType
  kind: 'sale' | 'commission' | 'commission_refund'
  status: InvoiceStatus
  number: string
  issued_on: string | null
  total: number
  currency_code: string
  seller_id: string
  seller_name: string
  issuer_name: string
  recipient_name: string
  seller_order_id: string
  order_id: string
  display_id: number | null
  provider: string
  external_id: string
  sent_at: string | null
  error_message: string
  created_at: string
}

/** gobit çekirdeği GET /admin/v1/invoices/{id} — platformun komisyon belgesi. */
interface GobitParty {
  name: string
  tax_number: string
  tax_office: string
  email: string
  address: string
}
interface GobitInvoiceLine {
  id: string
  description: string
  quantity: number
  unit_price: number
  subtotal: number
  tax_rate_bps: number
  tax_total: number
  total: number
}
interface GobitInvoice {
  id: string
  number: string
  kind: string
  status: string
  currency_code: string
  seller: GobitParty
  buyer: GobitParty
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  prices_include_tax: boolean
  issued_at: string
  lines: GobitInvoiceLine[]
}

function typeBadge(row: InvoiceRow): StatusMeta {
  if (row.kind === 'commission_refund') return { label: 'Komisyon İadesi', variant: 'neutral' }
  if (row.type === 'commission') return { label: 'Komisyon Faturası', variant: 'neutral' }
  return { label: 'Satış Faturası', variant: 'info' }
}

function statusBadge(row: InvoiceRow): StatusMeta {
  if (row.status === 'sent') return { label: 'Gönderildi', variant: 'success' }
  if (row.status === 'error') return { label: 'Hata', variant: 'danger' }
  if (row.status === 'pending') return { label: 'Satıcı Kesmedi', variant: 'warning' }
  return row.type === 'sale'
    ? { label: 'Kesildi', variant: 'success' }
    : { label: 'Düzenlendi', variant: 'info' }
}

const canSend = (row: InvoiceRow) => row.type === 'commission' && (row.status === 'issued' || row.status === 'error')

function toPrintable(row: InvoiceRow, doc: GobitInvoice): PrintableInvoice {
  const lines = doc.lines.map((l) => ({
    name: l.description,
    quantity: l.quantity,
    unit_price_gross: doc.prices_include_tax ? l.unit_price : Math.round(l.total / Math.max(1, l.quantity)),
    line_net: l.total - l.tax_total,
    line_kdv: l.tax_total,
    kdv_rate: l.tax_rate_bps / 100,
    line_gross: l.total,
  }))
  return {
    type: 'commission',
    draft_number: doc.number,
    invoice_number: doc.number,
    issue_date: doc.issued_at,
    issuer_name: doc.seller.name,
    issuer_tax_number: doc.seller.tax_number || null,
    recipient_name: doc.buyer.name,
    recipient_tax_number: doc.buyer.tax_number || null,
    recipient_email: doc.buyer.email || null,
    recipient_address: doc.buyer.address ? { address: doc.buyer.address } : null,
    display_id: row.display_id,
    currency_code: doc.currency_code,
    net_total: doc.total - doc.tax_total,
    tax_total: doc.tax_total,
    grand_total: doc.total,
    tax_rate: (doc.lines[0]?.tax_rate_bps ?? 0) / 100,
    lines,
  }
}

/** Gönderimde 503: entegratör tanımlı değil ya da belgeyi almadı. */
function sendErrorMessage(e: Error): string {
  if (e instanceof ApiError && e.status === 503) {
    if (e.code === 'depremtek_unconfigured') {
      return 'E-fatura entegratörü bu sunucuda tanımlı değil; belge gönderilemedi ve "Hata" olarak işaretlendi. Faturayı başka yerde kestiyseniz detaydan "Manuel Fatura Kaydı" ile numarasını girin.'
    }
    return `E-fatura entegratörü belgeyi almadı: ${e.message}`
  }
  return e.message
}

export default function Invoices() {
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [detail, setDetail] = useState<InvoiceRow | null>(null)
  const debounced = useDebounce(search)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['invoices', offset, debounced, typeFilter, statusFilter],
    queryFn: () =>
      api.get<Page<InvoiceRow>>('/admin/v1/marketplace/invoices', {
        limit: LIMIT,
        offset,
        q: debounced || undefined,
        type: typeFilter || undefined,
        status: statusFilter || undefined,
      }),
    placeholderData: keepPreviousData,
  })
  const invoices = data?.items ?? []

  return (
    <>
      <Header title="Faturalar" subtitle="Satış ve komisyon faturalarını izleyin, komisyon faturalarını e-fatura olarak gönderin" />

      <div style={{ padding: '24px' }}>
        {/* Info banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            padding: '12px 16px',
            marginBottom: '20px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-primary)',
            borderRadius: 'var(--radius-md)',
            fontSize: '0.85rem',
            color: 'var(--text-secondary)',
          }}
        >
          <Info size={16} style={{ flexShrink: 0, marginTop: '2px', color: 'var(--accent-warning)' }} />
          <span>
            <strong>Satış faturalarını</strong> satıcı kendi entegratöründen keser ve numarasını panelden girer.
            <strong> Komisyon faturaları</strong> sipariş anında platform adına otomatik düzenlenir; e-fatura entegratörü
            bağlıysa "Gönder" ile GİB'e iletilir, bağlı değilse başka yerde kestiğiniz numarayı "Manuel Fatura Kaydı" ile girin.
          </span>
        </div>

        {/* Toolbar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: '220px' }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Belge no, satıcı adı veya sipariş no ara..."
              className="header__search-input"
              style={{ width: '100%' }}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setOffset(0)
              }}
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: '150px' }}
          >
            <option value="">Tüm Türler</option>
            <option value="sale">Satış</option>
            <option value="commission">Komisyon</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: '150px' }}
          >
            <option value="">Tüm Durumlar</option>
            <option value="pending">Satıcı Kesmedi</option>
            <option value="issued">Kesildi / Düzenlendi</option>
            <option value="sent">Gönderildi</option>
            <option value="error">Hata</option>
          </select>
        </div>

        {/* Content */}
        {isLoading ? (
          <LoadingState label="Faturalar yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={<Receipt size={26} />}
            title="Fatura bulunamadı"
            description={
              search || typeFilter || statusFilter
                ? 'Filtreye uygun fatura yok.'
                : 'Henüz fatura yok.'
            }
          />
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th>Belge No</th>
                    <th>Tür</th>
                    <th>Düzenleyen → Alıcı</th>
                    <th>Tutar</th>
                    <th>Tarih</th>
                    <th>Durum</th>
                    <th style={{ textAlign: 'right' }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={`${inv.type}-${inv.id}`}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{inv.number || <span className="muted">Numara yok</span>}</div>
                        {inv.display_id != null && (
                          <div className="muted" style={{ fontSize: '0.76rem', marginTop: '2px' }}>Sipariş #{inv.display_id}</div>
                        )}
                      </td>
                      <td>
                        <Badge status={typeBadge(inv)} />
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}>
                          <span>{inv.issuer_name || '—'}</span>
                          <ArrowRight size={13} className="muted" style={{ flexShrink: 0 }} />
                          <span>{inv.recipient_name || <span className="muted">Müşteri</span>}</span>
                        </div>
                      </td>
                      <td className="nowrap">
                        <div style={{ fontWeight: 600 }}>{formatMoney(inv.total, inv.currency_code)}</div>
                        <div className="muted" style={{ fontSize: '0.72rem' }}>KDV dahil</div>
                      </td>
                      <td className="muted" style={{ fontSize: '0.82rem' }}>
                        {new Date(inv.issued_on ?? inv.created_at).toLocaleDateString('tr-TR')}
                      </td>
                      <td>
                        <Badge status={statusBadge(inv)} />
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          <button
                            className="btn btn--secondary btn--icon btn--sm"
                            title="Detay"
                            onClick={() => setDetail(inv)}
                          >
                            <Eye size={14} />
                          </button>
                          {canSend(inv) && <SendButton invoice={inv} />}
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

      {detail && <DetailModal invoice={detail} onClose={() => setDetail(null)} />}
    </>
  )
}

function SendButton({ invoice }: { invoice: InvoiceRow }) {
  const { notify } = useToast()
  const qc = useQueryClient()

  const sendMutation = useMutation({
    mutationFn: () => api.post<InvoiceRow>(`/admin/v1/marketplace/invoices/${invoice.id}/send`, {}),
    onSuccess: () => {
      notify('Fatura e-fatura entegratörüne gönderildi.')
      qc.invalidateQueries({ queryKey: ['invoices'] })
    },
    onError: (e: Error) => {
      notify(sendErrorMessage(e), 'error')
      qc.invalidateQueries({ queryKey: ['invoices'] })
    },
  })

  return (
    <button
      className="btn btn--secondary btn--icon btn--sm"
      style={{ color: 'var(--accent-primary)' }}
      title="E-fatura entegratörüne gönder"
      disabled={sendMutation.isPending}
      onClick={() => sendMutation.mutate()}
    >
      <Send size={14} />
    </button>
  )
}

function DetailModal({ invoice, onClose }: { invoice: InvoiceRow; onClose: () => void }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [manualNo, setManualNo] = useState(invoice.number)
  const [issuedOn, setIssuedOn] = useState(invoice.issued_on ?? '')
  const currency = invoice.currency_code
  const isCommission = invoice.type === 'commission'

  // Komisyon belgesinin kalemleri ve tarafları gobit çekirdeğinin belgesinden okunur.
  const { data: doc, isLoading: docLoading, isError: docError, error: docErr } = useQuery({
    queryKey: ['invoice-document', invoice.id],
    queryFn: () => api.get<GobitInvoice>(`/admin/v1/invoices/${invoice.id}`),
    enabled: isCommission,
  })

  const sendMutation = useMutation({
    mutationFn: () => api.post<InvoiceRow>(`/admin/v1/marketplace/invoices/${invoice.id}/send`, {}),
    onSuccess: () => {
      notify('Fatura e-fatura entegratörüne gönderildi.')
      qc.invalidateQueries({ queryKey: ['invoices'] })
      onClose()
    },
    onError: (e: Error) => {
      notify(sendErrorMessage(e), 'error')
      qc.invalidateQueries({ queryKey: ['invoices'] })
    },
  })

  // Manuel kayıt: satış satırında satıcının numarasını kaydeder/düzeltir; komisyon belgesinde
  // belgenin başka yerde (muhasebeci / GİB e-Arşiv) kesildiğini kaydeder → "Gönderildi".
  const markMutation = useMutation({
    mutationFn: () =>
      api.post<InvoiceRow>(`/admin/v1/marketplace/invoices/${invoice.id}/mark-issued`, {
        invoice_number: manualNo.trim(),
        ...(issuedOn ? { issued_on: issuedOn } : {}),
      }),
    onSuccess: () => {
      notify('Fatura numarası kaydedildi.')
      qc.invalidateQueries({ queryKey: ['invoices'] })
      onClose()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const lines = doc?.lines ?? []
  const showManual = invoice.status !== 'sent'

  return (
    <Modal
      title={`Fatura: ${invoice.number || (isCommission ? invoice.id : `Sipariş #${invoice.display_id ?? ''}`)}`}
      onClose={onClose}
      size="lg"
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button className="btn btn--secondary" onClick={onClose}>Kapat</button>
          {isCommission && doc && (
            <button className="btn btn--secondary" onClick={() => printInvoice(toPrintable(invoice, doc))}>
              <Printer size={16} /> Yazdır / PDF
            </button>
          )}
          {canSend(invoice) && (
            <button
              className="btn btn--primary"
              onClick={() => sendMutation.mutate()}
              disabled={sendMutation.isPending}
              title="Bağlı e-fatura entegratörüne gönderir"
            >
              <Send size={16} /> {sendMutation.isPending ? 'Gönderiliyor...' : 'Entegratöre Gönder'}
            </button>
          )}
        </div>
      }
    >
      {/* Meta row */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '20px' }}>
        <Badge status={typeBadge(invoice)} />
        <Badge status={statusBadge(invoice)} />
        {invoice.seller_name && (
          <span className="muted" style={{ fontSize: '0.82rem', alignSelf: 'center' }}>Satıcı: {invoice.seller_name}</span>
        )}
        {invoice.display_id != null && (
          <span className="muted" style={{ fontSize: '0.82rem', alignSelf: 'center' }}>Sipariş #{invoice.display_id}</span>
        )}
        <span className="muted" style={{ fontSize: '0.82rem', alignSelf: 'center', marginLeft: 'auto' }}>
          {new Date(invoice.issued_on ?? invoice.created_at).toLocaleDateString('tr-TR')}
        </span>
      </div>

      {/* Error box */}
      {invoice.status === 'error' && invoice.error_message && (
        <div
          style={{
            padding: '12px 14px',
            marginBottom: '20px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--accent-danger)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--accent-danger)',
            fontSize: '0.85rem',
          }}
        >
          {invoice.error_message}
        </div>
      )}

      {invoice.sent_at && (
        <div className="muted" style={{ fontSize: '0.82rem', marginBottom: '16px' }}>
          Gönderim: {formatDate(invoice.sent_at)}{invoice.provider ? ` · ${invoice.provider === 'manual' ? 'manuel kayıt' : invoice.provider}` : ''}
          {invoice.external_id ? ` · ${invoice.external_id}` : ''}
        </div>
      )}

      {isCommission ? (
        docLoading ? <LoadingState label="Belge yükleniyor..." />
          : docError || !doc ? <ErrorState message={(docErr as Error)?.message || 'Belge okunamadı.'} />
          : (
            <>
              {/* Parties */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '24px' }}>
                <PartyCard label="Düzenleyen" party={doc.seller} />
                <PartyCard label="Alıcı" party={doc.buyer} />
              </div>

              {/* Lines */}
              <div className="table-container" style={{ marginBottom: '20px' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Açıklama</th>
                      <th style={{ textAlign: 'right' }}>Adet</th>
                      <th style={{ textAlign: 'right' }}>Net</th>
                      <th style={{ textAlign: 'right' }}>KDV</th>
                      <th style={{ textAlign: 'right' }}>Tutar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="muted" style={{ textAlign: 'center', padding: '20px' }}>
                          Kalem bilgisi yok.
                        </td>
                      </tr>
                    ) : (
                      lines.map((l) => (
                        <tr key={l.id}>
                          <td>{l.description}</td>
                          <td className="nowrap" style={{ textAlign: 'right' }}>{l.quantity}</td>
                          <td className="nowrap" style={{ textAlign: 'right' }}>{formatMoney(l.total - l.tax_total, currency)}</td>
                          <td className="nowrap" style={{ textAlign: 'right' }}>
                            {formatMoney(l.tax_total, currency)}
                            <span className="muted" style={{ fontSize: '0.72rem' }}> (%{l.tax_rate_bps / 100})</span>
                          </td>
                          <td className="nowrap" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(l.total, currency)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '24px' }}>
                <div style={{ minWidth: '260px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <TotalRow label="Net Toplam" value={formatMoney(doc.total - doc.tax_total, currency)} />
                  <TotalRow label="KDV" value={formatMoney(doc.tax_total, currency)} />
                  <div style={{ height: '1px', background: 'var(--border-primary)' }} />
                  <TotalRow label="Genel Toplam" value={formatMoney(doc.total, currency)} strong />
                </div>
              </div>
            </>
          )
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '20px' }}>
          <div style={partyBox}>
            <div className="muted" style={partyLabel}>Düzenleyen (Satıcı)</div>
            <div style={{ fontWeight: 600 }}>{invoice.issuer_name || invoice.seller_name}</div>
          </div>
          <div style={partyBox}>
            <div className="muted" style={partyLabel}>Fatura Tutarı</div>
            <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{formatMoney(invoice.total, currency)}</div>
            <div className="muted" style={{ fontSize: '0.76rem' }}>Ürünler + kargo payı, KDV dahil</div>
          </div>
          <div style={partyBox}>
            <div className="muted" style={partyLabel}>Satıcının Fatura Numarası</div>
            <div style={{ fontWeight: 600 }}>{invoice.number || <span className="muted">Henüz girilmedi</span>}</div>
          </div>
        </div>
      )}

      {/* Manuel kayıt */}
      {showManual && (
        <div
          style={{
            padding: '14px 16px',
            marginBottom: '8px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-primary)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: '4px' }}>Manuel Fatura Kaydı</div>
          <div className="muted" style={{ fontSize: '0.8rem', marginBottom: '10px' }}>
            {isCommission
              ? 'Komisyon faturasını muhasebeci / entegratör paneli / GİB e-Arşiv\'de kestiyseniz resmi numarasını girin → durum "Gönderildi" olur.'
              : 'Satıcının kestiği satış faturasının numarasını kaydedin veya düzeltin. Tutar, müşterinin ödediğiyle eşleşmelidir.'}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="text"
              placeholder="Resmi fatura no (ör. EAR2026000001234)"
              value={manualNo}
              onChange={(e) => setManualNo(e.target.value)}
              style={{ flex: 1, minWidth: '220px' }}
            />
            <input
              type="date"
              value={issuedOn}
              onChange={(e) => setIssuedOn(e.target.value)}
              title="Fatura tarihi (boşsa bugün)"
              style={{ width: 'auto' }}
            />
            <button
              className="btn btn--primary"
              onClick={() => markMutation.mutate()}
              disabled={markMutation.isPending || !manualNo.trim()}
            >
              {markMutation.isPending ? <Spinner size={14} /> : <CheckCircle size={16} />} Numarayı Kaydet
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

const partyBox: React.CSSProperties = {
  background: 'var(--bg-secondary)',
  border: '1px solid var(--border-primary)',
  borderRadius: 'var(--radius-md)',
  padding: '14px 16px',
}
const partyLabel: React.CSSProperties = { fontSize: '0.76rem', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.03em' }

function PartyCard({ label, party }: { label: string; party: GobitParty }) {
  return (
    <div style={partyBox}>
      <div className="muted" style={partyLabel}>{label}</div>
      <div style={{ fontWeight: 600 }}>{party.name || '—'}</div>
      {party.tax_number && (
        <div className="muted" style={{ fontSize: '0.8rem', marginTop: '2px' }}>
          VKN/TCKN: {party.tax_number}{party.tax_office ? ` · ${party.tax_office}` : ''}
        </div>
      )}
      {party.email && <div className="muted" style={{ fontSize: '0.8rem', marginTop: '2px' }}>{party.email}</div>}
      {party.address && <div className="muted" style={{ fontSize: '0.8rem', marginTop: '2px' }}>{party.address}</div>}
    </div>
  )
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '16px' }}>
      <span className="muted" style={{ fontSize: strong ? '0.9rem' : '0.82rem' }}>{label}</span>
      <span style={{ fontWeight: strong ? 700 : 500, fontSize: strong ? '1.05rem' : '0.9rem', color: strong ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
        {value}
      </span>
    </div>
  )
}
