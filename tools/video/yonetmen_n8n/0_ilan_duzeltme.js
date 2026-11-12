// İstekte ilan_duzelt gelirse (örn. marka sahibinin teyit ettiği yeni denize uzaklık) yalnız bu çalışmada uygulanır; veritabanı değişmez.
// Mülk türü güvencesi: alt türü boş ama başlığı/özeti üzerinde ev olduğunu söyleyen ilan konut (müstakil ev) sayılır
// ("Arsa İçinde Tek Katlı Ev" bir evdir, arsa değil). "Ev yapılabilir / ev yapımına uygun" arsa sayılmaz.
const g = $('Yönetmen İsteği').first().json.body || {};
const d = (g.ilan_duzelt && typeof g.ilan_duzelt === 'object') ? g.ilan_duzelt : {};
const IZINLI = ['sea_distance', 'price', 'area_m2', 'neighborhood', 'imar_status', 'building_permission', 'sea_view', 'summary', 'badges', 'alt_tur'];
const EV = /(arsa\s+i[çc]inde|bah[çc]eli|m[üu]stakil|tek\s+katl[ıi]|dubleks|tripleks|k[öo]y)\s+(\S+\s+){0,2}ev\b|\bevi?\s+(ve|ile)\s+(arsa|bah[çc]e)|\bvilla\b/i;
const EV_DEGIL = /ev\s+yap|ev\s+in[şs]a|evi?\s+yap[ıi]labilir|konut\s+imarl[ıi]/i;
return $input.all().map(it => {
  const r = Object.assign({}, it.json);
  IZINLI.forEach(k => { if (d[k] !== undefined && d[k] !== null && d[k] !== '') r[k] = d[k]; });
  if (!r.alt_tur) {
    const metin = String(r.title || '');
    if (EV.test(metin) && !EV_DEGIL.test(metin)) r.alt_tur = /villa/i.test(metin) ? 'villa' : 'mustakil_ev';
  }
  return { json: r };
});
