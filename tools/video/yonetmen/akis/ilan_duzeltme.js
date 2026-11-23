// İstekte ilan_duzelt gelirse (örn. marka sahibinin teyit ettiği yeni denize uzaklık) yalnız bu çalışmada uygulanır; veritabanı değişmez.
// 17 Kas 2026: istekte "ilan" (listings satırı + listing_parcels) gelirse veritabanı yerine o kullanılır (Supabase kapalıyken üretim durmasın).
// Mülk türü güvencesi: alt türü boş ama başlığı/özeti üzerinde ev olduğunu söyleyen ilan konut (müstakil ev) sayılır
// ("Arsa İçinde Tek Katlı Ev" bir evdir, arsa değil). "Ev yapılabilir / ev yapımına uygun" arsa sayılmaz.
// "Villa İmarlı ... Arsa" bir ARSADIR (villa imarı yapılaşma hakkıdır, üzerinde villa yok).
const g = $('Yönetmen İsteği').first().json.body || {};
const d = (g.ilan_duzelt && typeof g.ilan_duzelt === 'object') ? g.ilan_duzelt : {};
const IZINLI = ['sea_distance', 'price', 'area_m2', 'neighborhood', 'imar_status', 'building_permission', 'sea_view', 'summary', 'badges', 'alt_tur'];
const EV = /(arsa\s+i[çc]inde|bah[çc]eli|m[üu]stakil|tek\s+katl[ıi]|dubleks|tripleks|k[öo]y)\s+(\S+\s+){0,2}ev\b|\bevi?\s+(ve|ile)\s+(arsa|bah[çc]e)|\bvilla\b/i;
const EV_DEGIL = /ev\s+yap|ev\s+in[şs]a|evi?\s+yap[ıi]labilir|konut\s+imarl[ıi]|villa\s+imar|imarl[ıi]\s+(\S+\s+){0,3}arsa|\barsa\s*$/i;
const hazir = (g.ilan && typeof g.ilan === 'object' && g.ilan.id) ? [{ json: g.ilan }] : null;
const girdi = hazir || $input.all();
if (!hazir && (!girdi.length || !girdi[0].json || !girdi[0].json.id)) throw new Error('İlan bilgisi okunamadı (veritabanı yanıt vermedi). İstekte "ilan" alanı gönderin. Yanıt: ' + JSON.stringify(girdi[0] && girdi[0].json).slice(0, 200));
return girdi.map(it => {
  const r = Object.assign({}, it.json);
  IZINLI.forEach(k => { if (d[k] !== undefined && d[k] !== null && d[k] !== '') r[k] = d[k]; });
  if (!r.alt_tur) {
    const metin = String(r.title || '').trim();
    if (EV.test(metin) && !EV_DEGIL.test(metin)) r.alt_tur = /villa/i.test(metin) ? 'villa' : 'mustakil_ev';
  }
  return { json: r };
});
