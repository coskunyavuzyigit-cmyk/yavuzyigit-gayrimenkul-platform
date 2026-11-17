// KURAL BEKÇİSİ (kurallar tablosu, 17 Kasım 2026): kelime bütçesi 60, sahne başına en çok 12 kelime,
// tahmini süre en çok 40 sn; ekranı anlatan söz, "Dikkat" açılışı ve ilk sahnede fiyat yasak.
// Aşılırsa plan Kısaltma'ya gider (en çok 2 tur). Bulduğu sorunları plan.kural_uyarilari'na yazar.
const g = $input.first().json;
const plan = JSON.parse(JSON.stringify(g.plan || {}));
const BUTCE = 60, SAHNE_MAKS = 12, MAKS_SN = 40, HIZ = 1.9, KAPAK_SN = 0.8, KAPANIS_SN = 8, HARITA_MIN = 6;
const say = s => String((s && s.soz) || '').split(/\s+/).filter(Boolean).length;
const konusan = (plan.sahneler || []).filter(s => s.tip !== 'kapanis' && String(s.soz || '').trim());
const kelime = konusan.reduce((t, s) => t + say(s), 0);
let sure = KAPAK_SN + KAPANIS_SN;
konusan.forEach(s => { const d = say(s) / HIZ; sure += s.tip === 'harita' ? Math.max(HARITA_MIN, d) : d; });
const uyari = [];
const YASAK = /(önünüzde|önünde gördüğünüz|arkada|ekranda|haritada gördüğünüz|haritada görüldüğü|farklı açıdan|gerçek görüntüsüyle|görüntüde gördüğünüz)/i;
konusan.forEach(s => {
  if (say(s) > SAHNE_MAKS) uyari.push('Sahne ' + s.no + ': ' + say(s) + ' kelime (en çok ' + SAHNE_MAKS + ').');
  const m = String(s.soz || '').match(YASAK); if (m) uyari.push('Sahne ' + s.no + ': ekranı anlatan söz "' + m[1] + '".');
});
const ilk = konusan[0];
if (ilk && /^\s*dikkat\b/i.test(String(ilk.soz || ''))) uyari.push('İlk kelime "Dikkat" olamaz.');
if (ilk && (ilk.tip === 'fiyat' || /\blira\b|\bTL\b/i.test(String(ilk.soz || '')))) uyari.push('Fiyat ilk sahnede seste söylenmemeli (sona saklanır).');
if (kelime > BUTCE) uyari.push('Toplam ' + kelime + ' kelime (en çok ' + BUTCE + ').');
if (sure > MAKS_SN) uyari.push('Tahmini süre ' + sure.toFixed(1) + ' sn (en çok ' + MAKS_SN + ').');
plan.kelime_butcesi = BUTCE;
plan.kelime_sayisi = kelime;
plan.tahmini_sure_sn = Math.round(sure * 10) / 10;
plan.hedef_sure_sn = Math.min(MAKS_SN, Math.max(Number(plan.hedef_sure_sn) || 30, Math.ceil(sure)));
plan.kural_uyarilari = uyari;
const tur = g.tur || 0;
return [{ json: Object.assign({}, g, { plan, uzun: tur < 2 && uyari.length > 0 }) }];
