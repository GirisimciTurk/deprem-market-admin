import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import {
  HardHat,
  Eye,
  Phone,
  Mail,
  MapPin,
  User,
  FileText,
  Store,
  Wand2,
  Wallet,
  ClipboardList,
  Wrench,
  Calendar,
} from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api, type Page } from '../../lib/api'
import {
  serviceRequestStatus,
  servicePaymentStatus,
  serviceOfferDecision,
  servicePayoutStatus,
  serviceEscrowStatus,
} from '../../lib/statusLabels'
import { phasePaymentState, releaseReached, stopajLabel } from '../../lib/service-payment'
import { formatMoney, formatDate, formatDateShort, toMajor, toMinor } from '../../lib/format'

const LIMIT = 20

// ───────────────────────── Tipler ─────────────────────────
// Tüm tutarlar KURUŞ, komisyon oranı baz puan (1000 = %10).

interface ServiceOfferItem {
  label: string
  qty?: number
  unit_price?: number
  total?: number
}

type ServicePhase = 'survey' | 'deposit' | 'balance'

/** Kesinleşmiş tahsilat. iyzico = kartla ödendi, onaylanana dek iyzico'da (emanet) durur;
 *  manual = operatörün istisnai havale/EFT kaydı. */
interface ServicePayment {
  phase: ServicePhase
  amount: number
  method: 'manual' | 'iyzico'
  status: 'paid' | 'approved' | 'refunded'
  reference?: string
  paid_at: string
  approved_at?: string | null
  refunded_at?: string | null
  commission_amount?: number
  stopaj_amount?: number
  net_amount?: number
  session_id?: string
}

/** iyzico ödeme denemesi (en yeniden eskiye). */
interface ServiceCheckout {
  id: string
  phase: ServicePhase
  amount: number
  status: 'pending' | 'paid' | 'failed' | 'refunded' | 'approved'
  created_at: string
  paid_at: string | null
  failure: string
}

type EscrowStatus = 'none' | 'held' | 'waiting_window' | 'releasing' | 'released' | 'refunding' | 'refunded' | 'failed'

interface Installer {
  kind: 'location' | 'expert'
  id: string
  name: string
}

/** gobit `ServiceJob`: hizmet talebi + iş akışı (keşif → teklif → montaj) + tahsilat/hakediş. */
interface ServiceJob {
  id: string
  /** service = bir ürüne bağlı kurulum, discovery = ürünsüz keşif talebi. */
  kind: string
  product_id?: string
  product_title?: string
  /** Vitrinin hizmet formundan gelen başlık; boş = türden üretilir. */
  service_title?: string
  /** carbon_fiber | panic_room | descent | capsule_bed | gas_cutoff | other; boş olabilir. */
  service_kind?: string
  /** false = keşif gerekmiyor, teklif doğrudan verilebilir. */
  requires_survey?: boolean
  /** Açık adres (il/ilçe ayrı alanlarda). */
  address?: string
  /** Formun yapılandırılmış alanları (kat sayısı, m² …); değerler düz. */
  details?: Record<string, unknown> | null
  preferred_dates?: string[] | null
  /** Atanan mağaza; boş = atanmadı. */
  seller_id?: string
  customer_name: string
  customer_email?: string
  customer_phone?: string
  city?: string
  district?: string
  detail?: string
  quote_price?: number | null
  quote_note?: string
  status: string
  stage: string
  rating?: number
  rating_note?: string
  created_at: string
  updated_at: string
  installer?: Installer
  survey_scheduled_at: string | null
  survey_done_at: string | null
  survey_report: string
  offer_items: ServiceOfferItem[] | null
  offer_valid_until: string | null
  offer_sent_at: string | null
  offer_decision: 'pending' | 'accepted' | 'rejected'
  install_scheduled_at: string | null
  install_done_at: string | null
  note: string
  survey_fee: number | null
  deposit_amount: number | null
  balance_amount: number | null
  payment_status: 'none' | 'survey_paid' | 'deposit_paid' | 'paid'
  paid_total: number
  payments: ServicePayment[] | null
  checkouts?: ServiceCheckout[] | null
  commission_rate_bps: number | null
  commission_amount: number | null
  /** İşin toplam %1 e-ticaret stopajı; ana mağazada 0. */
  stopaj_amount?: number | null
  /** 0 = ana mağaza (muaf), yoksa platform oranı (100 = %1). */
  stopaj_rate_bps?: number
  /** Bayiye net: komisyon VE stopaj düşülmüş. */
  payout_amount: number | null
  payout_status: 'pending' | 'eligible' | 'paid'
  payout_id?: string
  payout_paid_at?: string | null
  payout_reference?: string
  rejected_seller_ids?: string[]
  escrow_status?: EscrowStatus
  /** İşin ilk kez montaj_yapildi/tamamlandi olduğu an. */
  work_done_at?: string | null
  /** iyzico onayına izin verilen an (work_done_at + hakediş süresi). */
  release_at?: string | null
  payout_rail?: '' | 'manual' | 'iyzico'
  payout_failure?: string
  due_phases?: ServicePhase[]
  /** iyzico bu sunucuda yapılandırılmış mı. */
  online_payment?: boolean
}

