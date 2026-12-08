# Yönetim paneli ↔ siteler karşılaştırma raporu

**Tarih:** 6 Aralık 2026
**Panel:** yavuzyigitgayrimenkul.com/panel (`yavuzyigit-prime-estate` deposu)
**Siteler:** yavuzyigitgayrimenkul.com (ana site) ve karasukocaali.com (bu depo; ilanları ana siteden yansıtır)

> **Nasıl hazırlandı:** Rapor iki deponun kodu okunarak hazırlandı. Bu oturumdan canlı sitelere erişilemedi (ağ kapalı).
> Bu yüzden "çalışıyor" demek kodun doğru kurulduğu anlamına gelir. Yeşil/kırmızı durumun son sözü panelin
> **Ayarlar → Bağlantılar** ekranındadır; o ekran gerçek kontrol yapar.

---

## 1. Özet

- **Temel iş çalışıyor.** Panelde yayına alınan ilan iki sitede de görünür, kaldırılan iki siteden de kalkar.
  Satılan, pasif ve taslak ilanlar iki sitede de gizlidir. Videolar panelden onaylanınca iki sitede de çıkar.
- **Panel karasukocaali.com'u tanımıyor.** Panelde ikinci siteden hiç iz yok: görüntülenme, WhatsApp tıklaması,
  müşteri kaynağı, yayın kontrolü yalnız ana siteyi sayıyor. İkinci site "kör nokta".
- **Panelin verdiği bazı bilgiler karasukocaali.com'a ulaşmıyor.** Altyapı (yol, elektrik, su) bu sitede
  hep "seçilmemiş" görünüyor. Panelde girilmiş olsa bile böyle. TAKS ise hep "Belirtilmemiş" yazıyor.
- **Birkaç kart boşuna duruyor.** Bunlar ya hiçbir şey yapmıyor ya da artık var olmayan bir şeyi (n8n) anlatıyor.
- **CSV toplu yükleme riskli.** Bu yol ilanı tüm kontrolleri atlayıp doğrudan "yayında" olarak yazıyor.

---

## 2. Panel bölümleri ve iki sitedeki karşılığı

Durum kodları: ✅ çalışıyor · ⚠️ yarım çalışıyor · ❌ çalışmıyor veya boşuna

### Bugün

| Özellik | Ana site | karasukocaali.com | Durum | Not |
|---|---|---|---|---|
| Selamlama, 3 sayaç (Aranacak / Onay bekleyen / Yeni müşteri) | ✅ | — | ✅ İşe yarar | Günlük iş listesi |
| Yapılacaklar (ara, ertele, 3 gün sonra hatırlat) | ✅ | — | ✅ İşe yarar | |
| Onay kutusu | ✅ | — | ✅ İşe yarar | |
| Bağlantı satırları (Meta sayfa, Meta reklam, Cemre, Instagram) | ✅ | — | ✅ İşe yarar | Kırmızı satırın altında tek cümlelik çözüm yazıyor |
| Otomasyon durumu (Paylaşım kuyruğu, Günlük video, IndexNow, Instagram aktarımı) | ✅ | — | ✅ İşe yarar | Bu kayıtları artık sitenin kendisi yazıyor, n8n yok |
| "Sıcak müşteri" uyarısı | ⚠️ | — | ⚠️ | Yalnız panel açıkken çıkıyor. Telefona bildirim yok |

### Müşteriler

| Özellik | Durum | Not |
|---|---|---|
| Liste, kanal filtresi, müşteri sayfası, müşteri ekle | ✅ İşe yarar | |
| Cemre'nin yazdığı müşteri kaydı (telefonla tekilleştirme) | ✅ İşe yarar | |
| Müşterinin hangi siteden geldiği | ❌ Yok | karasukocaali.com'dan gelen müşteri ayırt edilmiyor (bkz. §3) |

### İlanlar

