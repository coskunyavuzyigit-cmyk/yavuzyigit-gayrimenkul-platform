// Drone Editör — Drone Yönetmen planını denetler ve düzeltir (aynı şema)
const h = $('Drone Yönetmen İstemi').first().json;
const _buf = await this.helpers.getBinaryDataBuffer(0, 'data');
const c = JSON.parse(_buf.toString('utf8'));
let taslak;
try { taslak = JSON.parse(c.choices[0].message.content); } catch (e) { throw new Error('Drone taslak plan okunamadı: ' + JSON.stringify(c).slice(0, 300)); }
const hedef = Math.max(30, Math.min(40, Number(taslak.hedef_sure_sn) || 30));
const butce = Math.round(42 + (hedef - 30) * 1.9);
const kelime = (taslak.sahneler || []).reduce((t, s) => t + String(s.soz || '').split(/\s+/).filter(Boolean).length, 0);
const sistem = [
  'Sen kıdemli bir drone film editörüsün. Bir yönetmenin YALNIZ drone videosundan kurduğu Reels planını yayından önce denetliyorsun. Hataları DÜZELT, planı AYNI JSON şemasında döndür, "editor_notlari" listesine yaptığın her düzeltmeyi kısa yaz.',
  '1) Doğruluk: söz, ekran yazısı ve açıklamadaki her bilgi BİLGİ\'de var mı, rakamlar birebir mi? Yoksa çıkar.',
  '2) Açılış: ilk sahne bir reveal mi (yukselme / geri / tepeden), kadrajı acilim mi, sözü yer adıyla değil en güçlü avantajla mı başlıyor?',
  '3) Bölümler: her sahnede (harita hariç) video_bolum [bas, bit] var mı, 0 ile video.sure arasında mı, birbirinin üstüne binmiyor mu (en az 0,5 sn ayrık)? Sarsıntılı/bulanık/eğik (bolumler ölçümüne göre) bölüm seçilmişse daha iyi aday bölümle değiştir.',
  '4) Akış: ardışık sahnelerde zıt yön (saga→sola, ileri→geri) art arda var mı? Aynı hareket türü üç kez üst üste mi? Düzelt.',
  '5) Hız: hiz 0,6–1,0 arasında mı (asla > 1)? Hızlı bölümlerde ≤ 0,8 mi?',
  '6) Kadraj: acilim/kirp/tam dışında değer yok; aynı kadraj art arda üç kez yok; kirp sahnelerinde odak_x 0–1 arasında ve konunun üzerinde mi? Geniş arsayı gösteren sahne kirp ise tam ya da acilim yap.',
  '7) Harita: parsel_var=false ise harita sahnesini çıkar; true ise harita bir kez ve hemen ardından drone sahnesi gelsin.',
  '8) Süre: hedef ' + hedef + ' sn; yazılım ölçümü ' + kelime + ' kelime, bütçe en fazla ' + butce + '. Fazlaysa dolguyu çıkararak kısalt. Her sahne tek cümle, 5–9 kelime.',
  '9) Zorunlu: m² seste bir kez yazıyla; fiyat son sahnede (kapanıştan önce) ve fiyat alanında rakamla; konum bilgisi varsa tek bilgi sahnesinde deniz/merkez kartı.',
  '10) "hisseli" kelimesi yok; doğrulanamayan iddia yok; kapanış sahnesi YOK (yazılım ekler).',
  '11) Paylaşım: açıklamada hashtag yok, WhatsApp satırı var; hashtagler 6–10 küçük harf Türkçe; youtube_baslik ≤ 70 karakter.',
  'Sadece JSON döndür.'
].join('\n');
const kullanici = 'BİLGİ:\n' + JSON.stringify(h.bilgi, null, 1) + '\n\nparsel_var: ' + h.parsel_var + '\n\nVİDEO ÖLÇÜMÜ:\n' + JSON.stringify(h.video) + '\n\nTASLAK PLAN:\n' + JSON.stringify(taslak, null, 1);
const govde = { model: 'gpt-4.1', temperature: 0.2, response_format: { type: 'json_object' }, messages: [ { role: 'system', content: sistem }, { role: 'user', content: kullanici } ] };
return [{ json: { govde, taslak } }];
