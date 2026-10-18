import { useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { MessageSquare, Store, User, Search } from 'lucide-react'
import Header from '../../components/layout/Header'
import Pagination from '../../components/ui/Pagination'
import Modal from '../../components/ui/Modal'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { useDebounce } from '../../lib/useDebounce'
import { api, type Page } from '../../lib/api'
import { formatDate } from '../../lib/format'

const LIMIT = 20

// Bir konuşma (satıcı, müşteri hesabı) çiftine aittir; açıldığı son siparişi
// (order_id/order_display_id) ve müşterinin adını taşır — ikisi de her
// listelemede gobit'ten canlı okunur, okunamazsa null gelir. Operatör yalnız
// okur — okumak hiçbir mesajı "okundu" yapmaz.

/** A thread as the operator lists it (GET /admin/v1/marketplace/conversations). */
interface OperatorThread {
  id: string
  seller: { id: string; name: string; handle: string }
  customer_email: string
  /** gobit hesabındaki "ad soyad"; adsız hesapta null. */
  customer_name: string | null
  /** Konuşmanın açıldığı son sipariş. */
  order_id: string | null
  order_display_id: number | null
  subject?: string | null
  status: 'open' | 'closed'
  message_count: number
  last_message_at?: string | null
  created_at: string
  last_message_preview?: string | null
  last_sender_type?: 'customer' | 'seller' | null
  seller_unread: number
  customer_unread: number
}

interface ThreadMessage {
  id: string
  side: 'customer' | 'seller'
  body: string
  read: boolean
  created_at: string
}

interface ThreadView {
  conversation: OperatorThread
  messages: ThreadMessage[]
}

export default function Conversations() {
  const [offset, setOffset] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const debounced = useDebounce(search)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-conversations', offset, statusFilter, debounced],
    queryFn: () =>
      api.get<Page<OperatorThread>>('/admin/v1/marketplace/conversations', {
        limit: LIMIT,
        offset,
        status: statusFilter || undefined,
        q: debounced.trim() || undefined,
      }),
    placeholderData: keepPreviousData,
  })

  const thread = useQuery({
    queryKey: ['admin-conversation', openId],
    queryFn: () => api.get<ThreadView>(`/admin/v1/marketplace/conversations/${openId}`),
    enabled: !!openId,
  })

  const conversations = data?.items ?? []
  const filtered = !!(statusFilter || debounced.trim())

  return (
    <>
      <Header
        title="Mesajlar"
        subtitle="Müşteri ↔ satıcı mesajlaşmalarının gözetimi (salt-okunur)"
      />
      <div style={{ padding: 24 }}>
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: 220 }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Müşteri e-postası veya konu ara..."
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
            style={{ width: 'auto', minWidth: 160 }}
          >
            <option value="">Tüm Konuşmalar</option>
            <option value="open">Açık</option>
            <option value="closed">Kapalı</option>
          </select>
        </div>

        {isLoading ? (
          <LoadingState label="Mesajlar yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : conversations.length === 0 ? (
          <EmptyState
            icon={<MessageSquare size={26} />}
            title="Mesaj yok"
            description={filtered ? 'Filtreye uygun konuşma yok.' : 'Platformda henüz müşteri-satıcı mesajlaşması yok.'}
          />
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, opacity: isFetching ? 0.6 : 1 }}>
              {conversations.map((c) => (
                <button
                  key={c.id}
                  className="card"
                  style={{ padding: 16, textAlign: 'left', cursor: 'pointer', border: 'none', width: '100%' }}
                  onClick={() => setOpenId(c.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.85rem', fontWeight: 600 }}>
                      <User size={14} /> {c.customer_name ?? c.customer_email}
                    </span>
                    {c.customer_name && (
                      <span className="muted" style={{ fontSize: '0.76rem' }}>{c.customer_email}</span>
                    )}
                    <span className="muted">↔</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.85rem' }}>
                      <Store size={14} /> {c.seller.name}
                    </span>
                    <span className="muted" style={{ fontSize: '0.76rem' }}>
                      {c.order_display_id != null ? `Sipariş #${c.order_display_id} · ` : ''}
                      {c.message_count} mesaj{c.status === 'closed' ? ' · kapalı' : ''}
                      {c.seller_unread > 0 ? ` · satıcı okumadı: ${c.seller_unread}` : ''}
                    </span>
                    <span className="muted" style={{ marginLeft: 'auto', fontSize: '0.76rem' }}>
                      {c.last_message_at ? formatDate(c.last_message_at) : ''}
                    </span>
                  </div>
                  {c.subject && <div style={{ fontSize: '0.83rem', fontWeight: 500, marginBottom: 4 }}>{c.subject}</div>}
                  <div className="muted" style={{ fontSize: '0.84rem' }}>
                    {c.last_sender_type === 'seller' ? 'Satıcı: ' : c.last_sender_type === 'customer' ? 'Müşteri: ' : ''}
                    {c.last_message_preview || '—'}
                  </div>
                </button>
              ))}
            </div>
            <Pagination offset={offset} limit={LIMIT} count={data?.total ?? 0} onChange={setOffset} />
          </>
        )}
      </div>

      {openId && (
        <Modal
          title="Konuşma Geçmişi"
          size="lg"
          onClose={() => setOpenId(null)}
        >
          {thread.isLoading ? (
            <LoadingState label="Yükleniyor..." />
          ) : thread.isError ? (
            <ErrorState message={(thread.error as Error)?.message} onRetry={() => thread.refetch()} />
          ) : (
            <div>
              <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 14 }}>
                {thread.data?.conversation.customer_name
                  ? `${thread.data.conversation.customer_name} (${thread.data.conversation.customer_email})`
                  : thread.data?.conversation.customer_email}
                {' ↔ '}
                {thread.data?.conversation.seller.name}
                {thread.data?.conversation.order_display_id != null
                  ? ` · Sipariş #${thread.data.conversation.order_display_id}`
                  : ''}
                {thread.data?.conversation.subject ? ` · ${thread.data.conversation.subject}` : ''}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '52vh', overflowY: 'auto' }}>
                {(thread.data?.messages ?? []).map((m) => (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: m.side === 'seller' ? 'flex-end' : 'flex-start',
                      maxWidth: '74%',
                      padding: '9px 13px',
                      borderRadius: 12,
                      fontSize: '0.88rem',
                      background: m.side === 'seller' ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                      color: m.side === 'seller' ? '#fff' : 'var(--text-primary)',
                      border: m.side === 'seller' ? 'none' : '1px solid var(--border-primary)',
                    }}
                  >
                    <div style={{ fontSize: '0.68rem', opacity: 0.75, marginBottom: 3 }}>
                      {m.side === 'seller' ? 'Satıcı' : 'Müşteri'}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.body}</div>
                    <div style={{ fontSize: '0.66rem', opacity: 0.7, marginTop: 4, textAlign: 'right' }}>
                      {formatDate(m.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
