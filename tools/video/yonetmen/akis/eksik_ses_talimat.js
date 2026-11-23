// Yalnız önbellekte OLMAYAN cümleler gelir (video hattı ses_manus.py önce arşive/önbelleğe bakar). Dosya adı sahne-<no>.mp3.
const NL = String.fromCharCode(10);
const b = $input.first().json.body || {};
const metinler = (b.metinler || []).filter(m => m && m.soz && Number(m.no) > 0).slice(0, 20);
if (!metinler.length) throw new Error('metin yok');
const liste = metinler.map(m => 'sahne-' + Number(m.no) + '.mp3:' + NL + '"' + String(m.soz).replace(/"/g, "'") + '"').join(NL + NL);
const prompt = [
  'Sadece seslendirme hazırla. Video YAPMA, görsel üretme.', '',
  'Aşağıdaki ' + metinler.length + ' metni Türkçe, doğal bir kadın sesiyle ayrı ayrı seslendir. Profesyonel bir gayrimenkul tanıtım sunucusu gibi bilgilendirici, sıcak, canlı, net ve güven veren bir tonla konuş; acele etme, bağırma, abartılı satış dili kullanma. Robot gibi ya da metin okur gibi olmasın, akıcı ve sıcak olsun. Bütün dosyalarda aynı ses ve aynı ton olsun.', '',
  'KURALLAR:',
  '- ÇOK ÖNEMLİ: Her metnin TAMAMINI baştan sona eksiksiz oku. Hiçbir cümleyi, kelimeyi ya da sayıyı atlama, kısaltma, kesme.',
  '- ÇOK ÖNEMLİ: Kaydın BAŞINDA en az bir saniye, SONUNDA en az bir saniye sessizlik BıRAK. Sessizliği kırpma, dosyayı sıkıştırma. (Geçmişte ilk kelime — "Fiyatı", "Elektrik", "Müstakil" gibi — kaydın başından kesildiği için videolar kullanılamadı.)',
  '- İlk kelime tam duyulmalı: kayıt, cümlenin ilk harfinden önce başlamalı; son kelime de sonuna kadar duyulmalı.',
  '- Normal konuşma hızında oku (hızlandırma yapma). Sayıları açıkça ve tane tane söyle.',
  '- Metinleri kelimesi kelimesine oku. Hiçbir şey ekleme, çıkarma ya da değiştirme.',
  '- Teslim etmeden önce her dosyayı BAŞTAN dinle: ilk kelime ve son kelime eksiksiz duyuluyor mu kontrol et; eksikse yeniden kaydet.',
  '- Müzik veya ses efekti ekleme.',
  '- Her metni ayrı bir MP3 dosyası olarak kaydet. Dosya adları tam olarak aşağıdaki gibi olsun.',
  '- Sadece bu MP3 dosyalarını teslim et, başka dosya üretme.', '',
  liste
].join(NL);
return [{ json: { prompt, baslik: String(b.baslik || 'video').slice(0, 80), adet: metinler.length } }];
