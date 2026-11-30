import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { UserPlus, Unlink } from 'lucide-react'
import Badge from '../../components/ui/Badge'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { api, ApiError } from '../../lib/api'
import { formatDateShort, formatMoney } from '../../lib/format'
import { marketerBuyerSource } from '../../lib/statusLabels'
import { marketerKeys, toMonths, type BuyerLinkInput, type MarketerBuyer } from './marketer-types'

// Kurumsal alıcılar (GET/POST /admin/v1/marketplace/marketers/{id}/buyers, DELETE .../buyers/{buyer_id}):
// pazarlamacının koduyla bağlanan alıcılar; bağ süresince her siparişleri programın alıcı payını kazandırır.
// Bir alıcı aynı anda yalnız bir pazarlamacıya bağlı olabilir (409).

const box = { border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '14px 16px', marginBottom: 16 }
const h3 = { fontSize: '0.9rem', fontWeight: 700, margin: '0 0 10px' } as const
const right = { textAlign: 'right' } as const

/** 409'da sunucu bağlı olduğu pazarlamacıyı adıyla söyler; söylemezse genel cümle. */
function linkError(e: Error): string {
  if (e instanceof ApiError && e.status === 409) return e.message || 'Bu alıcı başka bir pazarlamacıya bağlı.'
  return e.message
}

