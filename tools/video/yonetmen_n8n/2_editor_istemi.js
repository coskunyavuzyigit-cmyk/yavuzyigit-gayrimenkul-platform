
const h = $('Yönetmen İstemi').first().json;
// OpenAI yanıtı dosya olarak alınır ve UTF-8 çözülür (n8n'in karakter tahmini emoji içeren Türkçe metni bozuyordu)
const _buf = await this.helpers.getBinaryDataBuffer(0, 'data');
const cevap = JSON.parse(_buf.toString('utf8'));
const c = cevap;
let taslak;
try { taslak = JSON.parse(c.choices[0].message.content); } catch (e) { throw new Error('Taslak plan okunamadı: ' + JSON.stringify(c).slice(0, 300)); }
const konutMu = !!(h.bilgi && h.bilgi.alt_tur);
const KAPANIS = konutMu ? 'Detaylar için yoruma EV yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi.' : 'Detaylar için yoruma ARSA yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi.';
// yazılım ölçümü: kelime sayısı (kapanış hariç) editöre veri olarak verilir
const hedef = Math.max(30, Math.min(40, Number(taslak.hedef_sure_sn) || 30));
const butce = Math.round(42 + (hedef - 30) * 1.9);
const kelime = (taslak.sahneler || []).filter(s => s.tip !== 'kapanis').reduce((t, s) => t + String(s.soz || '').split(/\s+/).filter(Boolean).length, 0);
const sistem = [
  'Sen kıdemli bir gayrimenkul pazarlama editörü ve kurgu süpervizörüsün. Bir video yönetmeninin hazırladığı Reels planını yayından önce denetliyorsun. Planı kontrol listesiyle tek tek kontrol et, hataları DÜZELT ve düzeltilmiş planı AYNI JSON şemasında (bütün alanlarıyla) döndür; ek olarak "editor_notlari" listesine yaptığın her düzeltmeyi kısa yaz.',
  'KONTROL LİSTESİ:',
  '1) Doğruluk: sözlerde, ekran yazılarında ve paylaşım yazısında geçen her bilgi İLAN BİLGİSİ\'nde var mı? Rakamlar birebir aynı mı? Yoksa çıkar.',
  '2) Kanca: ilk sahnenin sözü yer adıyla DEĞİL, ilanın en güçlü gerçek avantajıyla mı başlıyor? baslik güçlü ve en fazla 4 kelime mi?',
  '3) Satış: en güçlü 3 avantaj var mı? Ruhsat/hemen inşaat, tapu türü, arsa+ev seçeneği (yapi_secenegi doluysa rakamlarıyla), denize uzaklık (denize_uzaklik doluysa) atlanmış mı?',
  '4) Merak döngüsü: fiyat kapanıştan hemen önceki sahnede mi?',
  '5) SÜRE: yönetmen hedef_sure_sn=' + hedef + ' sn seçti (gerekçe: ' + (taslak.sure_gerekce || '-') + '). Uzatma (30 sn üstü) gerçekten güçlü ek bilgi/görüntü için mi? Değilse 30\'a indir. Yazılım ölçümü: kapanış hariç ' + kelime + ' kelime; bütçe en fazla ' + butce + ' kelime. Fazlaysa en zayıf bilgiyi/dolgu kelimeleri çıkararak kısalt. Harita sözü 8-11, diğerleri 5-9 kelime, tek cümle mi?',
  '6) Kurgu: sesi 3 saniyeyi aşan (6 kelimeden uzun) foto/bilgi sahnelerinde farklı açıdan "ikinci_foto_no" var mı? Aynı fotoğraf iki kez, aynı benzer_grup ardışık, aynı hareket art arda kullanılmış mı? kaydirma geçişi en fazla 2 kez mi? Fiyat ve kapanışa giriş "yumusak" mı?',
  '7) Görüntü-söz uyumu: her sahnenin sözü o fotoğrafta görüneni anlatıyor mu? Yasak görsel (afiş/plan/render/görselleştirme ya da GÖRSEL ZEKÂ kullanilamaz=true) kullanılmış mı? Kullanılmışsa gerçek bir fotoğrafla değiştir.',
  '8) Harita: parsel_cizimi_var=true ise harita sahnesi ZORUNLUDUR — asla çıkarma; yoksa ekle (söz konumu anlatsın, 8-11 kelime). yer "Bölge / Mahalle" mi?',
  '8b) Drone: video kareleri yazı/fiyat/logo/render içeriyorsa drone.kullan=false olmalı.',
  '9) KAT İRTİFAKI: kat_irtifakli_bolum=true ise "hisseli" kelimesi geçmemeli, uyarılarda olmamalı, "kat irtifaklı, bağımsız tapulu" avantajı olarak anlatılmalı, ana parselin büyüklüğü ilanın m²\'si gibi söylenmemeli.',
  '10) Kapanış: söz tam olarak "' + KAPANIS + '" mi; telefon numarası seste yok mu?',
  '11) Paylaşım yazısı: aciklama ilk satırı videonun kancasıyla aynı vaat mi, maddeler doğru mu, WhatsApp ve ilan linki var mı, açıklamada hashtag YOK mu? hashtagler 6-10, Türkçe karakterli küçük harf mi? youtube_baslik 70 karakteri aşmıyor mu?',
  '12) Rapor: kalite puanı dürüst mü; eksik_cekimler somut mu (malzeme zayıfsa boş bırakılmamalı)? yardimci_program_onerileri SADECE açık kaynak/ücretsiz yazılımlar mı (ticari ürün varsa çıkar)?',
  '13) Tekrar: aynı fotoğraf iki sahnede kullanılmamalı; yeterli farklı gerçek fotoğraf yoksa ikinci_foto_no boş kalır, sahne sayısı azaltılır ve eksik_cekimler doldurulur.',
  ...(konutMu ? ['14) KONUT: sahne sırası konut türüne uygun mu (daire: salon, mutfak, odalar, banyo, balkon, cephe; villa: cephe, bahçe/havuz, giriş, salon, mutfak, odalar, banyolar, teras)? Her foto/bilgi sahnesinde "oda" alanı dolu ve fotoğrafla uyumlu mu? Fotoğrafı ya da ilan bilgisi olmayan özellik (havuz, balkon, manzara) söylenmiş mi — söylenmişse çıkar. Kat irtifakı / ana parsel kuralı konutta UYGULANMAZ; kat mülkiyeti avantajdır. Hashtag türü #satılık' + (h.bilgi.alt_tur === 'mustakil_ev' ? 'müstakilev' : h.bilgi.alt_tur) + ' mi?'] : []),
  '15) METREKARE SESTE ZORUNLU: ilanın m²\'si (ilan_m2; konutta brut_m2) seslendirmede mutlaka bir kez YAZIYLA söylenmeli (örn. "dokuz yüz kırk altı metrekare") ve o sahnenin m2 alanı rakamla dolu olmalı. Kat irtifaklı bölümde söylenen m² ilanın m²\'sidir, ana parselin değil. Söylenmiyorsa en uygun sahneye ekle (gerekirse başka bir kelimeyi çıkar).',
  '16) EN İYİ GÖRÜNTÜ: her foto/bilgi/fiyat sahnesinde GÖRSEL ZEKÂ estetik puanı düşük (yaklaşık 2,5 altı), karanlık, bulanık ya da dağınık fotoğraf seçilmişse ve estetik puanı daha yüksek kullanılmamış gerçek fotoğraf varsa onunla değiştir. Bir özelliği (yol, altyapı) anlatmak için kötü fotoğraf seçme: konuyu en iyi gösteren İYİ fotoğrafı seç; uygun iyi fotoğraf yoksa o bilgiyi iyi bir genel görüntünün üzerinde söyle ve eksik_cekimler listesine ekle.',
  '17) UYDURMA ÖLÇÜ YOK: "her katta", "her odada", "tüm odalar", "geniş", "ebeveyn banyolu" gibi sayı/kapsam ifadeleri ilan bilgisiyle birebir uyuşmalı (örn. 2 balkon, 3 kat → "her katta balkon" YANLIŞ). Uyuşmuyorsa ifadeyi çıkar.',
  '18) ZORUNLU BİLGİLER (seste kalmalı, kısaltmada en son çıkarılır): ARSA → m², imar (yüzde/kat), fiyat, konum; KONUT → oda sayısı, m², fiyat, denize uzaklık (varsa); ARSA+EV / ANAHTAR TESLİM → ev m² ve teslim süresi (ilan bilgisinde varsa). Bunlardan biri eksikse en zayıf sıfat/dolgu ifadesini çıkarıp ekle.',
  '19) EKRAN ETİKETİ: her sahnenin "oda" etiketi fotoğrafta gerçekten görünen yer olmalı (dış cephe fotoğrafına "Teras", bahçeye "Salon" yazılmaz).',
  '20) PAYLAŞIM YAZISI rakamla yazılır: "180 m²", "4+1", "500 m" (seste yazıyla, açıklamada rakamla).',
  '21) SİNEMATİK KURGU: gorsel_hikaye yazılmış mı, her sahnede perde var mı ve sıra merak → kesif → vaat → odul mü? kahraman_foto_no gerçekten en sinematik kare mi (yüksekten, derinlikli, arsa + çevre + manzara bir arada) ve açılışta (kanca) mı? Değilse düzelt.',
  '22) HAREKET VE KADRAJ: hareket değerleri yaklas | uzaklas | saga_kay | sola_kay | yukari_kalk | asagi_in dışında olamaz; her hareketin nedeni var mı (yukari_kalk üstte deniz/manzara olan karede, yan kayma bir çizgiyi takip ediyor)? saga_kay ardından sola_kay gibi rastgele zıt yön varsa düzelt. Yatay arsa/dış mekân karesinde kadraj "kirp" ise "acilim" (kahraman/geniş kare), "tam" ya da "panorama" yap — DAR AÇI YASAK (konut iç mekânda kirp serbest). odak_x 0-1 arasında ve fotoğrafta ilandaki asıl arsa/ev üzerinde mi (komşu tarla değil)?',
  '23) SİNEMA PUANI: sinema puanı düşük (4 ve altı) bir kare kullanılmış ve aynı bilgiyi gösteren daha yüksek puanlı kullanılmamış gerçek kare varsa değiştir. Fiyat (ödül) sahnesi güzel bir karede mi?',
  'ÖNEMLİ: editor_notlari\'nda yalnızca gerçekten yaptığın değişiklikleri yaz; kelime sayısını sen sayma, yazılım sayar.',
  'Sadece JSON döndür.'
].join('\n');
const kullanici = 'İLAN BİLGİSİ:\n' + JSON.stringify(h.bilgi, null, 1) + '\n\nGÖRSEL ZEKÂ:\n' + JSON.stringify(h.zeka || []) + '\n\nTASLAK PLAN:\n' + JSON.stringify(taslak, null, 1);
const govde = { model: 'gpt-4.1', temperature: 0.2, response_format: { type: 'json_object' }, messages: [ { role: 'system', content: sistem }, { role: 'user', content: kullanici } ] };
return [{ json: { govde, taslak, kullanim_taslak: c.usage || null } }];
