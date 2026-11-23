// KURAL KATMANI (17 Kasım 2026, Coşkun Bey onayı): yapay zekâya gitmeden hemen önce çalışır.
// 1) Eski istemlerde kalan ve kurallar tablosuyla çelişen satırları ayıklar / düzeltir.
// 2) n8n "yonetmen_kurallari" tablosundaki güncel kuralları (bu role ait olanlar) istemin sonuna ekler.
// Kural değiştirmek için koda değil tabloya satır eklenir (aynı kural_no'nun en yeni tarihlisi geçerli).
const ROL = 'kisaltma';
const j = $input.first().json;
const govde = JSON.parse(JSON.stringify(j.govde));
let s = String(govde.messages[0].content);
const satirSil = [
  /SÖZ = GÖRÜNTÜ/, /Söz o anda ekranda görüneni anlatır/, /KELİME BÜTÇESİ \(kapanış hariç\): 30 sn için 36-42/
];
s = s.split('\n').filter(l => !satirSil.some(r => r.test(l))).join('\n');
const degistir = [
  [/30 sn için kapanış hariç 36–42 kelime; sahne başına 5–9 kelime, TEK cümle; harita sözü 8–11 kelime\./g, 'Kapanış hariç toplam 55–60 kelime; her sahne TEK cümle, en çok 12 kelime.'],
  [/55–70 kelime/g, '55–60 kelime'],
  [/bütçe en fazla \d+ kelime/g, 'bütçe en fazla 60 kelime'],
  [/Harita sözü 8-11, diğerleri 5-9 kelime, tek cümle mi\?/g, 'Her sahne tek cümle ve en çok 12 kelime mi?'],
  [/Her sahne tek cümle, 5–9 kelime\./g, 'Her sahne tek cümle, en çok 12 kelime.'],
  [/"Önünüzde…" kalıbını yalnız ekranda açıkça görünen somut bir şey için kullan \(deniz, yol, ev, bahçe, havuz\)\./g, 'Ekranı anlatan söz ("önünüzde", "arkada", "ekranda", "haritada gördüğünüz", "farklı açıdan") KULLANILMAZ.'],
  [/"Önünüzde" yalnız ekranda açıkça görünen somut şey için\./g, 'Ekranı anlatan söz ("önünüzde", "arkada", "ekranda", "haritada gördüğünüz", "farklı açıdan") varsa ÇIKAR.'],
  [/; ama "önünüzde" yalnız ekranda görünen şey için\./g, '; "önünüzde" gibi ekranı anlatan söz kullanma.'],
  [/her sahnenin sözü o sahnede ekranda görünen şeyi anlatır/g, 'her sahnenin sözü o sahnede görünen konunun BİLGİSİNİ verir, ekranı tarif etmez'],
  [/\(i\) Her sahnenin sözü o sahnenin görüntüsünü mü anlatıyor\? Uymuyorsa sözü görüntüye uydur\./g, '(i) Söz ile görüntü aynı konuda mı ve ekranı tarif eden ifade yok mu? Yoksa düzelt.'],
  [/en çarpıcı somut bilgiyle mi başlıyor \(fiyat, m², mesafe, ruhsat\)\?/g, 'en çarpıcı somut bilgiyle mi başlıyor (m², mesafe, ruhsat, tapu — fiyat değil; fiyat sona saklanır)?'],
  [/EN ÇARPICI SOMUT bilgisiyle başlar \(fiyat, m², denize mesafe, ruhsat, imar\)/g, 'EN ÇARPICI SOMUT bilgisiyle başlar (m², denize mesafe, ruhsat, imar, tapu — fiyat değil; fiyat sona saklanır)']
];
degistir.forEach(([r, y]) => { s = s.replace(r, y); });
// tablo kuralları
let kurallar = [];
for (const ad of ['Kuralları Topla (Yönetmen)', 'Kuralları Topla (Drone)', 'Kuralları Topla (Kontrol)']) {
  try { const k = $(ad).first().json.kurallar; if (Array.isArray(k) && k.length) { kurallar = k; break; } } catch (e) {}
}
const ROLLER = { yonetmen: ['yonetmen'], editor: ['editor'], kisaltma: ['kisaltma', 'editor'], kontrol: ['kontrol', 'editor'] }[ROL] || [ROL];
const benim = kurallar.filter(r => { const kim = String(r.kim || 'hepsi').split(',').map(x => x.trim()); return kim.includes('hepsi') || ROLLER.some(x => kim.includes(x)); });
if (benim.length) {
  const metin = 'MARKA SAHİBİNİN GÜNCEL KURALLARI (kurallar tablosu — yukarıdaki her kuralın ÖNÜNE GEÇER; çelişki varsa bunlar geçerlidir):\n' +
    benim.map(r => '- [' + r.no + (r.oncelik === 'zorunlu' ? ', ZORUNLU' : '') + '] ' + r.kural).join('\n');
  const i = s.lastIndexOf('ÇIKTI');
  s = i > s.length * 0.6 ? s.slice(0, i) + metin + '\n\n' + s.slice(i) : s + '\n\n' + metin;
}
const uy = (j.plan && j.plan.kural_uyarilari) || [];
if (ROL === 'kisaltma' && uy.length) s += '\n\nKURAL BEKÇİSİNİN BULDUĞU SORUNLAR (bu turda MUTLAKA düzelt; ekranı anlatan sözü bilgi cümlesine çevir, fiyatı ilk sahneden çıkar):\n- ' + uy.join('\n- ');
govde.messages[0].content = s;
// kısaltmada sahne başına kelime sınırı tabloya uyar (en çok 12)
if (ROL === 'kisaltma' && govde.messages[1]) {
  try {
    const liste = JSON.parse(govde.messages[1].content);
    liste.forEach(x => { x.en_fazla_kelime = x.tip === 'fiyat' ? 10 : 12; });
    govde.messages[1].content = JSON.stringify(liste, null, 1);
  } catch (e) {}
}
return [{ json: Object.assign({}, j, { govde, kural_sayisi: benim.length }) }];
