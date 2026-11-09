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