| Özellik | Ana site | karasukocaali.com | Durum | Not |
|---|---|---|---|---|
| 4 adımlı ilan formu, yayına alma kuralları | ✅ | ✅ | ✅ İşe yarar | Ana sitedeki R2 kopyası üzerinden iki sitede birden görünür |
| Satıldı / satışı geri al | ✅ | ✅ | ✅ İşe yarar | Satılan ilan iki sitede de gizli |
| Vitrin (öne çıkar) ve sıralama | ✅ | ✅ | ✅ İşe yarar | karasukocaali.com da aynı sırayı kullanıyor |
| Rezerve | ✅ | ✅ | ✅ İşe yarar | |
| Konut / arsa bilgileri (oda, kat, yol, elektrik, su…) | ✅ | ⚠️ | ⚠️ | Kartlardaki etiketler çıkıyor. Ama ilan sayfasındaki **"Altyapı" sekmesi hep "seçilmemiş"** diyor (bkz. §3) |
| TAKS / KAKS | ⚠️ | ⚠️ | ⚠️ | Panelde ayrı bir TAKS alanı yok (imar bilgisi metin olarak giriliyor). karasukocaali.com'da TAKS satırı hep "Belirtilmemiş" yazıyordu |
| Parsel sınırı (TKGM) | ✅ | ✅ | ✅ İşe yarar | İki site aynı sınırı gösteriyor |
| Paylaşım kartı (og_image) | ✅ | ✅ | ✅ İşe yarar | |
| "Son 7 gün görüntülenme" | ⚠️ | ❌ | ⚠️ | **Yalnız ana sitenin ziyaretleri sayılıyor**. karasukocaali.com hiç sayım göndermiyor |
| Yayın sonrası doğrulama ("Yayında" = ziyaretçi açabiliyor) | ✅ | ❌ | ⚠️ | Yalnız ana site kontrol ediliyor |
| Sosyal medyadan gelen taslaklar (Instagram'dan şimdi çek, Yoksay, Kalıcı sil) | ✅ | — | ✅ İşe yarar | |
| Drone videosundan Reels | ✅ | ✅ (videolar) | ✅ İşe yarar | `GITHUB_DISPATCH_TOKEN` yoksa iş, GitHub zamanlayıcısını bekliyor. Kasım'da bu günde ~2 kez çalıştı |
| İnşaat süreci videosu | ✅ | ✅ | ✅ İşe yarar | Yukarıdaki bekleme bunda da geçerli |
| Uydudan drone fotoğrafı | ✅ | ✅ (/drone) | ✅ İşe yarar | Kod iki depoda aynı. Değişiklik iki depoda birlikte yapılmalı |
| Yapay zekâ ile 3B drone görünümü / Arsaya ev yerleştir | ✅ | — | ✅ İşe yarar | Günlük sınır 30/40. OpenAI anahtarı gerekiyor |
| Stüdyo (eksik sesler, Manus ses yükleme, kanca performansı) | ✅ | — | ✅ İşe yarar | Video hattının ses arşivini besliyor |
| Sanal tur (360°) | ✅ | — | ⚠️ | Panelde var. Sonucun karasukocaali.com ilan sayfasında gösterildiği bir yer yok |

### Raporlar

| Özellik | Durum | Not |
|---|---|---|
| Satışlar (adet, tutar, komisyon) | ✅ İşe yarar | |
| Müşteriler (gelen, satışa dönüş) | ✅ İşe yarar | |
| İlanlar | ⚠️ | Görüntülenmeler yalnız ana sitenin |
| Cemre (cevaplanan, devredilen) | ✅ İşe yarar | |
| Reklamlar → **"Harcama: Hesaptan okunmuyor"** | ❌ Boşuna | Sabit yazı. Hiçbir zaman değer göstermiyor |
| Öneriler | ✅ | |

### Ayarlar

| Özellik | Durum | Not |
|---|---|---|
| Hesap | ✅ | |
| Bağlantılar (salt okunur liste) | ✅ İşe yarar | Güvenilir yeşil/kırmızı. Gizli değerler tarayıcıya gitmiyor |
| Reklam hesabı (Meta) + katalog CSV | ✅ | Reklam her zaman **duraklatılmış** açılıyor. Meta hesabında borç varsa reklam verilemiyor |
| Otomasyonlar ve Cemre / Cemre | ✅ | |
| **Bildirimler (e-posta tercihleri)** | ❌ Boşuna | Panelin kendi yazısı söylüyor: "E-posta gönderimi şu an kapalı". Düğmeler bir şeye bağlı değil |
| Toplu işlemler → İlan listesini indir | ✅ İşe yarar | |
| Toplu işlemler → **CSV ile toplu ilan yükleme** | ❌ Riskli | Bkz. §4 |
| Toplu parsel / kapak kartı yenileme | ✅ İşe yarar | |
| Bağlantılar → "Cemre müşteri kaydı" | ⚠️ | Eski genel kapı (`/api/public/cemre-contact`) silindi. Satır hâlâ duruyor; artık iç kaydı gösterdiği için zararsız ama adı yanıltıcı |
| Bağlantılar → "Meta pikseli" | ✅ | Yalnız ana site için. karasukocaali.com'da piksel ve Google Analytics yok |

---

## 3. Çalışmayan veya yarım çalışan noktalar (önem sırasıyla)

1. **karasukocaali.com ölçülmüyor.** Bu sitede ziyaret sayımı, Meta pikseli ve Google Analytics yok.
   Paneldeki görüntülenme sayıları, Raporlar ve reklam hedeflemesi bu sitenin ziyaretçisini görmüyor.
   Bu sitenin işe yarayıp yaramadığını panelden anlamanın yolu şu an yok.
2. **karasukocaali.com'dan gelen WhatsApp mesajı ilanı tanıtmıyor.** Mesaj yalnız
   "…(Ada: -, Parsel: -) ilanınız hakkında…" diyor (`src/lib/format.ts:73`). İçinde ilan bağlantısı ve ilan numarası yok.
   Ana site bağlantıyı mesajın sonuna koyuyor ki Cemre ilanı tanısın. Bu siteden gelen müşteri, Cemre'ye ve
   panele "hangi ilan" bilgisi olmadan düşüyor.
3. **Altyapı sekmesi hep boş.** Panelde yol, elektrik ve su seçiliyor. Ama `src/lib/mainSource.ts` bunları
   `infrastructure: null` yapıyor. Bu yüzden ilan sayfasındaki "Altyapı" sekmesi her ilanda "seçilmemiş" diyor.
   Kartlardaki etiketler doğru çıkıyor; yalnız sekme yanlış. Müşteri "altyapısı yok" diye okuyabilir.
4. **TAKS hep "Belirtilmemiş".** Panelde ayrı bir TAKS alanı yok; `mainSource.ts` de bu yüzden boş bırakıyor.
   Boş satır müşteriye "bilgi eksik" gibi görünüyor. Değer yoksa satır hiç gösterilmemeli.
5. **Panelin "Cemre Operasyon" bağlantısı eski olabilir.** karasukocaali.com/admin sayfası bir manus.space adresine
   yönlendiriyor. Cemre artık ana sitenin içinde çalışıyor. Bu adresin hâlâ işe yarayıp yaramadığı doğrulanmalı.
6. **Hızlı video başlatma anahtarı.** Drone ve inşaat videoları, `GITHUB_DISPATCH_TOKEN` tanımlı değilse
   GitHub zamanlayıcısını bekliyor. Bu bekleme saatler sürebiliyor. Bağlantılar ekranında anahtarın olup olmadığı görünmüyor.
7. **Sıcak müşteri uyarısı yalnız panel açıkken.** Panel kapalıyken gelen sıcak müşteri için telefona bildirim gitmiyor.

## 4. Boşuna olan veya kaldırılması önerilen özellikler

| Özellik | Neden | Öneri |
|---|---|---|
| Ayarlar → Bildirimler (e-posta) | E-posta gönderimi yok. Tercihler saklanıyor ama hiçbir şey göndermiyor | Kaldırın ya da gerçek bir bildirim kanalı bağlayın (bkz. §5) |
| Raporlar → "Harcama: Hesaptan okunmuyor" | Hiç değer göstermiyor | Meta'dan harcamayı okuyun ya da satırı kaldırın |
| **CSV ile toplu ilan yükleme** | İlanı `published` yazıyor: yayın kuralları, zorunlu konut/arsa bilgisi ve yayın doğrulaması atlanıyor. Sütunları (title, type, region, …) bugünkü forma uymuyor. Aynı slug'lı ilanın üstüne yazıyor | Kaldırın ya da ilanları "taslak" olarak açacak şekilde değiştirin |
| `AdminListingActions`, `ListingSyncHealthCard` | Kodda duruyor, hiçbir yerde kullanılmıyor | Silin |
| karasukocaali.com'daki eski Supabase yolu (`VITE_LISTING_SOURCE=local`, `src/lib/supabase.ts`, `supabase/migrations`) | Site artık ana siteden okuyor. Eski Supabase projesine erişilemiyor | Kapalı kalsın. Bir süre sonra silinebilir |
| karasukocaali.com ses anlatımı (AudioOverviewPlayer, sesli tur) | Ana siteden ses alanı gelmiyor (`audio_narration_url: null`). Hiçbir ilanda çıkmıyor | Ana site ses verirse bağlayın, vermezse silin |
| roadmap.md ve AGENTS.md'deki n8n maddeleri | "CEMRE_CONTACT_KEY", "N8N_CEMRE_WEBHOOK_URL", "n8n heartbeat", "Meta webhooks n8n'de" maddeleri artık doğru değil. Yeni çalışmalarda yanlış yönlendirir | Temizleyin |

## 5. Eklenmesi önerilen özellikler (önce en çok getirenler)

1. **İki site ölçümü (en önemlisi).** karasukocaali.com ilan sayfası açılınca ve WhatsApp'a basılınca ana sitenin
   sayım kapısına `site=karasukocaali` bilgisiyle bir kayıt gitsin. Panelde ilan başına "Ana site / Karasukocaali"
   ayrımı görünsün. Böylece ikinci sitenin müşteri getirip getirmediği ilk kez görülür.
2. **WhatsApp mesajına ilan bağlantısı.** karasukocaali.com mesajı ana siteyle aynı biçimde olsun: başlık, ilan no,
   yer, fiyat ve sonda ilan bağlantısı. Cemre ilanı tanır, müşteri kaydına doğru ilan düşer. Küçük bir değişiklik.
3. **Müşteri kaynağında site bilgisi.** Müşteri kartında "karasukocaali.com'dan geldi" yazsın (2. maddeyle birlikte gelir).
4. **Yayın doğrulamasına ikinci site.** İlan yayına alınınca panel `karasukocaali.com/ilan/<slug>` adresinin de açıldığını
   kontrol etsin; açılmıyorsa sarı uyarı versin.
5. **Bağlantılar'a "karasukocaali.com" satırı.** Site açılıyor mu, ilan sayısı ana siteyle aynı mı, son yansıtma ne zaman?
   Tek satır, yeşil/kırmızı.
6. **Altyapı ve TAKS düzeltmesi** (§3, madde 3–4). Bu depoda küçük bir değişiklik.
7. **Telefona sıcak müşteri bildirimi.** WhatsApp hattı zaten bağlı. Sıcak müşteri olunca size kısa bir WhatsApp mesajı
   gitsin. Böylece boş duran "Bildirimler" kartı gerçek bir işe yarar.
8. **Reklam harcaması.** Meta reklam hesabından günlük harcamayı okuyup Raporlar'da gösterin. "Gelen müşteri başına maliyet" çıkar.
9. **Cemre sohbet balonu karasukocaali.com'da da olsun.** Ana sitedeki Cemre motoru aynı adresle kullanılabilir.
   Ziyaretçi WhatsApp'a geçmeden soru sorabilir.
10. **Kampanya ve bölge metinleri panelden.** karasukocaali.com'daki 3 kampanya sayfası ve bölge yazıları kodda sabit.
    Değiştirmek için geliştirici gerekiyor. İleride panele küçük bir "Kampanya metni" alanı eklenebilir (öncelik düşük).

## 6. Önerilen sıra

| Sıra | İş | Depo | Büyüklük |
|---|---|---|---|
| 1 | WhatsApp mesajına ilan bağlantısı + Altyapı/TAKS düzeltmesi | bu depo | Küçük |
| 2 | CSV yüklemeyi taslağa çevir ya da kaldır; Bildirimler ve Harcama kartlarını kaldır; ölü kodu sil | ana site | Küçük |
| 3 | İki site ölçümü + müşteri kaynağında site bilgisi | iki depo | Orta |
| 4 | Yayın doğrulamasına ve Bağlantılar'a karasukocaali.com | ana site | Küçük–orta |
| 5 | Telefona sıcak müşteri bildirimi, reklam harcaması | ana site | Orta |
| 6 | Sohbet balonu karasukocaali.com'da, kampanya metinleri panelden | iki depo | Orta |

## 7. Yapılanlar (8 Aralık 2026)

5. bölümdeki ilk 7 öneri yapıldı. Kod iki depoda; canlıya geçmesi için iki sitenin de yayınlanması gerekir.

| # | İş | Durum |
|---|---|---|
| 1 | İki site ölçümü: karasukocaali.com görüntülenme / WhatsApp / arama kayıtları ana siteye `channel=karasukocaali` ile yazılıyor; ilan sayfasında "karasukocaali.com payı" satırı | ✅ Kod hazır |
| 2 | WhatsApp mesajı: başlık, ilan no, yer, fiyat ve sonda `karasukocaali.com/ilan/<slug>` bağlantısı; Cemre bu bağlantıyı tanıyor | ✅ Kod hazır |
| 3 | Müşteri kartında "karasukocaali.com'dan geldi" (`leads.referral_ref = karasukocaali`) | ✅ Kod hazır |
| 4 | Yayın doğrulaması: yayına alınca karasukocaali.com'da da açıldığı kontrol ediliyor; açılmazsa sarı uyarı | ✅ Kod hazır |
| 5 | Bağlantılar'da "karasukocaali.com" satırı: site açılıyor mu, ilan sayısı ana siteyle aynı mı | ✅ Kod hazır |
| 6 | Altyapı sekmesi panel seçimlerinden doluyor; TAKS satırı değer yoksa gizleniyor | ✅ Kod hazır |
| 7 | Sıcak müşteri olunca kişisel numaraya WhatsApp bildirimi; Bağlantılar'da durum satırı | ⚠️ Ayar bekliyor: `SICAK_BILDIRIM_NUMARA` (ve 24 saat dışı için onaylı şablon `SICAK_BILDIRIM_SABLON`) |

Canlıya alma sırası: önce ana site (yeni `/api/public/ilan-olay` kapısı), sonra karasukocaali.com.