interface AdminSeller {
  id: string
  name: string
  status: string
  is_house: boolean
}

// ───────────────────────── Sabitler ─────────────────────────

const KIND_LABEL: Record<string, string> = {
  service: 'Ürün Kurulum Hizmeti',
  discovery: 'Keşif Talebi',
}

const SERVICE_KIND_LABEL: Record<string, string> = {
  carbon_fiber: 'Karbon Fiber Güçlendirme',
  panic_room: 'Panik Odası',
  descent: 'Yüksek Kat İniş Aparatı',
  capsule_bed: 'Kapsül Yatak Kiti',
  gas_cutoff: 'Gaz/Elektrik Kesici',
  other: 'Özel Hizmet',
}

const jobTitle = (r: ServiceJob) =>
  r.service_title ||
  (r.service_kind ? SERVICE_KIND_LABEL[r.service_kind] : '') ||
  r.product_title ||
  KIND_LABEL[r.kind] ||
  'Özel Hizmet'

const DETAIL_LABELS: Record<string, string> = {
  kat_sayisi: 'Kat Sayısı',
  m2: 'Toplam m²',
  kolon_sayisi: 'Kolon Sayısı',
  bina_yasi: 'Bina Yaşı',
  hedef_kat: 'Hedef Kat',
  tahmini_fiyat_araligi: 'Tahmini Fiyat Aralığı',
}

const prettyKey = (key: string) =>
  DETAIL_LABELS[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

const STAGE_VALUES = [
  'talep', 'kesif_planlandi', 'kesif_yapildi', 'teklif_gonderildi', 'onaylandi',
  'reddedildi', 'tedarik', 'teslim_edildi', 'montaj_planlandi', 'montaj_yapildi',
  'tamamlandi', 'iptal',
]
const PAYMENT_VALUES = ['none', 'survey_paid', 'deposit_paid', 'paid']

/** Kuruş → form alanı (₺ metni); null → boş. */
const liraField = (v: number | null | undefined) => (v == null ? '' : String(toMajor(v)))
/** Form alanı (₺ metni) → kuruş; boş → undefined (alan gönderilmez). */
const toKurus = (s: string) => (s.trim() === '' ? undefined : toMinor(Number(s.replace(',', '.'))))

// ───────────────────────── Sayfa ─────────────────────────

export default function ServiceRequests() {
  const [offset, setOffset] = useState(0)
  const [stageFilter, setStageFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-service-requests', offset, stageFilter],
    queryFn: () =>
      api.get<Page<ServiceJob>>('/admin/v1/marketplace/service-requests', {
        limit: LIMIT,
        offset,
        stage: stageFilter || undefined,
      }),
    placeholderData: keepPreviousData,
  })

  // Atama açılır listesi + id→ad eşlemesi için satıcılar.
  const { data: sellersData } = useQuery({
    queryKey: ['sellers'],
    queryFn: () => api.get<AdminSeller[]>('/admin/v1/marketplace/sellers'),
    staleTime: 5 * 60 * 1000,
  })
  const sellers = useMemo(() => sellersData ?? [], [sellersData])
  const sellerName = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of sellers) m.set(s.id, s.name)
    return m
  }, [sellers])

  const requests = data?.items ?? []
  const count = data?.total ?? 0
  const selected = requests.find((r) => r.id === selectedId) ?? null

  return (
    <>
      <Header
        title="Hizmet Talepleri"
        subtitle="Tüm keşifli kurulum talepleri — bayi atama, aşama ve ödeme yönetimi"
      />

      <div style={{ padding: 24 }}>
        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <select
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value)
              setOffset(0)
            }}
            style={{ width: 'auto', minWidth: 220 }}
          >
            <option value="">Tüm Aşamalar</option>
            {STAGE_VALUES.map((v) => (
              <option key={v} value={v}>
                {serviceRequestStatus(v).label}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <LoadingState />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={refetch} />
        ) : requests.length === 0 ? (
          <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--text-tertiary)' }}>
            <HardHat size={32} style={{ marginBottom: 8, opacity: 0.5 }} />
            <p>{stageFilter ? 'Bu aşamada talep yok.' : 'Henüz hizmet talebi yok.'}</p>
          </div>
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th>Talep</th>
                    <th>Hizmet</th>
                    <th>Müşteri</th>
                    <th>Konum</th>
                    <th>Atanan Bayi</th>
                    <th>Teklif</th>
                    <th>Aşama</th>
                    <th>Ödeme</th>
                    <th>Tarih</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 600 }}>#{r.id.slice(-6).toUpperCase()}</td>
                      <td style={{ fontSize: 13 }}>{jobTitle(r)}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.customer_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{r.customer_phone || r.customer_email}</div>
                      </td>
                      <td style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>
                        {[r.city, r.district].filter(Boolean).join(' / ') || '—'}
                      </td>
                      <td style={{ fontSize: 13 }}>
                        {r.seller_id ? (
                          sellerName.get(r.seller_id) ?? (
                            <span style={{ color: 'var(--text-tertiary)' }}>#{r.seller_id.slice(-6)}</span>
                          )
                        ) : (
                          <Badge status={{ variant: 'warning', label: 'Atanmadı' }} />
                        )}
                      </td>
                      <td style={{ fontSize: 13 }} className="nowrap">
                        {r.quote_price != null ? formatMoney(r.quote_price) : '—'}
                      </td>
                      <td><Badge status={serviceRequestStatus(r.stage)} /></td>
                      <td><Badge status={servicePaymentStatus(r.payment_status)} /></td>
                      <td style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{formatDateShort(r.created_at)}</td>
                      <td>
                        <button className="btn btn--ghost btn--sm" onClick={() => setSelectedId(r.id)} title="Detay & Yönet">
                          <Eye size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination offset={offset} limit={LIMIT} count={count} onChange={setOffset} />
          </>
        )}
      </div>

      {selectedId && (
        <RequestDetail
          id={selectedId}
          initial={selected}
          sellers={sellers}
          sellerName={sellerName}
          onClose={() => setSelectedId(null)}
        />
      )}
    </>
  )
}

