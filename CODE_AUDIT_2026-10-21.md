# Kod Düzeyi Denetim Raporu

**Proje:** Yavuzyiğit Gayrimenkul Platform  
**Denetim tarihi:** 21 Ekim 2026  
**Kapsam:** TypeScript/Vite kaynakları, Supabase migration'ları, Edge Functions, secret kullanımı, bağımlılıklar ve build/lint sonuçları.  
**Durum:** Denetim salt-okuma yapılmıştır; uygulama kodu değiştirilmemiştir.

## Genel sonuç

Production build ve TypeScript typecheck başarılıdır. Ancak güvenlik açısından kritik iki yetkilendirme açığı ve birkaç yüksek etkili yapılandırma problemi bulunmaktadır. En önemli konu, bazı Edge Function'ların gerçek kullanıcı/admin oturumu doğrulamadan service-role anahtarıyla işlem yapmasıdır. Bu durum kamuya açık istemcilerin maliyet üreten AI/seslendirme işlemlerini tetiklemesine ve Instagram içe aktarma/senkronizasyonunun dışarıdan çalıştırılmasına yol açabilir.

| Kontrol | Sonuç |
|---|---|
| `npm run typecheck` | Başarılı |
| `npm run build` | Başarılı |
| `npm run lint` | Başarısız: 45 error, 9 warning |
| `npm audit --omit=dev` | 1 yüksek önem dereceli transitive `ws` bulgusu |
| Secret değerleri Git'e yazılmış mı? | Denetlenen kopyada `.env`/secret dosyası yok |

## Kritik bulgular

### K1 — `create-admin-user` herkese açık

**Dosya:** `supabase/config.toml:1-2`  
**Kod:** `supabase/functions/create-admin-user/index.ts:9-78`

Fonksiyon `verify_jwt = false` ile yayınlanıyor ve endpoint içinde çağıranın admin olup olmadığı kontrol edilmiyor. Fonksiyon, sunucu secret'larından `ADMIN_EMAIL` ve `ADMIN_PASSWORD` okuyup service-role ile admin kullanıcı oluşturuyor. Secret'lar mevcut değilse işlem başarısız olur; ancak endpoint'in herkese açık bırakılması gereksiz saldırı yüzeyi oluşturur ve yanlış yapılandırmada admin provisioning endpoint'ini dışarıya açar.

**Risk:** Admin hesabı oluşturma akışının dışarıdan tetiklenmesi, endpoint'in varlığının keşfedilmesi ve yapılandırma hatalarının açığa çıkması.

**Öneri:** Bu fonksiyonu ilk kurulum dışında deploy etmeyin veya ayrı bir bootstrap secret/header ile koruyun. En güvenlisi `verify_jwt = true` + admin doğrulaması; ilk kullanıcı oluşturma gerekiyorsa tek kullanımlık, süreli bootstrap token ve rate limit uygulanmasıdır.

### K2 — Instagram sync dışarıdan service-role ile çalıştırılabiliyor

**Dosya:** `supabase/config.toml:16-17`  
**Kod:** `supabase/functions/instagram-sync/index.ts:35-110`

`verify_jwt = false`. Fonksiyon gelen istekte JWT, admin rolü veya özel cron secret'ı doğrulamadan service-role client oluşturuyor. Ardından `site_settings` okuyor, `ig_sync_log` yazıyor, ilan oluşturabiliyor ve `ig_sync_autopublish` açıksa ilan yayınlayabiliyor.

**Risk:** Herhangi bir dış istemci profil scrape işlemi başlatabilir; ayara bağlı olarak ilan import/yayınlama, Storage yazımı ve dış ağ istekleri tetiklenebilir. `force=true` ile aralık kontrolü de aşılabiliyor.

**Öneri:** İki ayrı kullanım yolu tasarlayın: admin UI için gerçek Supabase kullanıcı JWT'si + `is_admin()` kontrolü; cron için ayrı `CRON_SECRET` doğrulaması. `force` parametresi yalnızca admin/cron yetkisiyle kabul edilmeli. Rate limit ve eşzamanlı çalışma kilidi de eklenmeli.

### K3 — AI ve seslendirme fonksiyonları kullanıcı rolünü doğrulamıyor

**Dosyalar:**

- `supabase/config.toml:4-8`
- `supabase/functions/generate-voiceover/index.ts:18-115`
- `supabase/functions/manus-ai/index.ts:22-156`

Bu fonksiyonlar `verify_jwt = true` olsa da kod içinde JWT'deki kullanıcı/rol doğrulanmıyor. Frontend çağrıları kullanıcı access token'ı gönderiyor; fakat Edge Function içinde token'dan admin rolü okunmuyor. Bu nedenle oturum açmış herhangi bir authenticated kullanıcı, function'a doğrudan istek atarak ElevenLabs veya Manus API maliyeti oluşturabilir. Projenin tek tenant/admin tasarımında bu sınır açıkça uygulanmalı.

**Risk:** Yetkisiz maliyet üretimi, prompt abuse, API kotasının tüketilmesi ve uzun süreli Manus polling ile kaynak tüketimi.

