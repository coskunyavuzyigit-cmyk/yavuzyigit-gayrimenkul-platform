// KURALLARI TOPLA: "yonetmen_kurallari" tablosundaki satırlardan geçerli kuralları çıkarır
// (aynı kural_no'nun en yeni tarihli satırı geçerli; aktif=false olan kapalı). İsteğin kendisi aynen geçer.
const ISTEK = 'Drone Yönetmen İsteği';
const satirlar = $input.all().map(i => i.json).filter(r => r && r.kural_no != null && r.kural);
const son = {};
satirlar.forEach(r => {
  const t = String(r.tarih || '') + '|' + String(r.createdAt || '') + '|' + String(r.id || 0).padStart(8, '0');
  if (!son[r.kural_no] || t >= son[r.kural_no]._t) son[r.kural_no] = Object.assign({}, r, { _t: t });
});
const kurallar = Object.values(son).filter(r => r.aktif !== false)
  .sort((a, b) => a.kural_no - b.kural_no)
  .map(r => ({ no: r.kural_no, konu: r.konu, kural: r.kural, kim: String(r.kimin_icin || 'hepsi'), oncelik: r.oncelik || 'normal' }));
return [{ json: Object.assign({}, $(ISTEK).first().json, { kurallar }) }];
