import { describe, expect, it } from 'vitest'
import { displayUrlWith, isOwnUploadPath } from './image-url'

// Saklanan değer yükleme ucunun cevabıdır; panel yalnızca gösterirken arka ucun
// adresini ekler. Geliştirmede API_BASE "/gobit" (Vite vekili), üretimde https.
describe('displayUrlWith', () => {
  for (const base of ['/gobit', 'https://api.depremtek.market']) {
    it(`${base}: kendi göreli yükleme adresini bağlar`, () => {
      expect(displayUrlWith(base, '/files/01ABC.webp')).toBe(`${base}/files/01ABC.webp`)
      expect(displayUrlWith(base, '/dtm/documents/doc_1')).toBe(`${base}/dtm/documents/doc_1`)
    })
    it(`${base}: eş-güçlüdür`, () => {
      const once = displayUrlWith(base, '/files/01ABC.webp')
      expect(displayUrlWith(base, once)).toBe(once)
      const r2 = displayUrlWith(base, 'https://pub-972575e25eda4755b1250ca6be181153.r2.dev/a/b.webp')
      expect(r2).toBe(`${base}/r2/a/b.webp`)
      expect(displayUrlWith(base, r2)).toBe(r2)
    })
  }
  it('diğer mutlak ve göreli adreslere dokunmaz', () => {
    for (const u of ['https://images.unsplash.com/x', 'data:image/png;base64,AA', 'blob:abc', '/static/x.png', '']) {
      expect(displayUrlWith('/gobit', u)).toBe(u)
    }
  })
})

describe('isOwnUploadPath', () => {
  it('yalnızca /files/ ve /dtm/documents/', () => {
    expect(isOwnUploadPath('/files/x.webp')).toBe(true)
    expect(isOwnUploadPath('/dtm/documents/doc_1')).toBe(true)
    expect(isOwnUploadPath('/gobit/files/x.webp')).toBe(false)
  })
})