**Öneri:** Ortak bir `requireAdmin(req)` yardımcı fonksiyonu kullanın. `Authorization` bearer token'ını Supabase auth ile doğrulayın; `app_metadata.role === 'admin'` değilse 403 döndürün. Metin uzunluğu, payload boyutu, action ve günlük/istemci başına rate limit ekleyin.

### K4 — Import fonksiyonları service-role kullanıyor; publish kontrolü admin'e bağlı değil

**Dosyalar:**

- `supabase/functions/import-instagram-archive/index.ts:51-72`
- `supabase/functions/import-instagram-url/index.ts:42-67`
- `src/lib/googleDriveImport.ts:124-135`

Archive import function, frontend'den Supabase anon key'i bearer olarak gönderiyor. Supabase gateway JWT doğrulaması anon JWT'yi kabul edebildiği için bu, gerçek admin oturumu anlamına gelmeyebilir. Function sonrasında service-role client kullanıyor. Instagram URL import'ta `publish` body alanı doğrudan kabul ediliyor; function içinde admin rolü doğrulanmadan `publish=true` ile yayın akışına girme riski bulunuyor.

**Risk:** Dışarıdan ilan oluşturma/yayınlama, Storage'a dosya yükleme, Instagram/Drive dış ağ çağrıları ve maliyet/abuse.

**Öneri:** Frontend'de `Authorization` için gerçek `supabase.auth.getSession().data.session.access_token` kullanın; Edge Function'da token'ı doğrulayıp admin rolünü zorunlu kılın. `publish` değerini yalnızca doğrulanmış admin için kabul edin; normal kullanıcı isteğini daima draft'a zorlayın.

## Yüksek önem dereceli bulgular

### Y1 — `site_settings` içinde operasyonel ayarlar anonymous SELECT'e açık

**Dosya:** `supabase/migrations/20261020122749_20261020130000_lockdown_anon_grants_and_settings_columns.sql:50-67`

Anonymous role'a şu alanlar veriliyor: `ig_sync_profile_url`, `ig_sync_autopublish`, `ig_sync_interval_min`, `ig_sync_last_run`. Bunlar API key değildir; ancak Instagram profil URL'si, otomatik yayınlama tercihi ve operasyonel çalışma bilgisi kamuya açık olmak zorunda değildir. Migration açıklamasında “public/safe columns” olarak işaretlenmiş olmaları bu riski ortadan kaldırmıyor.

**Öneri:** Anonymous grant listesinden bu dört alanı çıkarın. Public site için yalnızca şirket iletişim/marka/sosyal/map alanlarını bırakın. Admin/Edge Function erişimi service-role veya admin JWT üzerinden devam etsin.

### Y2 — `site_settings` secret kolonları DB'de tutuluyor; sınır doğru olsa da frontend tipi ve `select('*')` güvenli varsayıma dayanıyor

`elevenlabs_api_key`, `manus_api_key`, `google_drive_api_key` kolonları admin paneli ayar modelinde bulunuyor. Anonymous column grant ile korunmaları doğru yönde; ancak frontend `src/lib/siteSettings.ts:77-80` ve `101-104` satırlarında `select('*')` kullanıyor. Kolon bazlı grant davranışı deployment/PostgREST ayarlarına bağlı kırılgan bir sözleşme oluşturuyor.

**Öneri:** Public istemcide açık bir kolon listesi kullanın. Admin ayarları için ayrı bir admin-only sorgu veya secret manager kullanın. API secret'larının mümkünse `site_settings` yerine Supabase project secrets içinde tutulması daha güvenlidir.

### Y3 — `VITE_ELEVENLABS_API_KEY` ve `VITE_MANUS_API_KEY` browser bundle'ına sızabilir

**Dosya:** `src/lib/siteSettings.ts:43-44`

Fallback nesnesi şu değişkenleri doğrudan frontend build'ına alıyor:

```ts
elevenlabs_api_key: import.meta.env.VITE_ELEVENLABS_API_KEY ?? null,
manus_api_key: import.meta.env.VITE_MANUS_API_KEY ?? null,
```

`VITE_` ile başlayan değişkenler Vite tarafından browser bundle'ına gömülür. Bu değerler gerçekten tanımlıysa kullanıcı bunları tarayıcı kaynaklarından okuyabilir. Edge Function zaten server-side key okuma mantığına sahip olduğundan bu fallback'ler kaldırılmalı.

**Öneri:** `VITE_ELEVENLABS_API_KEY` ve `VITE_MANUS_API_KEY` kullanımını kaldırın. Yalnızca Edge Function secrets kullanın; frontend'e anahtar değerini hiç döndürmeyin.

### Y4 — `listing-og` service-role ile public ID sorguluyor

**Dosya:** `supabase/config.toml:19-20`, `supabase/functions/listing-og/index.ts`

OG crawler desteği için function'ın public olması anlaşılabilir. Ancak function service-role ile RLS'yi bypass ediyor; bu nedenle sorgu seviyesinde `status = 'published' AND is_verified = true` filtresi kesin olarak uygulanmalıdır. Mevcut dosyanın ilk bölümünde bu şartı zorlayan bir auth yok; sorgu bölümü ayrıca doğrulanmalıdır.