// ───────────────────────── Detay & yönetim modalı ─────────────────────────

const PHASE_LABEL: Record<ServicePhase, string> = {
  survey: 'Keşif Ücreti',
  deposit: 'Kapora',
  balance: 'Bakiye',
}
const PHASE_FIELD: Record<ServicePhase, 'survey_fee' | 'deposit_amount' | 'balance_amount'> = {
  survey: 'survey_fee',
  deposit: 'deposit_amount',
  balance: 'balance_amount',
}

interface DetailProps {
  id: string
  initial: ServiceJob | null
  sellers: AdminSeller[]
  sellerName: Map<string, string>
  onClose: () => void
}

function RequestDetail({ id, initial, sellers, sellerName, onClose }: DetailProps) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [confirmPayout, setConfirmPayout] = useState(false)
  const [payoutRef, setPayoutRef] = useState('')

  const { data: req, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-service-request', id],
    queryFn: () => api.get<ServiceJob>(`/admin/v1/marketplace/service-requests/${id}`),
    initialData: initial ?? undefined,
  })

  function refresh(job?: ServiceJob) {
    if (job) qc.setQueryData(['admin-service-request', id], job)
    qc.invalidateQueries({ queryKey: ['admin-service-requests'] })
    qc.invalidateQueries({ queryKey: ['admin-service-request', id] })
  }
  const onError = (e: Error) => notify(e.message || 'İşlem başarısız.', 'error')

  const patchM = useMutation({
    mutationFn: ({ body }: { body: Record<string, unknown>; msg: string }) =>
      api.patch<ServiceJob>(`/admin/v1/marketplace/service-requests/${id}`, body),
    onSuccess: (job, vars) => { refresh(job); notify(vars.msg) },
    onError,
  })

  const assignM = useMutation({
    mutationFn: (sellerId?: string) =>
      api.post<{ assigned: boolean; service_request: ServiceJob }>(
        `/admin/v1/marketplace/service-requests/${id}/assign`,
        sellerId ? { seller_id: sellerId } : {},
      ),
    onSuccess: (r, sellerId) => {
      refresh(r.service_request)
      if (!r.assigned) notify('Uygun aktif bayi bulunamadı; talep atanmadı.', 'warning')
      else notify(sellerId ? 'Talep seçilen bayiye atandı.' : 'Otomatik atama yapıldı (en az iş yükü olan bayi).')
    },
    onError,
  })

  const paymentM = useMutation({
    mutationFn: ({ phase, reference }: { phase: ServicePhase; reference: string }) =>
      api.post<ServiceJob>(`/admin/v1/marketplace/service-requests/${id}/payments`, {
        phase,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      }),
    onSuccess: (job, vars) => { refresh(job); notify(`${PHASE_LABEL[vars.phase]} tahsilatı kaydedildi.`) },
    onError,
  })

  const payoutM = useMutation({
    mutationFn: (reference: string) =>
      api.post<{ message?: string; payout_amount?: number; service_request: ServiceJob }>(
        `/admin/v1/marketplace/service-requests/${id}/payout`,
        reference.trim() ? { reference: reference.trim() } : {},
      ),
    onSuccess: (d) => {
      refresh(d.service_request)
      setConfirmPayout(false)
      if (d.service_request?.payout_rail === 'iyzico' || d.service_request?.escrow_status === 'released' || d.service_request?.escrow_status === 'releasing') {
        notify(d.message || "iyzico onayı verildi; iyzico satıcının payını hesabına aktaracak.")
      } else {
        notify(d.payout_amount != null ? `Bayiye aktarım kaydedildi (${formatMoney(d.payout_amount)}).` : 'Bayi ödemesi kaydedildi.')
      }
    },
    onError: (e: Error) => { setConfirmPayout(false); onError(e) },
  })

  const busy = patchM.isPending || assignM.isPending || paymentM.isPending || payoutM.isPending
  const iyzicoJob = req ? isIyzicoJob(req) : false

  if (!req) {
    return (
      <Modal title="Hizmet Talebi" size="lg" onClose={onClose}>
        {isLoading ? <LoadingState /> : isError ? <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} /> : null}
      </Modal>
    )
  }

  return (
    <Modal title={`Talep #${req.id.slice(-6).toUpperCase()} · ${jobTitle(req)}`} size="lg" onClose={busy ? () => {} : onClose}>
      <JobBody
        key={req.updated_at}
        req={req}
        sellers={sellers}
        sellerName={sellerName}
        busy={busy}
        onPatch={(body, msg) => patchM.mutate({ body, msg })}
        onAssign={(sellerId) => assignM.mutate(sellerId)}
        onPayment={(phase, reference) => paymentM.mutate({ phase, reference })}
        onPayout={() => setConfirmPayout(true)}
        payoutRef={payoutRef}
        setPayoutRef={setPayoutRef}
      />
      {confirmPayout && (
        <ConfirmDialog
          title={iyzicoJob ? 'iyzico Onayı (Hakediş Serbest Bırakma)' : 'Bayiye Aktarım'}
          message={iyzicoJob
            ? `iyzico'da tutulan tutar onaylanacak; iyzico bayiye net ${formatMoney(req.payout_amount ?? 0)} aktaracak (komisyon ve ${stopajLabel(req.stopaj_rate_bps)} düşülmüş). Onaydan sonra kartla iade yapılamaz. Devam edilsin mi?`
            : `Bayiye net ${formatMoney(req.payout_amount ?? 0)} ödendi olarak kaydedilecek. Banka havalesini yaptıktan sonra onaylayın.`}
          confirmLabel={iyzicoJob ? 'iyzico Onayını Ver' : 'Aktarımı Kaydet'}
          loading={payoutM.isPending}
          onConfirm={() => payoutM.mutate(payoutRef)}
          onCancel={() => setConfirmPayout(false)}
        />
      )}
    </Modal>
  )
}

