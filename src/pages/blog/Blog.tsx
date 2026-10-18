import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { FileText, Plus, Search, Pencil, Trash2, Calendar, User, Eye, Sparkles, Link2, Tag, Globe, Package } from 'lucide-react'
import Header from '../../components/layout/Header'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import Pagination from '../../components/ui/Pagination'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { LoadingState } from '../../components/ui/Spinner'
import { EmptyState, ErrorState } from '../../components/ui/StateBox'
import { useToast } from '../../components/ui/toast-context'
import { useDebounce } from '../../lib/useDebounce'
import { api, type Page } from '../../lib/api'
import { toReachableImageUrl } from '../../lib/image-url'
import ImageUploadButton from '../../components/ui/ImageUploadButton'
import { postStatus } from '../../lib/statusLabels'

const LIMIT = 20

// Blog yazıları gobit dtm'de durur. Yazı taslak olarak oluşturulur, yayın ayrı
// bir adımdır; düzenleme okunan `updated_at`'i geri gönderir (arada değiştiyse
// 409). Kategori (≤ 80 karakter, "" = yok), ilgili ürünler (ürün handle'ları,
// ≤ 24) ve çeviriler (dil → {title, excerpt, body}; "tr" anahtar olamaz)
// oluştururken ve düzenlerken gönderilir. Düzenlemede çeviri haritası bütün
// olarak yazılır, bu yüzden formun göstermediği diller korunarak geri gönderilir.

const MAX_RELATED = 24
const CATEGORY_SUGGESTIONS = ['Deprem Hazırlığı', 'İlk Yardım', 'Acil Durum Bilgileri', 'Genel']

interface PostTranslation {
  title?: string
  excerpt?: string
  body?: string
}

/** A blog post (GET /admin/v1/marketplace/posts). */
interface BlogPost {
  id: string
  slug: string
  title: string
  excerpt: string
  body: string
  author: string
  cover_url: string
  status: 'draft' | 'published'
  category: string
  related_products: string[]
  translations: Record<string, PostTranslation>
  published_at?: string | null
  updated_at: string
  created_at: string
}

/** AI draft (POST /admin/v1/marketplace/posts/generate). */
interface PostDraft {
  title: string
  slug: string
  excerpt: string
  body: string
}

interface PostForm {
  title: string
  slug: string
  excerpt: string
  body: string
  author: string
  cover_url: string
  status: 'draft' | 'published'
  category: string
  /** Ürün handle'ları; virgül, boşluk veya satır sonuyla ayrılır. */
  related: string
  enTitle: string
  enExcerpt: string
  enBody: string
}

const EMPTY_FORM: PostForm = {
  title: '',
  slug: '',
  excerpt: '',
  body: '',
  author: 'Admin',
  cover_url: '',
  status: 'draft',
  category: 'Deprem Hazırlığı',
  related: '',
  enTitle: '',
  enExcerpt: '',
  enBody: '',
}

const parseHandles = (text: string) => [...new Set(text.split(/[\s,]+/).map((h) => h.trim()).filter(Boolean))]

/** Formun İngilizce alanlarını, yazının diğer dillerine dokunmadan çeviri haritasına yazar. */
function buildTranslations(f: PostForm, existing: Record<string, PostTranslation> = {}): Record<string, PostTranslation> {
  const rest = { ...existing }
  delete rest.en
  const en = { title: f.enTitle.trim(), excerpt: f.enExcerpt.trim(), body: f.enBody.trim() }
  return en.title || en.excerpt || en.body ? { ...rest, en } : rest
}

/** Oluşturma ve düzenlemenin ortak ek alanları (kategori, ilgili ürünler, çeviriler). */
const extras = (f: PostForm, existing?: Record<string, PostTranslation>) => ({
  category: f.category.trim(),
  related_products: parseHandles(f.related),
  translations: buildTranslations(f, existing),
})

