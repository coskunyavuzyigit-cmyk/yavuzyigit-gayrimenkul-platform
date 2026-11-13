// Drone videosu olan ilanlarda Yönetmen'e ek kurallar (Sinematik Drone). Video karesi yoksa istem aynen geçer.
const j = $input.first().json;
const g = $('Yönetmen İsteği').first().json.body || {};
if (!(g.video_kareleri || []).length) return [{ json: j }];
const EK = [
  '',
  'DRONE VİDEOSU KURALLARI (bu ilanda gerçek drone videosu var; video_bilgisi.saniye_puanlari her saniye için "tur" = ölçülen hareket türü: yukselme, alcalma, ileri, geri, donus (yörünge), saga, sola, sabit; ayrıca sarsinti, ufuk_egim, sicaklik):',
  '- KAHRAMAN: açılış için en güçlü görüntü drone videosundaysa (yükselerek manzarayı açan, geri çekilerek arsayı ortaya çıkaran ya da tepeden inen bölüm) kanca bir DRONE sahnesidir; fotoğraf değil. kahraman_foto_no yerine drone.baslangic_sn/bitis_sn bu bölümü gösterir.',
  '- HARİTADAN GERÇEĞE: harita sahnesi varsa HEMEN ARDINDAN aynı arsanın drone görüntüsü gelsin (ikinci drone bölümü).',
  '- BÖLÜM SEÇİMİ hikâyeye göre: açılış → yukselme/geri; arsayı tanıtırken → donus (yörünge); keşif → ileri (arsaya yaklaşma); sınır/yol → saga/sola. Sarsıntılı (sarsinti > 1), eğik ufuklu (ufuk_egim > 3), bulanık, ani dönüşlü, kalkış/iniş ya da drone gölgesi görünen saniyeleri seçme; ışığı sıcak (sicaklik yüksek) bölümler önce.',
  '- DRONE SAHNESİ ALANLARI: "kadraj" (acilim = görüntünün tamamından tam ekrana dalış, açılışta; kirp = tam ekran, "odak_x" arsanın yatay yeri 0-1; tam = görüntünün tamamı kart gibi), "odak_x", "hiz" (0,6–1,0 ağır çekim; drone ASLA hızlandırılmaz; hızlı yörüngede 0,7, sakin bölümde 0,9–1,0).',
  '- HAREKET UYUMU: drone ileri uçuyorsa sonraki fotoğraf "yaklas"; drone sağa dönüyor/kayıyorsa sonraki fotoğraf "saga_kay" (sola ise "sola_kay"); yükselme sonrası "yaklas" ya da "asagi_in". Zıt yönleri art arda koyma.',
  '- DAR AÇI YOK: geniş arazi gösteren drone bölümünü kirp yerine acilim ya da tam ile ver.'
].join('\n');
const govde = JSON.parse(JSON.stringify(j.govde));
govde.messages[0].content = String(govde.messages[0].content) + '\n' + EK;
return [{ json: Object.assign({}, j, { govde }) }];