interface JobBodyProps {
  req: ServiceJob
  sellers: AdminSeller[]
  sellerName: Map<string, string>
  busy: boolean
  onPatch: (body: Record<string, unknown>, msg: string) => void
  onAssign: (sellerId?: string) => void
  onPayment: (phase: ServicePhase, reference: string) => void
  onPayout: () => void
  /** Havale referansı; onay penceresine kadar RequestDetail'de tutulur. */
  payoutRef: string
  setPayoutRef: (reference: string) => void
}

function JobBody({ req, sellers, sellerName, busy, onPatch, onAssign, onPayment, onPayout, payoutRef, setPayoutRef }: JobBodyProps) {
  const { notify } = useToast()
  const [assignTo, setAssignTo] = useState(req.seller_id ?? '')
  const [stage, setStage] = useState(req.stage)
  const [paymentStatus, setPaymentStatus] = useState<string>(req.payment_status ?? 'none')
  const [surveyFee, setSurveyFee] = useState(liraField(req.survey_fee))
  const [deposit, setDeposit] = useState(liraField(req.deposit_amount))
  const [balance, setBalance] = useState(liraField(req.balance_amount))
  const [commissionRate, setCommissionRate] = useState(req.commission_rate_bps != null ? String(req.commission_rate_bps / 100) : '')
  const [note, setNote] = useState(req.note ?? '')
  const [paymentRef, setPaymentRef] = useState('')

  const paidPhases = new Set((req.payments ?? []).map((p) => p.phase))
  const configuredPhases = (['survey', 'deposit', 'balance'] as ServicePhase[]).filter(
    (p) => Number(req[PHASE_FIELD[p]] ?? 0) > 0
  )
  const assignedName = req.seller_id ? sellerName.get(req.seller_id) ?? `#${req.seller_id.slice(-6)}` : null
  const rejected = (req.rejected_seller_ids ?? []).map((sid) => sellerName.get(sid) ?? `#${sid.slice(-6)}`)
  const payoutPaid = req.payout_status === 'paid'
  const stopajTitle = stopajLabel(req.stopaj_rate_bps)
  // Kartla (iyzico) ödenen iş: bayi hakedişi iyzico onayıyla serbest bırakılır, havaleyle değil.
  const iyzico = isIyzicoJob(req)
  const releaseOk = releaseReached(req.release_at)
  const iyzicoApprovable =
    releaseOk && (req.escrow_status === 'waiting_window' || req.escrow_status === 'failed' || req.escrow_status === 'held')
  const iyzicoBlockReason = iyzicoApprovable
    ? ''
    : req.escrow_status === 'releasing' ? 'Onay işleniyor; iyzico yanıtı bekleniyor (saatlik yeniden denenir).'
    : req.escrow_status === 'refunding' || req.escrow_status === 'refunded' ? 'Ödeme müşteriye iade edildiği için onay verilemez.'
    : !req.release_at ? 'İş bitmeden (montaj yapıldı / tamamlandı) onay verilemez.'
    : !releaseOk ? `İptal/iade süresi ${formatDate(req.release_at)} tarihinde dolar; o zamana kadar onay verilemez.`
    : 'Onaylanacak iyzico tahsilatı yok.'
  // Durumu gösterilecek fazlar: tutarı tanımlı olanlar + ödemesi/denemesi olanlar.
  const statusPhases = (['survey', 'deposit', 'balance'] as ServicePhase[]).filter(
    (p) => configuredPhases.includes(p) || paidPhases.has(p) || (req.checkouts ?? []).some((c) => c.phase === p)
  )
  const details = (req.details && typeof req.details === 'object' ? req.details : {}) as Record<string, unknown>
  const detailEntries = Object.entries(details).filter(([, v]) => v != null && v !== '')

  function savePayments() {
    const rate = commissionRate.trim() === '' ? undefined : Number(commissionRate.replace(',', '.'))
    if (rate !== undefined && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
      notify('Komisyon oranı 0 ile 100 arasında olmalıdır.', 'error')
      return
    }
    const amounts = [surveyFee, deposit, balance].map((s) => toKurus(s))
    if (amounts.some((a) => a !== undefined && (!Number.isFinite(a) || a < 0))) {
      notify('Tutarlar geçerli ve sıfır ya da pozitif olmalıdır.', 'error')
      return
    }
    onPatch(
      {
        payment_status: paymentStatus,
        ...(amounts[0] !== undefined ? { survey_fee: amounts[0] } : {}),
        ...(amounts[1] !== undefined ? { deposit_amount: amounts[1] } : {}),
        ...(amounts[2] !== undefined ? { balance_amount: amounts[2] } : {}),
        ...(rate !== undefined ? { commission_rate_bps: Math.round(rate * 100) } : {}),
      },
      'Ödeme bilgileri kaydedildi.'
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Durum rozetleri */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Badge status={serviceRequestStatus(req.stage)} />
        <Badge status={servicePaymentStatus(req.payment_status)} />
        {req.offer_sent_at && <Badge status={serviceOfferDecision(req.offer_decision)} />}
        {req.requires_survey === false && <Badge status={{ variant: 'neutral', label: 'Keşif Gerekmiyor' }} />}
        <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{formatDate(req.created_at)}</span>
      </div>

      {/* Müşteri & saha */}
      <div style={panel}>
        <Row icon={<User size={15} />} label="Müşteri" value={req.customer_name} />
        <Row icon={<Phone size={15} />} label="Telefon" value={req.customer_phone || '—'} />
        <Row icon={<Mail size={15} />} label="E-posta" value={req.customer_email || '—'} />
        <Row
          icon={<MapPin size={15} />}
          label="Adres"
          value={
            [[req.city, req.district].filter(Boolean).join(' / '), req.address].filter(Boolean).join(' — ') ||
            'Belirtilmemiş'
          }
        />
        {req.preferred_dates && req.preferred_dates.length > 0 && (
          <Row
            icon={<Calendar size={15} />}
            label="Tercih Edilen Keşif Tarihleri"
            value={req.preferred_dates.map((d) => formatDateShort(d)).join(', ')}
          />
        )}
      </div>

      {detailEntries.length > 0 && (
        <div>
          <SectionTitle icon={<ClipboardList size={15} />}>Talep Bilgileri</SectionTitle>
          <div style={panel}>
            {detailEntries.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
                <span style={{ color: 'var(--text-tertiary)' }}>{prettyKey(k)}</span>
                <span style={{ fontWeight: 500, textAlign: 'right' }}>{String(v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {req.detail && (
        <div>
          <SectionTitle icon={<ClipboardList size={15} />}>Talep Açıklaması</SectionTitle>
          <div style={{ ...panel, whiteSpace: 'pre-wrap', fontSize: 13 }}>{req.detail}</div>
        </div>
      )}

      {/* Keşif */}
      {(req.survey_scheduled_at || req.survey_report) && (
        <div>
          <SectionTitle icon={<FileText size={15} />}>Keşif</SectionTitle>
          <div style={{ ...panel, fontSize: 13 }}>
            {req.survey_scheduled_at && <div>Randevu: <strong>{formatDate(req.survey_scheduled_at)}</strong>{req.survey_done_at ? ` · Yapıldı: ${formatDate(req.survey_done_at)}` : ''}</div>}
            {req.survey_report && <div style={{ whiteSpace: 'pre-wrap' }}>{req.survey_report}</div>}
          </div>
        </div>
      )}

      {/* Teklif özeti (varsa) */}
      {req.offer_sent_at && (
        <div>
          <SectionTitle icon={<FileText size={15} />}>Teklif</SectionTitle>
          <div style={panel}>
            {req.offer_items && req.offer_items.length > 0 && (
              <table style={{ fontSize: 13 }}>
                <thead>
                  <tr>
                    <th>Kalem</th>
                    <th style={{ textAlign: 'right' }}>Adet</th>
                    <th style={{ textAlign: 'right' }}>Birim</th>
                    <th style={{ textAlign: 'right' }}>Tutar</th>
                  </tr>
                </thead>
                <tbody>
                  {req.offer_items.map((it, idx) => (
                    <tr key={idx}>
                      <td>{it.label}</td>
                      <td style={{ textAlign: 'right' }}>{it.qty ?? '—'}</td>
                      <td style={{ textAlign: 'right' }}>{it.unit_price != null ? formatMoney(it.unit_price) : '—'}</td>
                      <td style={{ textAlign: 'right' }}>
                        {formatMoney(it.total ?? Math.round((Number(it.qty) || 0) * (Number(it.unit_price) || 0)))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginTop: 6 }}>
              <span>Teklif Toplamı</span>
              <span>{formatMoney(req.quote_price ?? 0)}</span>
            </div>
            {req.quote_note && <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{req.quote_note}</div>}
            <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 4 }}>
              Gönderildi: {formatDate(req.offer_sent_at)}
              {req.offer_valid_until ? ` · Geçerlilik: ${formatDateShort(req.offer_valid_until)}` : ''}
            </div>
          </div>
        </div>
      )}

      {/* Montaj */}
      {(req.install_scheduled_at || req.install_done_at || req.installer) && (
        <div style={{ fontSize: 13, color: 'var(--text-tertiary)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <Wrench size={14} />
          {req.installer && <>Uygulayıcı: <strong style={{ color: 'var(--text-primary)' }}>{req.installer.name}</strong> ({req.installer.kind === 'expert' ? 'uzman' : 'kurulum noktası'})</>}
          {req.install_scheduled_at && <> · Montaj randevusu: <strong style={{ color: 'var(--text-primary)' }}>{formatDate(req.install_scheduled_at)}</strong></>}
          {req.install_done_at && <> · Tamamlandı: <strong style={{ color: 'var(--text-primary)' }}>{formatDate(req.install_done_at)}</strong></>}
        </div>
      )}

      {req.rating != null && (
        <div style={{ fontSize: 13 }}>
          Müşteri puanı: <strong style={{ color: 'var(--accent-warning)' }}>{'★'.repeat(req.rating)}</strong>
          {req.rating_note ? <span style={{ color: 'var(--text-tertiary)' }}> — {req.rating_note}</span> : null}
        </div>
      )}

      {/* ───────── ATAMA ───────── */}
      <div>
        <SectionTitle icon={<Store size={15} />}>Bayi Ataması</SectionTitle>
        <div style={{ fontSize: 13, marginBottom: 8 }}>
          Mevcut: {assignedName ? <strong>{assignedName}</strong> : <Badge status={{ variant: 'warning', label: 'Atanmadı' }} />}
          {rejected.length > 0 && (
            <span style={{ color: 'var(--text-tertiary)', marginLeft: 8 }}>· Reddeden bayiler: {rejected.join(', ')}</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} style={{ width: 'auto', minWidth: 220 }} disabled={payoutPaid}>
            <option value="">Bayi seçin…</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.is_house ? ' (Ana Mağaza)' : ''}
                {s.status !== 'active' ? ` — ${s.status === 'suspended' ? 'askıda' : 'beklemede'}` : ''}
              </option>
            ))}
          </select>
          <button
            className="btn btn--primary btn--sm"
            disabled={busy || payoutPaid || !assignTo || assignTo === req.seller_id}
            onClick={() => onAssign(assignTo)}
          >
            <Store size={15} /> Ata
          </button>
          <button
            className="btn btn--ghost btn--sm"
            disabled={busy || payoutPaid}
            onClick={() => onAssign()}
            title="Talebi reddetmemiş, en az açık işi olan aktif bayiye (varsa kurulum noktası olanlara) otomatik ata"
          >
            <Wand2 size={15} /> Otomatik Ata
          </button>
        </div>
      </div>

      {/* ───────── AŞAMA OVERRIDE ───────── */}
      <div>
        <SectionTitle icon={<ClipboardList size={15} />}>Aşama (Yönetici Override)</SectionTitle>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select value={stage} onChange={(e) => setStage(e.target.value)} style={{ width: 'auto', minWidth: 220 }}>
            {STAGE_VALUES.map((v) => (
              <option key={v} value={v}>
                {serviceRequestStatus(v).label}
              </option>
            ))}
          </select>
          <button
            className="btn btn--primary btn--sm"
            disabled={busy || stage === req.stage}
            onClick={() => onPatch({ stage }, 'Aşama güncellendi.')}
          >
            Aşamayı Güncelle
          </button>
        </div>
      </div>

      {/* ───────── ÖDEME ───────── */}
      <div>
        <SectionTitle icon={<Wallet size={15} />}>Ödeme Yönetimi (₺)</SectionTitle>
        <div style={panel}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <Field label="Ödeme Durumu">
              <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} style={{ width: 'auto' }}>
                {PAYMENT_VALUES.map((v) => (
                  <option key={v} value={v}>
                    {servicePaymentStatus(v).label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Keşif Ücreti">
              <input type="text" inputMode="decimal" value={surveyFee} onChange={(e) => setSurveyFee(e.target.value)} placeholder="0" style={{ width: 110 }} />
            </Field>
            <Field label="Kapora">
              <input type="text" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0" style={{ width: 110 }} />
            </Field>
            <Field label="Bakiye">
              <input type="text" inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="0" style={{ width: 110 }} />
            </Field>
            <Field label="Komisyon % (standart 8 + KDV)">
              <input type="text" inputMode="decimal" value={commissionRate} onChange={(e) => setCommissionRate(e.target.value)} placeholder="8" style={{ width: 90 }} />
            </Field>
          </div>
          <button
            className="btn btn--primary btn--sm"
            style={{ marginTop: 10, alignSelf: 'flex-start' }}
            disabled={busy}
            onClick={savePayments}
          >
            Ödeme Bilgilerini Kaydet
          </button>

          {/* Faz bazında ödeme durumu (iyzico kartla ödeme + istisnai manuel kayıt) */}
          {statusPhases.length > 0 && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--border-primary)', paddingTop: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 8 }}>
                Faz Bazında Ödeme Durumu{req.online_payment === false ? ' (iyzico bu sunucuda yapılandırılmamış)' : ''}
              </div>
              <table style={{ fontSize: 12 }}>
                <tbody>
                  {statusPhases.map((phase) => {
                    const st = phasePaymentState(phase, req.payments, req.checkouts)
                    const pay = (req.payments ?? []).find((p) => p.phase === phase)
                    const last = (req.checkouts ?? []).find((c) => c.phase === phase)
                    return (
                      <tr key={phase}>
                        <td>{PHASE_LABEL[phase]}</td>
                        <td style={{ textAlign: 'right' }}>{formatMoney(pay?.amount ?? req[PHASE_FIELD[phase]] ?? 0)}</td>
                        <td>
                          <Badge status={st} />
                          {st.failure && <div style={{ color: 'var(--accent-danger)', marginTop: 2 }}>{st.failure}</div>}
                          {!pay && (req.due_phases ?? []).includes(phase) && (
                            <div style={{ color: 'var(--text-tertiary)', marginTop: 2 }}>Müşteri şu an kartla ödeyebilir.</div>
                          )}
                        </td>
                        <td style={{ color: 'var(--text-tertiary)' }}>
                          {pay
                            ? pay.refunded_at ? `İade: ${formatDateShort(pay.refunded_at)}`
                              : pay.approved_at ? `Onay: ${formatDateShort(pay.approved_at)}`
                              : `Ödeme: ${formatDateShort(pay.paid_at)}`
                            : last ? `Son deneme: ${formatDateShort(last.created_at)}` : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* İstisnai manuel tahsilat (havale/EFT): olağan yol müşterinin iyzico ile kartla ödemesidir */}
          {configuredPhases.length > 0 && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--border-primary)', paddingTop: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>İstisnai manuel tahsilat kaydı (havale/EFT)</div>
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 8 }}>
                Olağan yol, müşterinin vitrinde iyzico ile kartla ödemesidir; tutar iş bitip iade süresi dolana dek iyzico'da tutulur.
                Bunu yalnız müşteri istisnai olarak havale/EFT yaptıysa kullanın; her faz kendi tutarıyla bir kez kaydedilir.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input type="text" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder="Dekont / referans (isteğe bağlı)" style={{ width: 220 }} />
                {configuredPhases.map((phase) => {
                  const paid = paidPhases.has(phase)
                  return (
                    <button
                      key={phase}
                      className="btn btn--ghost btn--sm"
                      disabled={busy || paid || payoutPaid}
                      onClick={() => onPayment(phase, paymentRef)}
                    >
                      {paid ? `${PHASE_LABEL[phase]} ✓` : `${PHASE_LABEL[phase]} havale/EFT ile alındı (${formatMoney(req[PHASE_FIELD[phase]] ?? 0)})`}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Tahsilat dökümü */}
          {req.payments && req.payments.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 6 }}>Tahsilat Dökümü</div>
              <table style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Faz</th>
                    <th style={{ textAlign: 'right' }}>Tutar</th>
                    <th>Yöntem</th>
                    <th style={{ textAlign: 'right' }}>Komisyon</th>
                    <th style={{ textAlign: 'right' }}>{stopajTitle}</th>
                    <th style={{ textAlign: 'right' }}>Bayiye Net</th>
                    <th>Tarih</th>
                  </tr>
                </thead>
                <tbody>
                  {req.payments.map((p, i) => (
                    <tr key={i}>
                      <td>{PHASE_LABEL[p.phase] ?? p.phase}</td>
                      <td style={{ textAlign: 'right' }}>{formatMoney(p.amount)}</td>
                      <td>{p.method === 'iyzico' ? 'iyzico (kart)' : 'Manuel (havale/EFT)'}{p.reference ? ` · ${p.reference}` : ''}</td>
                      <td style={{ textAlign: 'right' }}>{p.commission_amount != null ? formatMoney(p.commission_amount) : '—'}</td>
                      <td style={{ textAlign: 'right' }}>{p.stopaj_amount != null ? formatMoney(p.stopaj_amount) : '—'}</td>
                      <td style={{ textAlign: 'right' }}>{p.net_amount != null ? formatMoney(p.net_amount) : '—'}</td>
                      <td style={{ color: 'var(--text-tertiary)' }}>{formatDateShort(p.paid_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginTop: 6, fontWeight: 600 }}>
                <span style={{ color: 'var(--text-tertiary)' }}>Toplam Tahsil Edilen</span>
                <span>{formatMoney(req.paid_total ?? 0)}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ───────── PAYOUT (BAYİYE AKTARIM / iyzico ONAYI) ───────── */}
      <div>
        <SectionTitle icon={<Wallet size={15} />}>Bayi Hakedişi / Aktarım</SectionTitle>
        <div style={panel}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Badge status={servicePayoutStatus(req.payout_status)} />
            {iyzico && <Badge status={serviceEscrowStatus(req.escrow_status)} />}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', justifyContent: 'start', columnGap: 16, rowGap: 4, fontSize: 13 }}>
            <span style={{ color: 'var(--text-tertiary)' }}>Komisyon (%{((req.commission_rate_bps ?? 0) / 100).toLocaleString('tr-TR')})</span>
            <strong>{req.commission_amount != null ? formatMoney(req.commission_amount) : '—'}</strong>
            <span style={{ color: 'var(--text-tertiary)' }}>{stopajTitle}</span>
            <strong>
              {req.stopaj_amount != null ? formatMoney(req.stopaj_amount) : '—'}
              {req.stopaj_rate_bps === 0 && <span style={{ fontWeight: 400, color: 'var(--text-tertiary)' }}> (ana mağaza muaf)</span>}
            </strong>
            <span style={{ color: 'var(--text-tertiary)' }}>Bayiye Net</span>
            <strong style={{ color: 'var(--accent-primary)' }}>{req.payout_amount != null ? formatMoney(req.payout_amount) : '—'}</strong>
            {req.work_done_at && (
              <>
                <span style={{ color: 'var(--text-tertiary)' }}>İş bitti</span>
                <span>{formatDate(req.work_done_at)}</span>
              </>
            )}
            {iyzico && (
              <>
                <span style={{ color: 'var(--text-tertiary)' }}>iyzico onayı açılır</span>
                <span>{req.release_at ? formatDate(req.release_at) : 'İş bitince (montaj yapıldı / tamamlandı) hesaplanır'}</span>
              </>
            )}
          </div>
          {req.payout_failure && (
            <div style={{ fontSize: 12, color: 'var(--accent-danger)' }}>Onay hatası: {req.payout_failure}</div>
          )}
          {payoutPaid && (
            <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 4 }}>
              {req.payout_reference ? `Transfer ref: ${req.payout_reference}` : iyzico ? "iyzico'da onaylandı" : 'Referans girilmedi'}
              {req.payout_paid_at ? ` · ${formatDate(req.payout_paid_at)}` : ''}
            </div>
          )}
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {payoutPaid || req.escrow_status === 'released' ? (
              <span style={{ fontSize: 13, color: 'var(--accent-success)', fontWeight: 600 }}>
                {iyzico ? "✓ iyzico onayı verildi; iyzico bayinin payını hesabına aktarır." : '✓ Bayiye ödeme aktarıldı.'}
              </span>
            ) : iyzico ? (
              <>
                <button
                  className="btn btn--primary btn--sm"
                  disabled={busy || !iyzicoApprovable || !req.seller_id}
                  onClick={onPayout}
                  title={iyzicoBlockReason}
                >
                  iyzico onayı ver (hakedişi serbest bırak)
                </button>
                {iyzicoBlockReason && (
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{iyzicoBlockReason}</span>
                )}
                {!iyzicoBlockReason && (
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                    Onay saatlik olarak otomatik de çalışır; elle vermek beklemeyi kısaltır.
                  </span>
                )}
              </>
            ) : (
              <>
                <input
                  type="text"
                  value={payoutRef}
                  onChange={(e) => setPayoutRef(e.target.value)}
                  placeholder="Havale referansı (isteğe bağlı)"
                  style={{ width: 220 }}
                  disabled={req.payout_status !== 'eligible'}
                />
                <button
                  className="btn btn--primary btn--sm"
                  disabled={busy || req.payout_status !== 'eligible' || !req.seller_id}
                  onClick={onPayout}
                  title={req.payout_status !== 'eligible' ? 'Bakiye tahsil edilip montaj yapıldığında aktifleşir.' : ''}
                >
                  Bayiye havale yapıldı olarak kaydet
                </button>
              </>
            )}
            {!iyzico && req.payout_status === 'pending' && (
              <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                Bakiye tahsil edilip montaj yapıldığında (veya iş tamamlandığında) hakediş açılır.
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ───────── NOT ───────── */}
      <div>
        <SectionTitle icon={<FileText size={15} />}>Yönetici Notu</SectionTitle>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="İç not (müşteriye gösterilmez)..."
          style={{ width: '100%', resize: 'vertical' }}
        />
        <button
          className="btn btn--ghost btn--sm"
          style={{ marginTop: 8 }}
          disabled={busy || note === (req.note ?? '')}
          onClick={() => onPatch({ note }, 'Not kaydedildi.')}
        >
          Notu Kaydet
        </button>
      </div>
    </div>
  )
}

// ───────────────────────── Küçük yardımcılar ─────────────────────────

/** Bayi hakedişi iyzico onayıyla mı serbest bırakılır (kartla ödenmiş iş)? */
function isIyzicoJob(r: ServiceJob): boolean {
  if (r.payout_rail) return r.payout_rail === 'iyzico'
  return (r.payments ?? []).some((p) => p.method === 'iyzico')
}

const panel: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: '12px 14px',
  background: 'var(--bg-secondary)',
  borderRadius: 'var(--radius-md, 8px)',
}

function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 14, marginBottom: 8 }}>
      <span style={{ color: 'var(--accent-primary)' }}>{icon}</span>
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{label}</span>
      {children}
    </div>
  )
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <span style={{ color: 'var(--accent-primary)', marginTop: 2 }}>{icon}</span>
      <div>
        <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{label}</div>
        <div style={{ fontSize: 14, fontWeight: 500 }}>{value}</div>
      </div>
    </div>
  )
}
