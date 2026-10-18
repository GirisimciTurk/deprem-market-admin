# depremTek Yönetim Paneli (Kontrol Merkezi)

depremtek.market pazaryerinin operatör paneli: satıcılar, ürün onayları, moderasyon
(yorumlar, sorular, mesajlaşmalar), uzman kartları, hizmet/HavarTek talepleri, komisyon,
kargo tarifesi, sözleşmeler, faturalar, analitik ve ayarlar. Satış operasyonu (ürün ekleme,
stok, kargolama) satıcı panelindedir (`deprem-market-vendor`).

React 19 + TypeScript + Vite ile yazılmış statik bir SPA'dır; tüm veriyi **gobit** arka ucundan
(`deprem-market-gobit`) alır. Operatör uçları `/admin/v1/marketplace/...`, gobit çekirdek uçları
`/admin/v1/...` altındadır; giriş `POST /admin/v1/auth/login` ile alınan bearer token'la yapılır.

## Ortam değişkenleri

`.env.example` dosyasını `.env` olarak kopyalayın. Vite `VITE_*` değerlerini **derleme anında**
gömer; canlıda Docker build-arg olarak verilir (bkz. `Dockerfile`).

| Değişken | Açıklama |
|---|---|
| `VITE_GOBIT_BACKEND_URL` | gobit arka ucunun adresi (varsayılan `http://localhost:9100`). Geliştirmede CORS'a takılmamak için `/gobit` verilebilir; `vite.config.ts` bunu `localhost:9100`'e vekiller. |
| `VITE_GOBIT_PUBLISHABLE_KEY` | gobit vitrin anahtarı (`pk_…`). Yalnız giriş öncesi şifre sıfırlama uçlarında kullanılır; gizli değildir. |
| `VITE_STOREFRONT_URL` | Vitrin adresi, bölge önekiyle (ör. `https://depremtek.market/tr`); ürün ve uzman profili bağlantıları için. |

## Komutlar

```bash
npm install        # bağımlılıklar
npm run dev        # geliştirme sunucusu
npm run build      # tip denetimi (tsc -b) + üretim derlemesi → dist/
npm run lint       # eslint
npm test           # vitest
npx tsc -b --noEmit  # yalnız tip denetimi
```

## Dağıtım

`main` dalına her push, `.github/workflows/deploy.yml` ile canlı sunucuya otomatik dağıtılır
(rsync + sunucuda `docker compose build admin`). Doğrudan `main`'e push etmeyin; dal açıp PR ile
ilerleyin. Geliştirici notları için `CLAUDE.md`'ye bakın.