export default function Blog() {
  const { notify } = useToast()
  const qc = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const debounced = useDebounce(search)

  // Modals state
  const [editingPost, setEditingPost] = useState<BlogPost | null>(null)
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [viewingPost, setViewingPost] = useState<BlogPost | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<BlogPost | null>(null)

  const [form, setForm] = useState<PostForm>(EMPTY_FORM)
  const set = (patch: Partial<PostForm>) => setForm((f) => ({ ...f, ...patch }))
  // AI ile yaz — konu ve isteğe bağlı anahtar kelimeler
  const [aiTopic, setAiTopic] = useState('')
  const [aiKeywords, setAiKeywords] = useState('')

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['blog', offset, debounced, statusFilter],
    queryFn: () =>
      api.get<Page<BlogPost>>('/admin/v1/marketplace/posts', {
        limit: LIMIT,
        offset,
        q: debounced.trim() || undefined,
        status: statusFilter || undefined,
      }),
    placeholderData: keepPreviousData,
  })
  const posts = data?.items ?? []

  const createMutation = useMutation({
    mutationFn: async (f: PostForm) => {
      const created = await api.post<BlogPost>('/admin/v1/marketplace/posts', {
        title: f.title.trim(),
        slug: f.slug.trim(),
        excerpt: f.excerpt.trim(),
        body: f.body,
        author: f.author.trim(),
        cover_url: f.cover_url.trim(),
        ...extras(f),
      })
      // Yazı her zaman taslak doğar; "Yayınla" seçildiyse ayrıca yayınlanır.
      if (f.status === 'published') await api.post(`/admin/v1/marketplace/posts/${created.id}/publish`)
      return created
    },
    onSuccess: () => {
      notify('Blog yazısı eklendi.')
      qc.invalidateQueries({ queryKey: ['blog'] })
      setIsCreateOpen(false)
    },
    onError: (e: Error) => {
      notify(e.message, 'error')
      qc.invalidateQueries({ queryKey: ['blog'] })
    },
  })

  // AI ile blog taslağı üret (Gemini) → başlık/kısa ad/özet/içeriği doldurur; kaydetmez.
  const generateMutation = useMutation({
    mutationFn: () =>
      api.post<PostDraft>('/admin/v1/marketplace/posts/generate', {
        topic: aiTopic.trim(),
        ...(aiKeywords.trim() ? { keywords: aiKeywords.trim() } : {}),
      }),
    onSuccess: (p) => {
      set({
        ...(p.title ? { title: p.title } : {}),
        ...(p.slug ? { slug: p.slug } : {}),
        ...(p.excerpt ? { excerpt: p.excerpt } : {}),
        ...(p.body ? { body: p.body } : {}),
      })
      notify('AI taslağı oluşturuldu — gözden geçirip kaydedin.')
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const updateMutation = useMutation({
    mutationFn: ({ post, f }: { post: BlogPost; f: PostForm }) =>
      api.patch(`/admin/v1/marketplace/posts/${post.id}`, {
        title: f.title.trim(),
        slug: f.slug.trim(),
        excerpt: f.excerpt.trim(),
        body: f.body,
        author: f.author.trim(),
        cover_url: f.cover_url.trim(),
        status: f.status,
        ...extras(f, post.translations),
        updated_at: post.updated_at,
      }),
    onSuccess: () => {
      notify('Blog yazısı güncellendi.')
      qc.invalidateQueries({ queryKey: ['blog'] })
      setEditingPost(null)
    },
    onError: (e: Error) => {
      notify(e.message, 'error')
      qc.invalidateQueries({ queryKey: ['blog'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/v1/marketplace/posts/${id}`),
    onSuccess: () => {
      notify('Blog yazısı silindi.')
      setDeleteTarget(null)
      qc.invalidateQueries({ queryKey: ['blog'] })
    },
    onError: (e: Error) => notify(e.message, 'error'),
  })

  const busy = createMutation.isPending || updateMutation.isPending

  const handleOpenCreate = () => {
    setForm(EMPTY_FORM)
    setAiTopic('')
    setAiKeywords('')
    setIsCreateOpen(true)
  }

  // Sunucu da denetler (422); bu, kullanıcıya formdan ayrılmadan söyler.
  const extrasError = (f: PostForm) => {
    if (f.category.trim().length > 80) return 'Kategori en fazla 80 karakter olabilir.'
    if (parseHandles(f.related).length > MAX_RELATED) return `Bir yazıya en fazla ${MAX_RELATED} ürün bağlanabilir.`
    return ''
  }

  const handleCreatePost = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.title.trim() || !form.body.trim()) {
      notify('Lütfen gerekli alanları doldurun.', 'error')
      return
    }
    const bad = extrasError(form)
    if (bad) {
      notify(bad, 'error')
      return
    }
    createMutation.mutate(form)
  }

  const handleOpenEdit = (post: BlogPost) => {
    setEditingPost(post)
    setForm({
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt || '',
      body: post.body || '',
      author: post.author || '',
      cover_url: post.cover_url || '',
      status: post.status,
      category: post.category || '',
      related: (post.related_products ?? []).join(', '),
      enTitle: post.translations?.en?.title ?? '',
      enExcerpt: post.translations?.en?.excerpt ?? '',
      enBody: post.translations?.en?.body ?? '',
    })
  }

  const handleUpdatePost = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingPost) return
    if (!form.title.trim() || !form.body.trim()) {
      notify('Lütfen gerekli alanları doldurun.', 'error')
      return
    }
    const bad = extrasError(form)
    if (bad) {
      notify(bad, 'error')
      return
    }
    updateMutation.mutate({ post: editingPost, f: form })
  }

  // Oluştur ve düzenle formlarının ortak alanları.
  const renderForm = (submitLabel: string, onCancel: () => void) => (
    <>
      <div className="field">
        <label className="field__label">Yazı Başlığı <span style={{ color: 'var(--accent-danger)' }}>*</span></label>
        <input type="text" required value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Başlık girin..." />
      </div>

      <div className="settings-form-row settings-form-row-2col">
        <div className="field">
          <label className="field__label">Kısa Ad (URL)</label>
          <input type="text" value={form.slug} onChange={(e) => set({ slug: e.target.value })} placeholder="Boş bırakılırsa başlıktan üretilir" />
        </div>
        <div className="field">
          <label className="field__label">Yazar</label>
          <input type="text" value={form.author} onChange={(e) => set({ author: e.target.value })} />
        </div>
      </div>

      <div className="field">
        <label className="field__label">Kategori</label>
        <input
          type="text"
          list="blog-category-suggestions"
          maxLength={80}
          value={form.category}
          onChange={(e) => set({ category: e.target.value })}
          placeholder="Boş bırakılırsa kategorisiz"
        />
        <datalist id="blog-category-suggestions">
          {CATEGORY_SUGGESTIONS.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>

      <div className="field">
        <label className="field__label">Özet / Giriş</label>
        <input type="text" value={form.excerpt} onChange={(e) => set({ excerpt: e.target.value })} placeholder="Yazının kısa bir özetini yazın..." />
      </div>

      <div className="field">
        <label className="field__label">Kapak Görseli</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="text" inputMode="url" value={form.cover_url} onChange={(e) => set({ cover_url: e.target.value })} placeholder="https://… veya yükleyin" style={{ flex: 1 }} />
          <ImageUploadButton onUploaded={(url) => set({ cover_url: url })} />
        </div>
      </div>

      <div className="field">
        <label className="field__label">Yazı İçeriği (Markdown) <span style={{ color: 'var(--accent-danger)' }}>*</span></label>
        <textarea rows={10} required value={form.body} onChange={(e) => set({ body: e.target.value })} placeholder="Yazı içeriğini detaylı olarak buraya girin..." />
      </div>

      <div className="field">
        <label className="field__label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Package size={14} /> İlgili Ürünler
        </label>
        <textarea
          rows={2}
          value={form.related}
          onChange={(e) => set({ related: e.target.value })}
          placeholder="Ürün kısa adları (handle), virgülle ayırın: deprem-cantasi, duduk"
        />
        <p className="muted" style={{ fontSize: '0.74rem', marginTop: 4, marginBottom: 0 }}>
          Vitrinde yazının altında gösterilir. En fazla {MAX_RELATED} ürün; ürünün kısa adı ürün düzenleme sayfasında yazar.
        </p>
      </div>

      <div className="field" style={{ borderTop: '1px solid var(--border-primary)', paddingTop: 16, marginTop: 4 }}>
        <label className="field__label" style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
          <Globe size={14} /> İngilizce (EN) — boş bırakılırsa Türkçe gösterilir
        </label>
        <input type="text" placeholder="Title (EN)" value={form.enTitle} onChange={(e) => set({ enTitle: e.target.value })} style={{ marginBottom: 8 }} />
        <input type="text" placeholder="Excerpt (EN)" value={form.enExcerpt} onChange={(e) => set({ enExcerpt: e.target.value })} style={{ marginBottom: 8 }} />
        <textarea rows={6} placeholder="Body (EN, Markdown)" value={form.enBody} onChange={(e) => set({ enBody: e.target.value })} />
      </div>

      <div className="field">
        <label className="field__label">Durum</label>
        <select value={form.status} onChange={(e) => set({ status: e.target.value as 'draft' | 'published' })} style={{ width: '180px' }}>
          <option value="draft">Taslak</option>
          <option value="published">Yayınla</option>
        </select>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '24px', borderTop: '1px solid var(--border-primary)', paddingTop: '16px' }}>
        <button type="button" className="btn btn--secondary" onClick={onCancel}>
          İptal
        </button>
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </>
  )

  return (
    <>
      <Header
        title="Blog"
        subtitle="Yazıları oluşturun, düzenleyin ve yayınlayın"
        actions={
          <button className="btn btn--primary" onClick={handleOpenCreate}>
            <Plus size={16} /> Yazı Ekle
          </button>
        }
      />

      <div style={{ padding: '24px' }}>
        {/* Filter bar */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div className="header__search" style={{ flex: 1, minWidth: '220px' }}>
            <Search size={16} />
            <input
              type="text"
              placeholder="Yazı başlığı, kısa ad veya yazar ara..."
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
            style={{ width: 'auto', minWidth: '160px' }}
          >
            <option value="">Tüm Durumlar</option>
            <option value="published">Yayınlandı</option>
            <option value="draft">Taslak</option>
          </select>
        </div>

        {isLoading ? (
          <LoadingState label="Yazılar yükleniyor..." />
        ) : isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : posts.length === 0 ? (
          <EmptyState
            icon={<FileText size={26} />}
            title="Yazı bulunamadı"
            description={debounced || statusFilter ? 'Filtreye uygun blog yazısı yok.' : 'Henüz hiç yazı eklenmemiş.'}
          />
        ) : (
          <>
            <div className="table-container animate-fadeIn" style={{ opacity: isFetching ? 0.7 : 1 }}>
              <table>
                <thead>
                  <tr>
                    <th>Yazı Başlığı</th>
                    <th>Kategori</th>
                    <th>Yazar</th>
                    <th>Durum</th>
                    <th>Tarih</th>
                    <th style={{ textAlign: 'right' }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {posts.map((post) => (
                    <tr key={post.id}>
                      <td>
                        <div>
                          <div style={{ fontWeight: 600 }}>{post.title}</div>
                          <div className="muted" style={{ fontSize: '0.8rem', marginTop: '2px', maxWidth: '400px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {post.excerpt}
                          </div>
                        </div>
                      </td>
                      <td>
                        {post.category ? (
                          <span className="badge badge--neutral" style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
                            <Tag size={10} /> {post.category}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.875rem' }}>
                          <User size={13} className="muted" /> {post.author || '—'}
                        </span>
                      </td>
                      <td>
                        <Badge status={postStatus(post.status)} />
                      </td>
                      <td className="muted" style={{ fontSize: '0.82rem' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Calendar size={13} /> {new Date(post.published_at || post.created_at).toLocaleDateString('tr-TR')}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          <button className="btn btn--secondary btn--icon btn--sm" title="Görüntüle" onClick={() => setViewingPost(post)}>
                            <Eye size={14} />
                          </button>
                          <button className="btn btn--secondary btn--icon btn--sm" title="Düzenle" onClick={() => handleOpenEdit(post)}>
                            <Pencil size={14} />
                          </button>
                          <button className="btn btn--danger btn--icon btn--sm" title="Sil" onClick={() => setDeleteTarget(post)}>
                            <Trash2 size={14} />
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

      {/* View Modal */}
      {viewingPost && (
        <Modal title={viewingPost.title} onClose={() => setViewingPost(null)} size="lg">
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginBottom: '20px', borderBottom: '1px solid var(--border-primary)', paddingBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }} className="muted">
              <User size={14} /> <strong>Yazar:</strong> {viewingPost.author || '—'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }} className="muted">
              <Calendar size={14} /> <strong>Tarih:</strong> {new Date(viewingPost.published_at || viewingPost.created_at).toLocaleDateString('tr-TR')}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }} className="muted">
              <Link2 size={14} /> /{viewingPost.slug}
            </div>
            {viewingPost.category && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }} className="muted">
                <Tag size={14} /> <strong>Kategori:</strong> {viewingPost.category}
              </div>
            )}
            <div>
              <Badge status={postStatus(viewingPost.status)} />
            </div>
          </div>
          <div>
            {viewingPost.cover_url && (
              <img
                src={toReachableImageUrl(viewingPost.cover_url)}
                alt=""
                style={{ width: '100%', maxHeight: 260, objectFit: 'cover', borderRadius: 'var(--radius-md)', marginBottom: 16 }}
              />
            )}
            {viewingPost.excerpt && (
              <>
                <h4 style={{ fontWeight: 600, marginBottom: '8px' }}>Özet</h4>
                <p style={{ color: 'var(--text-secondary)', background: 'var(--bg-secondary)', padding: '12px', borderRadius: 'var(--radius-sm)', marginBottom: '20px', fontStyle: 'italic' }}>
                  {viewingPost.excerpt}
                </p>
              </>
            )}
            <h4 style={{ fontWeight: 600, marginBottom: '8px' }}>İçerik</h4>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: '1.7', color: 'var(--text-primary)' }}>{viewingPost.body}</div>
            {(viewingPost.related_products ?? []).length > 0 && (
              <>
                <h4 style={{ fontWeight: 600, margin: '20px 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Package size={14} /> İlgili Ürünler
                </h4>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {viewingPost.related_products.map((h) => (
                    <span key={h} className="badge badge--neutral">{h}</span>
                  ))}
                </div>
              </>
            )}
            {Object.entries(viewingPost.translations ?? {}).map(([locale, t]) => (
              <div key={locale} style={{ marginTop: 20, borderTop: '1px solid var(--border-primary)', paddingTop: 16 }}>
                <h4 style={{ fontWeight: 600, marginBottom: '8px', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Globe size={14} /> Çeviri ({locale.toUpperCase()})
                </h4>
                {t.title && <div style={{ fontWeight: 600, marginBottom: 6 }}>{t.title}</div>}
                {t.excerpt && <p className="muted" style={{ fontStyle: 'italic', marginBottom: 8 }}>{t.excerpt}</p>}
                {t.body && <div style={{ whiteSpace: 'pre-wrap', lineHeight: '1.7' }}>{t.body}</div>}
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Create Modal */}
      {isCreateOpen && (
        <Modal title="Yeni Blog Yazısı Ekle" onClose={() => setIsCreateOpen(false)} size="lg">
          <form onSubmit={handleCreatePost}>
            {/* AI ile Yaz — konudan taslak üretir, alanları doldurur */}
            <div style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', padding: '12px 14px', marginBottom: 18 }}>
              <label className="field__label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={14} style={{ color: 'var(--accent-primary)' }} /> AI ile Yaz
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={aiTopic}
                  maxLength={300}
                  onChange={(e) => setAiTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (aiTopic.trim().length >= 3) generateMutation.mutate()
                    }
                  }}
                  placeholder="Konu: ör. Deprem çantasında olması gerekenler"
                  style={{ flex: 2, minWidth: 220 }}
                />
                <input
                  type="text"
                  value={aiKeywords}
                  maxLength={300}
                  onChange={(e) => setAiKeywords(e.target.value)}
                  placeholder="Anahtar kelimeler (isteğe bağlı)"
                  style={{ flex: 1, minWidth: 160 }}
                />
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={generateMutation.isPending || aiTopic.trim().length < 3}
                  onClick={() => generateMutation.mutate()}
                >
                  <Sparkles size={14} /> {generateMutation.isPending ? 'Yazılıyor...' : 'Üret'}
                </button>
              </div>
              <p className="muted" style={{ fontSize: '0.74rem', marginTop: 6, marginBottom: 0 }}>
                Türkçe bir taslak üretir; başlık, kısa ad, özet ve içeriği doldurur. Gözden geçirip kaydedin.
              </p>
            </div>

            {renderForm('Yazıyı Ekle', () => setIsCreateOpen(false))}
          </form>
        </Modal>
      )}

      {/* Edit Modal */}
      {editingPost && (
        <Modal title="Yazıyı Düzenle" onClose={() => setEditingPost(null)} size="lg">
          <form onSubmit={handleUpdatePost}>{renderForm('Kaydet', () => setEditingPost(null))}</form>
        </Modal>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Yazıyı Sil"
          message={`"${deleteTarget.title}" yazısı kalıcı olarak silinecek ve vitrinden kalkacak. Emin misiniz?`}
          confirmLabel="Sil"
          danger
          loading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  )
}
