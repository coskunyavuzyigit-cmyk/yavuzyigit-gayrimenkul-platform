// Drone Planı Çöz: editör planını okur, yazılım kurallarını uygular, kapanışı ekler, Manus seslendirme talimatını hazırlar
const NL = String.fromCharCode(10);
const h = $('Drone Yönetmen İstemi').first().json;
const _buf = await this.helpers.getBinaryDataBuffer(0, 'data');
const cevap = JSON.parse(_buf.toString('utf8'));
let plan;
try { plan = JSON.parse(cevap.choices[0].message.content); } catch (e) { plan = $('Drone Editör İstemi').first().json.taslak; }
const b = h.bilgi || {};
const sure = Number((h.video || {}).sure) || 0;
const KAPANIS = b.alt_tur ? 'Detaylar için yoruma EV yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi.' : 'Detaylar için yoruma ARSA yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi.';
const TIP = ['kanca', 'harita', 'foto', 'bilgi', 'fiyat'], KADRAJ = ['acilim', 'kirp', 'tam'], GECIS = ['kesme', 'yumusak', 'kaydirma'];
let sahneler = (plan.sahneler || []).filter(s => s && s.soz && s.tip !== 'kapanis');
if (!h.parsel_var) sahneler = sahneler.filter(s => s.tip !== 'harita');
let haritaVar = false;
sahneler = sahneler.filter(s => { if (s.tip !== 'harita') return true; if (haritaVar) return false; haritaVar = true; return true; });
const kullanilan = [];
sahneler.forEach(s => {
  if (TIP.indexOf(s.tip) < 0) s.tip = 'foto';
  if (s.tip === 'kanca') s.tip = 'foto';
  if (KADRAJ.indexOf(s.kadraj) < 0) s.kadraj = '';
  if (GECIS.indexOf(s.gecis) < 0) s.gecis = 'kesme';
  s.hiz = Math.max(0.6, Math.min(1, Number(s.hiz) || 0.85));
  const o = Number(s.odak_x); s.odak_x = (o >= 0 && o <= 1) ? o : 0.5;
  if (s.tip === 'harita') { s.video_bolum = null; return; }
  let vb = Array.isArray(s.video_bolum) ? s.video_bolum.map(Number) : null;
  if (!vb || !(vb[1] > vb[0])) vb = null;
  if (vb && sure) { vb[0] = Math.max(0, Math.min(vb[0], sure - 1.5)); vb[1] = Math.max(vb[0] + 1.5, Math.min(vb[1], sure)); }
  // çakışma: aynı aralığı iki sahne kullanmasın — çakışan bölüm ilk boş aday bölüme kaydırılır
  const cakisir = r => kullanilan.some(u => r[0] < u[1] - 0.5 && r[1] > u[0] + 0.5);
  if (!vb || cakisir(vb)) {
    const ad = ((h.video || {}).bolumler || []).map(x => [Number(x.bas), Number(x.bit)]).find(r => !cakisir(r));
    if (ad) vb = ad;
  }
  s.video_bolum = vb; if (vb) kullanilan.push(vb);
});
sahneler = sahneler.filter(s => s.tip === 'harita' || s.video_bolum);
if (!sahneler.length) throw new Error('Drone planı boş');
// m² güvencesi
const yazi = n => { n = Math.round(Number(n) || 0); if (!n) return ''; const B = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'], O = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  const uc = x => { const y = Math.floor(x / 100), o = Math.floor((x % 100) / 10), b2 = x % 10; return [y ? (y > 1 ? B[y] + ' ' : '') + 'yüz' : '', O[o], B[b2]].filter(Boolean).join(' '); };
  const bin = Math.floor(n / 1000), kal = n % 1000; return [bin ? (bin > 1 ? uc(bin) + ' ' : '') + 'bin' : '', uc(kal)].filter(Boolean).join(' '); };
if (b.m2 && !sahneler.some(s => /metrekare/i.test(String(s.soz || '')))) {
  const hedef = sahneler.find((s, i) => i > 0 && s.tip !== 'fiyat') || sahneler[0];
  const eski = String(hedef.soz || '').trim();
  hedef.soz = (yazi(b.m2) + ' metrekare').replace(/^./, c2 => c2.toLocaleUpperCase('tr-TR')) + '; ' + eski.charAt(0).toLocaleLowerCase('tr-TR') + eski.slice(1);
  if (!hedef.m2) hedef.m2 = String(b.m2);
}
sahneler.push({ tip: 'kapanis', soz: KAPANIS, gecis: 'yumusak', video_bolum: null });
sahneler.forEach((s, i) => { s.no = i + 1; if (s.m2) s.m2 = String(s.m2).replace(/[^\d.,]/g, '').replace(/[.,]$/, ''); });
plan.sahneler = sahneler;
plan.hedef_sure_sn = Math.max(30, Math.min(40, Math.round(Number(plan.hedef_sure_sn) || 30)));
const TR_ETIKET = [[/satilik/g, 'satılık'], [/ruhsatli/g, 'ruhsatlı'], [/imarli/g, 'imarlı'], [/denizeyakin/g, 'denizeyakın'], [/mustakil/g, 'müstakil']];
plan.hashtagler = Array.from(new Set((plan.hashtagler || []).map(t => { let x = '#' + String(t).replace(/^#+/, '').replace(/\s+/g, '').toLocaleLowerCase('tr-TR'); TR_ETIKET.forEach(([a, b2]) => { x = x.replace(a, b2); }); return x; }).filter(t => t.length > 2))).slice(0, 10);
plan.aciklama = String(plan.aciklama || '').split(NL).filter(l => !/^\s*(#\S+\s*)+$/.test(l)).join(NL).trim();
// Manus seslendirme talimatı (ana Yönetmen ile aynı ses ve ton)
const metinler = sahneler.map(s => 'sahne-' + s.no + '.mp3:' + NL + '"' + s.soz + '"').join(NL + NL);
const prompt = [
  'Sadece seslendirme hazırla. Video YAPMA, görsel üretme.', '',
  'Aşağıdaki ' + sahneler.length + ' metni Türkçe, doğal bir kadın sesiyle ayrı ayrı seslendir. Profesyonel bir gayrimenkul tanıtım sunucusu gibi bilgilendirici, sakin, net ve güven veren bir tonla konuş; acele etme, bağırma, abartılı satış dili kullanma. Robot gibi ya da metin okur gibi olmasın, akıcı ve sıcak olsun. Bütün dosyalarda aynı ses ve aynı ton olsun.', '',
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
return [{ json: { plan, prompt, ilan_id: h.is_id, is_id: h.is_id, bilgi: b, kullanim: cevap.usage || null } }];