export function BuyersTab({ id, active, defaultMonths }: { id: string; active: boolean; defaultMonths: number }) {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [form, setForm] = useState<{ by: 'email' | 'customer_id'; value: string; months: string }>({ by: 'email', value: '', months: '' })
  const [problem, setProblem] = useState<string | null>(null)
  const [unlinking, setUnlinking] = useState<MarketerBuyer | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: marketerKeys.buyers(id),
    queryFn: () => api.get<MarketerBuyer[]>(`/admin/v1/marketplace/marketers/${id}/buyers`),
  })
  // Ayrıntı (ekstredeki alıcılar), huni ve bu liste aynı önekte.
  const refresh = () => qc.invalidateQueries({ queryKey: marketerKeys.detail(id) })

  const link = useMutation({
    mutationFn: (body: BuyerLinkInput) => api.post<MarketerBuyer>(`/admin/v1/marketplace/marketers/${id}/buyers`, body),
    onSuccess: (b) => {
      notify(`${b.email} bağlandı; bağ ${formatDateShort(b.expires_at)} tarihine kadar sürer.`)
      setForm({ by: form.by, value: '', months: '' })
      setProblem(null)
      refresh()
    },
    onError: (e: Error) => {
      const msg = linkError(e)
      setProblem(msg)
      notify(msg, 'error')
    },
  })
  const unlink = useMutation({
    mutationFn: (buyerId: string) => api.delete<null>(`/admin/v1/marketplace/marketers/${id}/buyers/${buyerId}`),
    onSuccess: () => {
      notify('Alıcı bağı sonlandırıldı; verilmiş siparişler pazarlamacıda kalır.')
      setUnlinking(null)
      refresh()
    },
    onError: (e: Error) => {
      setUnlinking(null)
      notify(e.message, 'error')
      refresh()
    },
  })

  function submit() {
    const value = form.value.trim()
    if (!value) return notify(form.by === 'email' ? 'E-posta adresini girin.' : 'Müşteri kimliğini girin.', 'error')
    let months = 0
    if (form.months.trim()) {
      const m = toMonths(form.months)
      if (m == null) return notify('Süre 1 ile 60 ay arasında olmalı.', 'error')
      months = m
    }
    link.mutate(form.by === 'email' ? { email: value, months } : { customer_id: value, months })
  }

  return (
    <>
      {active && (
        <div style={box}>
          <h3 style={h3}><UserPlus size={15} style={{ verticalAlign: '-2px' }} /> Alıcı bağla</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 2fr 1fr auto', gap: 12, alignItems: 'end' }}>
            <div>
              <label className="field__label">Tanımlayıcı</label>
              <select value={form.by} onChange={(e) => setForm({ ...form, by: e.target.value === 'customer_id' ? 'customer_id' : 'email' })}>
                <option value="email">E-posta</option>
                <option value="customer_id">Müşteri ID</option>
              </select>
            </div>
            <div>
              <label className="field__label">{form.by === 'email' ? 'E-posta' : 'Müşteri ID'}</label>
              <input
                type={form.by === 'email' ? 'email' : 'text'}
                value={form.value}
                placeholder={form.by === 'email' ? 'satinalma@firma.com' : 'Müşteri kimliği'}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                style={form.by === 'customer_id' ? { fontFamily: 'monospace' } : undefined}
              />
            </div>
            <div>
              <label className="field__label">Süre (ay)</label>
              <input inputMode="numeric" value={form.months} placeholder={String(defaultMonths)} onChange={(e) => setForm({ ...form, months: e.target.value })} />
            </div>
            <button className="btn btn--primary" onClick={submit} disabled={link.isPending}>Bağla</button>
          </div>
          <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.78rem' }}>
            Bağ bugünden başlar; boş süre programın alıcı bağı süresini ({defaultMonths} ay) alır. Aynı pazarlamacıya bağlı bir
            alıcıyı yeniden bağlamak süresini bugünden uzatır. Başka bir pazarlamacıya bağlı alıcı için önce o bağı sonlandırın.
          </p>
          {problem && (
            <div
              role="alert"
              style={{
                marginTop: 10, padding: '8px 12px', borderRadius: 'var(--radius-md)', fontSize: '0.85rem',
                background: 'var(--accent-danger-light)', color: 'var(--accent-danger)',
              }}
            >
              {problem}
            </div>
          )}
        </div>
      )}

      <div style={box}>
        <h3 style={h3}>Kurumsal alıcılar{data ? ` (${data.length})` : ''}</h3>
        {isLoading ? <LoadingState label="Alıcılar yükleniyor..." /> : isError || !data ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : data.length === 0 ? <p className="muted" style={{ margin: 0 }}>Bağlı alıcı yok.</p> : (
          <div className="table-container" style={{ maxHeight: 420, overflow: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Alıcı</th>
                  <th>Nasıl</th>
                  <th>Bağlandı</th>
                  <th>Bitiş</th>
                  <th>Durum</th>
                  <th style={right}>Sipariş</th>
                  <th style={right}>Hak ediş</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.map((b) => (
                  <tr key={b.id} style={b.in_force ? undefined : { opacity: 0.6 }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{b.email}</div>
                      {b.customer_id
                        ? <div className="muted" style={{ fontSize: '0.72rem', fontFamily: 'monospace' }}>{b.customer_id}</div>
                        : <div className="muted" style={{ fontSize: '0.72rem' }}>Hesapsız (e-posta ile)</div>}
                    </td>
                    <td>{marketerBuyerSource(b.source).label}</td>
                    <td>{formatDateShort(b.linked_at)}</td>
                    <td>{formatDateShort(b.expires_at)}</td>
                    <td><Badge status={b.in_force ? { label: 'Yürürlükte', variant: 'success' } : { label: 'Bitti', variant: 'neutral' }} /></td>
                    <td style={right}>{b.orders}</td>
                    <td style={{ ...right, fontWeight: 600 }}>{formatMoney(b.earned)}</td>
                    <td style={right}>
                      {b.in_force && (
                        <button className="btn btn--ghost btn--sm" onClick={() => setUnlinking(b)}><Unlink size={14} /> Sonlandır</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {unlinking && (
        <ConfirmDialog
          title="Alıcı bağını sonlandır"
          message={`${unlinking.email} ile bağ sonlandırılsın mı? Verilmiş siparişler pazarlamacıda kalır; bundan sonraki siparişler yazılmaz.`}
          confirmLabel="Sonlandır"
          danger
          loading={unlink.isPending}
          onConfirm={() => unlink.mutate(unlinking.id)}
          onCancel={() => setUnlinking(null)}
        />
      )}
    </>
  )
}
