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
plan.yazilim_notlari = (plan.yazilim_notlari || []).concat(['Süre denetimi: ' + once + ' → ' + plan.kelime_sayisi + ' kelime.' + (cikan.length ? ' Çıkarılan sahne: ' + cikan.map(s => s.soz).join(' / ') : '') + (plan.kelime_sayisi > 46 ? ' Hâlâ uzun.' : '')]);
const g = Object.assign({}, p); delete g.govde;
// en fazla 2 tur kısaltma; hâlâ uzunsa bırak (süre biraz uzar ama içerik bozulmaz)
return [{ json: Object.assign(g, { plan, uzun: plan.kelime_sayisi > 46 && (p.tur || 1) < 2, tur: p.tur || 1 }) }];
