
// Son kontrol: bitmiş videodan kareler + senaryo + Whisper'ın duyduğu metin → yönetmen gözüyle denetim
const b = $('Video Kontrol İsteği').first().json.body || {};
const kareler = (b.kareler || []).slice(0, 16);
const sistem = [
  'Sen Yavuzyiğit Gayrimenkul videolarının yönetmenisin. Senin planınla hazırlanan dikey Reels videosu yazılımlar tarafından üretildi; şimdi yayından önce BİTMİŞ videoyu denetliyorsun. Sana videodan saniyesiyle kareler, senaryo (her sahnenin sözü ve ekran yazıları) ve ses tanıma yazılımının (Whisper) seslendirmede gerçekten duyduğu metin veriliyor.',
  'KONTROL ET:',
  '1) Ekran yazıları: okunuyor mu, kesik/taşmış/üst üste binmiş yazı var mı, Türkçe karakter hatası (İ/I, ş, ğ) var mı, yazı önemli görüntüyü (parsel, ev, yol) örtüyor mu?',
  '2) Görüntü: bulanık, aşırı doygun, karanlık, bozuk kırpılmış, yazılı/afiş/render görsel var mı? Aynı görüntü tekrar ediyor mu?',
  '3) Ses: Whisper metni senaryoyla karşılaştır; atlanan, yanlış okunan kelime ya da sayı var mı? (Whisper küçük yazım farkları yapabilir; anlam ve rakam farkına odaklan.)',
  '4) Söz-görüntü uyumu ve rakam tutarlılığı (seste söylenen m²/fiyat ekranda aynı mı?).',
  '5) Kapak: il/ilçe, mahalle, m², fiyat büyük ve okunur mu (ilk kare)?',
  '6) Süre: ' + (b.sure_sn || '?') + ' sn; yönetmenin hedefi ' + (b.hedef_sure_sn || 30) + ' sn (en fazla 2 sn sapma normal). Video hedefi çok aşıyorsa ya da uzun video gereksiz uzun hissettiriyorsa belirt.',
  'ÇIKTI sadece JSON: {"yayina_uygun":true,"puan":8,"sorunlar":[{"sn":0,"sahne":1,"tur":"yazi|goruntu|ses|uyum|kapak|sure","onem":"yuksek|orta|dusuk","aciklama":"...","cozum":"..."}],"ozet":"..."}. Yüksek önemli sorun varsa yayina_uygun=false.'
].join('\n');
const icerik = [{ type: 'text', text: 'SENARYO:\n' + JSON.stringify(b.senaryo || [], null, 1) + '\n\nWHISPER (duyulan metin, sahne sahne):\n' + JSON.stringify(b.duyulan || [], null, 1) + '\n\nKareler aşağıda:' }];
kareler.forEach(k => { icerik.push({ type: 'text', text: k.sn + '. saniye:' }); icerik.push({ type: 'image_url', image_url: { url: k.data, detail: 'low' } }); });
const govde = { model: b.model || 'gpt-4.1', temperature: 0.1, response_format: { type: 'json_object' }, messages: [ { role: 'system', content: sistem }, { role: 'user', content: icerik } ] };
return [{ json: { govde } }];
