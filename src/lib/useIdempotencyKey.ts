// One Idempotency-Key per user action, for writes that must not happen twice
// (refunds, stock transfers). gobit records the answer under the key and
// replays it when the same key comes back with the same body, so a retry
// after a lost response or a 5xx does not refund or move stock twice.
//
// The key is kept while the action is "unanswered": the body is the same and
// the last attempt ended without a final answer (no response, a 5xx, or the
// first attempt still in flight). A success or any other refusal is final:
// gobit would only replay it, so the next attempt gets a fresh key. A changed
// body (e.g. another amount) is another action, so it gets a fresh key too —
// gobit refuses a known key with a different body.
import { useCallback, useRef } from 'react'
import { ApiError, idempotencyHeader, type RequestOptions } from './api'

const IN_FLIGHT = 'idempotency_in_flight'

function newKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

/** True when the attempt got no final answer, so retrying it should reuse the key. */
function unanswered(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true
  return err.status === 0 || err.status >= 500 || err.code === IN_FLIGHT
}

export function useIdempotencyKey() {
  const last = useRef<{ key: string; body: string } | null>(null)

  /** The request options carrying the key for this body. */
  const optionsFor = useCallback((body: unknown): RequestOptions => {
    const fingerprint = JSON.stringify(body ?? {})
    if (!last.current || last.current.body !== fingerprint) {
      last.current = { key: newKey(), body: fingerprint }
    }
    return { headers: idempotencyHeader(last.current.key) }
  }, [])

  /** Call when the attempt ends (onSettled): drops the key unless the attempt is worth retrying as is. */
  const settle = useCallback((err?: unknown) => {
    if (!err || !unanswered(err)) last.current = null
  }, [])

  return { optionsFor, settle }
}
