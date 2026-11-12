// Planı Çöz V3: editörün planını okur, yazılım kurallarını uygular, kelime bütçesini ölçer
const NL = String.fromCharCode(10);
const h = $('Yönetmen İstemi').first().json;
const _buf = await this.helpers.getBinaryDataBuffer(0, 'data');
const cevap = JSON.parse(_buf.toString('utf8'));
let plan;
try { plan = JSON.parse(cevap.choices[0].message.content); } catch (e) { throw new Error('Yönetmen planı okunamadı: ' + JSON.stringify(cevap).slice(0, 400)); }
const b = h.bilgi || {};
const KAPANIS = b.alt_tur ? 'Detaylar için yoruma EV yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi.' : 'Detaylar için yoruma ARSA yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi.';
let sahneler = (plan.sahneler || []).filter(s => s && s.soz && s.tip !== 'kapanis');
if (!sahneler.length) throw new Error('Plan boş');
const notlar = [];
// 1) harita zorunlu (parsel çizimi varsa)
if (b.parsel_cizimi_var && !sahneler.some(s => s.tip === 'harita')) {
  const mah = String(b.mahalle || '').replace('Mahallesi', '').trim();
  sahneler.splice(1, 0, { tip: 'harita', foto_no: null, soz: 'Konumu ' + b.bolge + (mah ? ', ' + mah + ' Mahallesi' : '') + '; parsel sınırları haritada.', baslik: '', yer: b.bolge + (mah ? ' / ' + mah : ''), m2: '' });
  notlar.push('Harita sahnesi plandan düşmüştü; yazılım geri ekledi.');
}
// 1b) tek harita sahnesi: yönetmen iki harita koyduysa açılıştaki (kanca) harita fotoğrafa döner, diğerleri de
const haritalar = sahneler.filter(s => s.tip === 'harita');
if (haritalar.length > 1) {
  const kalan = (haritalar[0] === sahneler[0]) ? haritalar[1] : haritalar[0];
  haritalar.filter(s => s !== kalan).forEach(s => { s.tip = 'foto'; s.foto_no = null; s.ikinci_foto_no = null; });
  notlar.push('Fazla harita sahnesi fotoğrafa çevrildi (videoda tek harita).');
}
// 2) kapanış en sonda ve sabit metin
sahneler.push({ tip: 'kapanis', foto_no: null, soz: KAPANIS, gecis: 'yumusak' });
// 3) alan normalleştirme: hareket/geçiş değerleri, m² sadece rakam, aynı foto tekrar etmesin
const HAREKET = ['yaklas', 'uzaklas', 'saga_kay', 'sola_kay', 'yukari_kalk', 'asagi_in'], GECIS = ['kesme', 'yumusak', 'kaydirma'];
const kullanilan = new Set();
sahneler.forEach((s, i) => {
  s.no = i + 1;
  if (s.hareket && HAREKET.indexOf(s.hareket) < 0) delete s.hareket;
  if (!s.gecis || GECIS.indexOf(s.gecis) < 0) s.gecis = 'kesme';
  if (s.m2) s.m2 = String(s.m2).replace(/[^\d.,]/g, '').replace(/[.,]$/, '');
  if (s.tip === 'foto' || s.tip === 'bilgi') {
    if (s.ikinci_foto_no && (s.ikinci_foto_no === s.foto_no || kullanilan.has(s.ikinci_foto_no))) { s.ikinci_foto_no = null; }
    if (s.foto_no) kullanilan.add(s.foto_no);
    if (s.ikinci_foto_no) kullanilan.add(s.ikinci_foto_no);
  }
});
plan.sahneler = sahneler;
// 4) paylaşım yazısı: hashtag'ler ayrı alanda
const TR_ETIKET = [[/satilik/g, 'satılık'], [/ruhsatli/g, 'ruhsatlı'], [/imarli/g, 'imarlı'], [/denizeyakin/g, 'denizeyakın'], [/mustakil/g, 'müstakil'], [/yatirim/g, 'yatırım']];
plan.hashtagler = Array.from(new Set((plan.hashtagler || []).map(t => { let x = '#' + String(t).replace(/^#+/, '').replace(/\s+/g, '').toLocaleLowerCase('tr-TR'); TR_ETIKET.forEach(([a, b2]) => { x = x.replace(a, b2); }); return x; }).filter(t => t.length > 2))).slice(0, 10);
plan.aciklama = String(plan.aciklama || '').split(NL).filter(l => !/^\s*(#\S+\s*)+$/.test(l)).join(NL).trim();
// 4b) METREKARE GÜVENCESİ: hiçbir sözde metrekare geçmiyorsa yazılım ekler (konutta oda + brüt m², arsada arsa m²)
const yazi = n => { n = Math.round(Number(n) || 0); if (!n) return ''; const B = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'], O = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  const uc = x => { const y = Math.floor(x / 100), o = Math.floor((x % 100) / 10), b2 = x % 10; return [y ? (y > 1 ? B[y] + ' ' : '') + 'yüz' : '', O[o], B[b2]].filter(Boolean).join(' '); };
  const bin = Math.floor(n / 1000), kal = n % 1000; return [bin ? (bin > 1 ? uc(bin) + ' ' : '') + 'bin' : '', uc(kal)].filter(Boolean).join(' '); };
const m2Var = sahneler.some(s => s.tip !== 'kapanis' && /metrekare|m²|m2\b/i.test(String(s.soz || '')));
if (!m2Var) {
  const kn = b.konut || {}; const konutMu = !!b.alt_tur || b.kategori === 'ev';
  const m = konutMu ? (kn.brut_m2 || kn.net_m2 || b.ilan_m2) : b.ilan_m2;
  if (m) {
    const oda = konutMu && (kn.oda || b.oda_sayisi) ? String(kn.oda || b.oda_sayisi).split('+').map(x => yazi(x)).join(' artı ') + ', ' : '';
    const ek = oda + yazi(m) + ' metrekare' + (konutMu ? ' brüt' : '');
    const hedef = (konutMu ? sahneler.find(s => s.tip === 'bilgi') || sahneler.find((s, i) => i > 0 && s.tip === 'foto') : sahneler.find(s => s.tip === 'harita')) || sahneler.find((s, i) => i > 0 && s.tip !== 'fiyat' && s.tip !== 'kapanis');
    if (hedef) { const eski = String(hedef.soz || '').trim(); hedef.soz = ek.charAt(0).toLocaleUpperCase('tr-TR') + ek.slice(1) + (eski ? '; ' + eski.charAt(0).toLocaleLowerCase('tr-TR') + eski.slice(1) : '.'); if (!hedef.m2) hedef.m2 = String(m); notlar.push('Sözde metrekare yoktu; yazılım ekledi: ' + ek); }
  }
}
// 4c) ODA SAYISI GÜVENCESİ (konut): seste "beş artı bir" gibi oda sayısı yoksa yazılım ekler
{
  const kn = b.konut || {}; const oda = String(kn.oda || b.oda_sayisi || '');
  if ((!!b.alt_tur || b.kategori === 'ev') && /^\d+\s*\+\s*\d+$/.test(oda) && !sahneler.some(s => s.tip !== 'kapanis' && /art[ıi]/i.test(String(s.soz || '')))) {
    const odaYazi = oda.split('+').map(x => yazi(x.trim())).join(' artı ');
    const hedef = sahneler.find(s => /metrekare/i.test(String(s.soz || ''))) || sahneler.find(s => s.tip === 'bilgi') || sahneler.find((s, i) => i > 0 && s.tip === 'foto');
    if (hedef) { const eski = String(hedef.soz || '').trim(); hedef.soz = odaYazi.charAt(0).toLocaleUpperCase('tr-TR') + odaYazi.slice(1) + ', ' + eski.charAt(0).toLocaleLowerCase('tr-TR') + eski.slice(1); notlar.push('Seste oda sayısı yoktu; yazılım ekledi: ' + odaYazi); }
  }
}
// 5) süre kararı ve kelime bütçesi: 30 sn → 42 kelime; yönetmen gerekirse 40 sn'ye kadar uzatabilir (+~1,9 kelime/sn); bütçe+4 üstü kısaltmaya gider
plan.hedef_sure_sn = Math.max(30, Math.min(40, Math.round(Number(plan.hedef_sure_sn) || 30)));
plan.kelime_butcesi = Math.round(42 + (plan.hedef_sure_sn - 30) * 1.9);
const say = s => String(s.soz).split(/\s+/).filter(Boolean).length;
plan.kelime_sayisi = sahneler.filter(s => s.tip !== 'kapanis').reduce((t, s) => t + say(s), 0);
plan.yazilim_notlari = notlar;
return [{ json: { plan, uzun: plan.kelime_sayisi > plan.kelime_butcesi + 4, ilan_id: h.ilan_id, fotolar: h.fotolar, link: h.link, bilgi: h.bilgi, kullanim: cevap.usage || null } }];