**Öneri:** Public function yalnızca `id` biçimini doğrulasın, tek sorguda `status` ve `is_verified` filtrelerini zorunlu uygulasın; taslak/verified olmayan kayıt için 404 dönsün. Döndürülen alanlar allowlist ile sınırlı kalmalı.

## Kod kalitesi ve işlevsel riskler

### L1 — Lint tamamen temiz değil

`npm run lint` sonucu **45 error ve 9 warning** verdi. Hatalar özellikle şuralarda yoğunlaşıyor:

- `src/components/FlyToViewer.tsx`: çok sayıda `@ts-ignore`, kullanılmayan değişkenler
- `src/components/GlobeMap.tsx` ve `MiniTestViewer.tsx`: `@ts-ignore`
- `src/lib/googleDriveImport.ts`: `any` kullanımları
- `src/lib/ogShare.ts`, `showcaseImage.ts`, `smartSearch.ts`: kullanılmayan değişkenler
- `src/pages/AdminPage.tsx`, `HomePage.tsx`, `ListingDetailPage.tsx`: kullanılmayan değerler
- Edge Functions: `any`, kullanılmayan fonksiyonlar ve `prefer-const`

Bunlar build'i durdurmuyor; ancak gelecekte gerçek hataların lint çıktısında kaybolmasına neden oluyor.

### L2 — `dangerouslySetInnerHTML` kontrollü olsa da bakım riski taşıyor

**Dosya:** `src/components/FlyToViewer.tsx:656`

Kod `escapeHtml(parcelInfo.html)` çağırıyor; bu XSS riskini azaltıyor. Yine de HTML üretimi ve escape işlemi aynı bileşen içinde olduğu için ileride yeni bir HTML alanı eklenirse güvenlik açığı oluşabilir.

**Öneri:** HTML yerine yapılandırılmış veri render edin veya tek bir doğrulanmış sanitizer yardımcı fonksiyonu kullanın. `escapeHtml` için test ekleyin.

### L3 — Bağımlılık bulgusu

`npm audit --omit=dev` sonucu `ws` paketi için bir yüksek önem dereceli transitive bulgu raporlandı: `>=8.0.0 <8.21.0` aralığı. Etkilenen paket zinciri ve güncellenebilir sürüm `npm audit fix --dry-run` ile incelenmeli; doğrudan körlemesine lockfile değiştirilmemeli.

### L4 — Büyük bundle

Vite build, 500 kB üzeri chunk uyarısı verdi. `index-BLOyjTbX.js` yaklaşık 549 kB; ayrıca jsPDF ve html2canvas ayrı büyük chunk'lar. Bu doğrudan güvenlik açığı değildir ancak mobil açılış performansını etkiler.

**Öneri:** Admin/rapor/3D özelliklerini `dynamic import()` ile bölün; public ana sayfada gerekli olmayan Cesium, jsPDF ve html2canvas'ı başlangıç bundle'ından çıkarın.

## Öncelikli düzeltme planı

### P0 — Üretime devam etmeden

1. `create-admin-user` endpoint'ini kapatın veya bootstrap secret + rate limit ile koruyun.
2. `instagram-sync` için admin JWT veya ayrı cron secret doğrulaması ekleyin.
3. `generate-voiceover`, `manus-ai`, `import-instagram-url` ve `import-instagram-archive` içinde ortak admin yetkilendirmesi uygulayın.
4. `publish=true` değerini yalnızca admin doğrulamasından sonra kabul edin.
5. `VITE_ELEVENLABS_API_KEY` ve `VITE_MANUS_API_KEY` fallback'lerini kaldırın.

### P1 — Güvenlik sertleştirme

1. Anonymous `site_settings` grant listesinden Instagram sync alanlarını çıkarın.
2. Public endpoint'lere rate limit, payload limiti ve timeout ekleyin.
3. `listing-og` sorgusunu published + verified filtreleriyle kesinleştirin.
4. `site_settings` için `select('*')` yerine açık kolon listeleri kullanın.
5. Secret'ları DB yerine Supabase project secrets'a taşıyın.

### P2 — Kod kalitesi

1. 45 lint error'u dosya bazında temizleyin.
2. `@ts-ignore` yerine gerekçeli `@ts-expect-error` veya Cesium tip adaptörü kullanın.
3. `any` tiplerini DTO/interface'lerle değiştirin.
4. `ws` bağımlılık zincirini güncelleyin.
5. Public/admin/3D bundle'larını bölün.

## Denetim sınırları

Bu denetim statik kaynak analizi, TypeScript, ESLint, production build, migration incelemesi ve `npm audit --omit=dev` ile sınırlıdır. Gerçek Supabase production politikalarının ve Edge Function secret'larının canlı ortamda hangi sürümde olduğunu doğrulamak için bağlı Supabase projesinde ayrıca migration/advisor kontrolü gerekir. Bu rapor sırasında canlı veritabanına değişiklik uygulanmamıştır.
