import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { MessageCircleQuestion, Package, Store, EyeOff, RotateCcw, Trash2, Search } from 'lucide-react'
import Header from '../../components/layout/Header'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api, type Page } from '../../lib/api'
import { questionStatus } from '../../lib/statusLabels'
import { formatDate } from '../../lib/format'

const LIMIT = 20

const STATUS_OPTIONS = [
  { value: '', label: 'Tümü' },
  { value: 'answered', label: 'Yanıtlanan (Yayında)' },
  { value: 'pending', label: 'Yanıt Bekleyen' },
  { value: 'rejected', label: 'Reddedilen' },
]

/** A product question (GET /admin/v1/marketplace/questions). */
interface AdminQuestion {
  id: string
  product_id: string
  product_handle?: string
  product_title: string
  seller_id: string
  customer_name: string
  customer_email?: string | null
  question: string
  answer?: string | null
  status: string
  created_at: string
  answered_at?: string | null
  seller?: { id: string; name: string; handle: string } | null
}

// Silme yalnız gizlenmiş (reddedilmiş) soruda açıktır: yayındaki bir yanıt tek
// tıkla kaybolmasın diye önce gizlenir, sonra silinir. Silme soranın adını ve
// e-postasını da siler.

export default function Questions() {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [offset, setOffset] = useState(0)
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<AdminQuestion | null>(null)
  const debounced = useDebounce(search)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['product-questions', offset, statusFilter, debounced],
    queryFn: () =>
      api.get<Page<AdminQuestion>>('/admin/v1/marketplace/questions', {
        limit: LIMIT,
        offset,
        status: statusFilter || undefined,
        q: debounced.trim() || undefined,
      }),
    placeholderData: keepPreviousData,
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['product-questions'] })

  const moderate = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'reject' | 'restore' }) =>
      api.post(`/admin/v1/marketplace/questions/${id}/${action}`),
    onSuccess: (_r, vars) => {
      notify(vars.action === 'reject' ? 'Soru gizlendi.' : 'Soru geri alındı.')
      refresh()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/v1/marketplace/questions/${id}`),
    onSuccess: () => {
      notify('Soru kalıcı olarak silindi.')
      setDeleteTarget(null)
      refresh()
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const busy = moderate.isPending || remove.isPending
  const questions = data?.items ?? []

  return (
    <>
      <Header title="Sorular" subtitle="Ürün sorularını ve satıcı yanıtlarını moderasyon" />
      <div style={{ padding: '24px' }}>
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: 220 }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Soru, yanıt, ürün veya soran kişi ara..."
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
          <LoadingState label="Sorular yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : questions.length === 0 ? (
          <EmptyState
            icon={<MessageCircleQuestion size={26} />}
            title="Soru yok"
            description="Bu duruma uygun ürün sorusu bulunmuyor."
          />
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity: isFetching ? 0.6 : 1 }}>
              {questions.map((q) => (
                <div key={q.id} className="card" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.82rem' }} className="muted">
                      <Package size={14} /> {q.product_title}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.82rem' }} className="muted">
                      <Store size={13} /> {q.seller?.name ?? '—'}
                    </span>
                    <Badge status={questionStatus(q.status)} />
                    <span className="muted" style={{ marginLeft: 'auto', fontSize: '0.78rem' }}>
                      {q.customer_name} · {formatDate(q.created_at)}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.95rem', fontWeight: 500, marginBottom: q.answer ? 8 : 0 }}>
                    {q.question}
                  </div>
                  {q.answer && (
                    <div
                      style={{
                        background: 'var(--bg-tertiary)',
                        borderLeft: '3px solid var(--accent-success)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '10px 14px',
                        fontSize: '0.88rem',
                      }}
                    >
                      <strong>Satıcı yanıtı: </strong>
                      {q.answer}
                    </div>
                  )}

                  <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
                    {q.status !== 'rejected' ? (
                      <button
                        className="btn btn--secondary btn--sm"
                        style={{ color: 'var(--accent-danger)' }}
                        disabled={busy}
                        onClick={() => moderate.mutate({ id: q.id, action: 'reject' })}
                      >
                        <EyeOff size={14} /> Gizle
                      </button>
                    ) : (
                      <button
                        className="btn btn--secondary btn--sm"
                        disabled={busy}
                        onClick={() => moderate.mutate({ id: q.id, action: 'restore' })}
                      >
                        <RotateCcw size={14} /> Geri Al
                      </button>
                    )}
                    {q.status === 'rejected' && (
                      <button
                        className="btn btn--secondary btn--sm"
                        style={{ color: 'var(--accent-danger)' }}
                        disabled={busy}
                        onClick={() => setDeleteTarget(q)}
                      >
                        <Trash2 size={14} /> Sil
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <Pagination offset={offset} limit={LIMIT} count={data?.total ?? 0} onChange={setOffset} />
          </>
        )}
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="Soruyu Sil"
          message="Bu soru kalıcı olarak silinecek; soranın adı ve e-postası da silinir. Bu işlem geri alınamaz."
          confirmLabel="Kalıcı Olarak Sil"
          danger
          loading={remove.isPending}
          onConfirm={() => remove.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  )
}
