// Manus için seslendirme talimatı (son plan üzerinden)
const NL = String.fromCharCode(10);
const p = $input.first().json;
const sahneler = p.plan.sahneler;
const metinler = sahneler.map(s => 'sahne-' + s.no + '.mp3:' + NL + '"' + s.soz + '"').join(NL + NL);
const prompt = [
  'Sadece seslendirme hazırla. Video YAPMA, görsel üretme.', '',
  'Aşağıdaki ' + sahneler.length + ' metni Türkçe, doğal bir kadın sesiyle ayrı ayrı seslendir. Profesyonel bir gayrimenkul tanıtım sunucusu gibi bilgilendirici, sıcak, canlı, net ve güven veren bir tonla konuş; acele etme, bağırma, abartılı satış dili kullanma. Robot gibi ya da metin okur gibi olmasın, akıcı ve sıcak olsun. Bütün dosyalarda aynı ses ve aynı ton olsun.', '',
  'KURALLAR:',
  '- ÇOK ÖNEMLİ: Her metnin TAMAMINI baştan sona eksiksiz oku. Hiçbir cümleyi, kelimeyi ya da sayıyı atlama, kısaltma, kesme. Ses dosyası metnin son kelimesiyle bitmeli.',
  '- Normal konuşma hızında oku (hızlandırma yapma). Sayıları açıkça ve tane tane söyle.',
  '- Metinleri kelimesi kelimesine oku. Hiçbir şey ekleme, çıkarma ya da değiştirme.',
  '- Teslim etmeden önce her dosyayı dinleyip metnin tamamının okunduğunu kontrol et; eksikse yeniden kaydet.',
  '- Müzik veya ses efekti ekleme.',
  '- Her dosyanın başında ve sonunda en fazla yarım saniye sessizlik olsun.',
  '- Her metni ayrı bir MP3 dosyası olarak kaydet. Dosya adları tam olarak aşağıdaki gibi olsun.',
  '- Sadece bu MP3 dosyalarını teslim et, başka dosya üretme.', '',
  metinler
].join(NL);
return [{ json: { plan: p.plan, prompt, ilan_id: p.ilan_id, fotolar: p.fotolar, link: p.link, bilgi: p.bilgi, kullanim: p.kullanim } }];
