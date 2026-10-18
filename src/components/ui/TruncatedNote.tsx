import { AlertTriangle } from 'lucide-react'

/** Arama listesi sınırına takıldığında (ScanPage.truncated) gösterilen uyarı. */
export default function TruncatedNote({ show }: { show?: boolean }) {
  if (!show) return null
  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '10px 14px',
        marginBottom: 16,
        borderRadius: 'var(--radius-md)',
        background: 'var(--accent-warning-light)',
        color: 'var(--text-primary)',
        fontSize: '0.85rem',
      }}
    >
      <AlertTriangle size={16} style={{ color: 'var(--accent-warning)', flexShrink: 0 }} />
      Sonuç listesi eksik olabilir; aramayı daraltın.
    </div>
  )
}
