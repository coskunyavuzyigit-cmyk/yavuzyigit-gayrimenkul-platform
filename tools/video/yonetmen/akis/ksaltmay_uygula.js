const p = $('Kısaltma İstemi').first().json;
const _buf = await this.helpers.getBinaryDataBuffer(0, 'data');
const cevap = JSON.parse(_buf.toString('utf8'));
let k = {};
try { k = JSON.parse(cevap.choices[0].message.content); } catch (e) { k = {}; }
const yeni = {}, cikar = new Set();
(k.sahneler || []).forEach(s => { if (!s || !s.no) return; const t = String(s.soz || '').trim(); if (t) yeni[s.no] = t; else cikar.add(s.no); });
const plan = JSON.parse(JSON.stringify(p.plan));
plan.sahneler.forEach(s => { if (s.tip !== 'kapanis' && yeni[s.no]) s.soz = yeni[s.no]; });
// yönetmen en zayıf sahneyi çıkarabilir (harita, fiyat, ilk sahne ve kapanış korunur)
const cikan = plan.sahneler.filter((s, i) => cikar.has(s.no) && i > 0 && ['harita', 'fiyat', 'kapanis'].indexOf(s.tip) < 0);
if (cikan.length) { plan.sahneler = plan.sahneler.filter(s => cikan.indexOf(s) < 0); plan.sahneler.forEach((s, i) => { s.no = i + 1; }); }
const say = s => String(s.soz).split(/\s+/).filter(Boolean).length;
const once = plan.kelime_sayisi;
plan.kelime_sayisi = plan.sahneler.filter(s => s.tip !== 'kapanis').reduce((t, s) => t + say(s), 0);
const tur = p.tur || 1;
const hala = plan.kelime_sayisi > plan.kelime_butcesi + 4;
let not = 'Süre denetimi: ' + once + ' → ' + plan.kelime_sayisi + ' kelime.' + (cikan.length ? ' Çıkarılan sahne: ' + cikan.map(s => s.soz).join(' / ') : '');
// son turdan sonra hâlâ uzunsa: korunması gereken bilgiler sığmıyor demektir → süre en fazla 40 sn'ye uzatılır
if (hala && tur >= 2) {
  const eski = plan.hedef_sure_sn;
  plan.hedef_sure_sn = Math.min(40, Math.max(eski, Math.ceil(30 + (plan.kelime_sayisi - 42) / 1.9)));
  plan.kelime_butcesi = Math.round(42 + (plan.hedef_sure_sn - 30) * 1.9);
  if (plan.hedef_sure_sn !== eski) { not += ' Bilgiler sığmadığı için süre ' + eski + ' → ' + plan.hedef_sure_sn + ' sn uzatıldı.'; plan.sure_gerekce = (plan.sure_gerekce ? plan.sure_gerekce + ' ' : '') + '(Yazılım: korunması gereken bilgiler ' + eski + ' sn\'ye sığmadı.)'; }
  if (plan.kelime_sayisi > plan.kelime_butcesi + 4) not += ' Hâlâ uzun; şablon sesi en fazla %10 hızlandıracak.';
} else if (hala) { not += ' Hâlâ uzun.'; }
plan.yazilim_notlari = (plan.yazilim_notlari || []).concat([not]);
const g = Object.assign({}, p); delete g.govde;
return [{ json: Object.assign(g, { plan, uzun: hala && tur < 2, tur }) }];
