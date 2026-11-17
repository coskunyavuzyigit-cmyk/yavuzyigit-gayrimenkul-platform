# Video Yönetmen V2 (n8n: "Video Yönetmen (yapay zekâ kurgu + Manus ses)", 8suFNvq65JdeaKcZ)

Bu klasör n8n'deki kod düğümlerinin yedeğidir (çalışan sürüm n8n'dedir).

Akış: İlan Bilgisi → 1 Yönetmen İstemi → OpenAI → 2 Editör İstemi → OpenAI → 3 Planı Çöz
→ (kelime > bütçe+4 ise 4 Kısaltma İstemi → OpenAI → 5 Kısaltmayı Uygula, en fazla 2 tur; sığmazsa süre 40 sn’ye kadar uzar) → 6 Ses Talimatı → Manus.

Webhook'lar:
- POST /webhook/video-yonetmen-k8p3  {ilan_id, foto_olcumleri, gorsel_zeka, video_kareleri, sadece_plan}
- GET  /webhook/video-yonetmen-ses-k8p3?task=<manus_task_id>
- POST /webhook/video-kontrol-k8p3   {senaryo, duyulan, kareler, sure_sn}  → 7/8 son kontrol (tools/video/video_kontrol.py)

OpenAI yanıtları "dosya" olarak alınıp UTF-8 çözülür (n8n'in karakter tahmini emoji + Türkçe metni bozuyordu).
Yönetmen çıktısı: kurgu (harita zorunlu, plan sırası, hareket, geçiş, ikinci açı, altyazı), senaryo, aciklama/hashtagler/youtube_baslik,
kalite puanı, eksik_cekimler, yardimci_program_onerileri (yalnız açık kaynak).

Şablon tarafı (tools/video): plan_isi.py → sablon_v6.py (Whisper ses kontrolü + altyazı, ses hızı ≤ %10, kesme/yumuşak/kaydırma geçiş)
→ video_kontrol.py (bitmiş videonun yönetmen denetimi). Gerekli Python paketi: faster-whisper==1.2.1 (MIT).

Süre: Yönetmen hedef_sure_sn seçer (30 varsayılan, gerekirse en fazla 40). Kelime bütçesi = 42 + (süre-30)×1,9.
Kısaltma ev seçeneği sahnesini korur; iki turdan sonra sığmıyorsa yazılım süreyi 40 sn'ye kadar uzatır.

Konut (daire / villa / müstakil ev): listings.alt_tur + listings.konut (jsonb). Yönetmen konut kurallarına geçer
(oda sırası, oda etiketi, "yoruma EV yazın" kapanışı); gorsel_zeka --konut ile oda tanır; şablon iç mekânda
dikey çizgi + ton düzeltmesi, derinlikli kamera (Depth Anything V2 Small), konut kapağı uygular.

Arsa: panel listings.arsa (jsonb: tapu_turu, imar, ruhsat, yol, elektrik, su, egim, cephe_m, ev_durumu, ev_m2, ev_bedeli_tl, teslim_ay)
alanını zorunlu ister; İlan Bilgisi sorgusu bunu da çeker. Yönetmen bu alanı en güvenilir kaynak sayar; tapu türü girildiyse
kat irtifakı tahmini (ilan m² < TKGM ana parsel m²) yerine panelin seçimi kullanılır.

## Kural katmanı (17 Kasım 2026, yayındaki sürüm 4b67cb31; geri dönüş c68de997)
Kurallar artık koda değil n8n veri tablosuna yazılır: **yonetmen_kurallari** (36 kural; sütunlar kural_no, konu, kural,
kimin_icin, oncelik, aktif, kaynak, tarih). Kural değiştirmek = yeni satır eklemek; aynı kural_no'nun en yeni tarihlisi geçerli.

Yeni düğümler (dosyalar bu klasörde):
- **Kuralları Oku / Kuralları Topla** (Yönetmen, Drone, Kontrol yolları) → `kurallari_topla.js`: tablodan aktif ve en yeni kuralları seçer.
- **Kural Katmanı** (Yönetmen, Editör, Kısaltma, Kontrol, Drone Yönetmen, Drone Editör) → `kural_katmani.js` (`__ROL__` yerine rol):
  her yapay zekâ çağrısından hemen önce eski istemdeki çelişen satırları ayıklar (36–42 kelime, "söz = görüntü", "önünüzde")
  ve role ait kuralları "MARKA SAHİBİNİN GÜNCEL KURALLARI" başlığıyla ekler.
- **Kural Bekçisi** (Planı Çöz ve Kısaltmayı Uygula'dan sonra) → `kural_bekcisi.js`: bütçe 60 kelime, sahne ≤12, süre ≤40 sn,
  ekranı anlatan söz, "Dikkat" ile başlama, ilk sahnede fiyat; sorun varsa Kısaltma turu bunları düzeltir.
- Ses talimatlarında ton: "sıcak, canlı, abartısız".
- `ops_A/B/C.json`: n8n'e uygulanan işlem paketleri (kayıt amaçlı).

Aynı sınırlar yazılımda da var: `on_kontrol.py` plan_denetle (render'dan önce), `drone_is_hazirla.py` YASAK_SOZ,
`sablon_v6.py` ritim uzatması 40 sn'yi aşamaz, `video_kontrol.py` donma + ses seviyesi (LUFS) + sessizlik ölçümü.
Eski kelime bütçesi satırı (42 + …) geçersizdir.
