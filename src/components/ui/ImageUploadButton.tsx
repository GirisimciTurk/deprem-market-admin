import { useState } from 'react'
import { Upload } from 'lucide-react'
import { Spinner } from './Spinner'
import { useToast } from './toast-context'
import { uploadImages } from '../../pages/products/catalog'

/**
 * Tek görsel seçtirip pazaryerinin operatör yükleme ucuna gönderir (WebP'ye
 * çevrilir) ve tam adresi `onUploaded` ile verir.
 */
export default function ImageUploadButton({
  onUploaded,
  label = 'Görsel Yükle',
  disabled,
}: {
  onUploaded: (url: string) => void
  label?: string
  disabled?: boolean
}) {
  const { notify } = useToast()
  const [busy, setBusy] = useState(false)

  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const [url] = await uploadImages([file])
      if (url) onUploaded(url)
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <label
      className="btn btn--secondary btn--sm"
      style={{ cursor: busy || disabled ? 'default' : 'pointer', whiteSpace: 'nowrap', opacity: disabled ? 0.6 : 1 }}
    >
      {busy ? <Spinner size={14} /> : <Upload size={14} />} {busy ? 'Yükleniyor…' : label}
      <input type="file" accept="image/*" hidden disabled={busy || disabled} onChange={onChange} />
    </label>
  )
}
