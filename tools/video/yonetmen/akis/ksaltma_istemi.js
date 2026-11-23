// Süre denetimi: plan bütçeyi aştı → yönetmenden sadece sözleri kısaltması istenir
const p = $input.first().json;
const say = s => String(s.soz).split(/\s+/).filter(Boolean).length;
const liste = p.plan.sahneler.filter(s => s.tip !== 'kapanis').map(s => ({ no: s.no, tip: s.tip, kelime: say(s), en_fazla_kelime: s.tip === 'harita' ? 10 : (s.tip === 'fiyat' ? 9 : 7), soz: s.soz }));
const tur = (p.tur || 0) + 1;
// ev seçeneği yalnız arsa ilanında ve yapi_secenegi gerçekten ev/teslim anlatıyorsa ("0.40" gibi emsal değerleri ev seçeneği değildir)
const ys = String((p.bilgi && p.bilgi.yapi_secenegi) || '');
const evVar = !(p.bilgi && p.bilgi.alt_tur) && /(ev|teslim|villa|m²|m2|metrekare)/i.test(ys);
const sistem = [
  'Sen bu videonun yönetmenisin. Seslendirme süresi bütçeyi aştı: kapanış hariç toplam ' + p.plan.kelime_sayisi + ' kelime, bütçe en fazla ' + p.plan.kelime_butcesi + ' kelime (senin seçtiğin süre: ' + p.plan.hedef_sure_sn + ' sn).',
  'Her sahnenin sözünü TEK cümleye indir ve o sahnenin en_fazla_kelime sınırını KESİNLİKLE aşma (kelimeleri tek tek say). Toplam en fazla ' + p.plan.kelime_butcesi + ' kelime olmalı. Tüm sahneleri sığdıramıyorsan EN ZAYIF bir sahneyi tamamen çıkar (o sahnenin soz alanını boş "" yaz); harita, fiyat ve kanca (ilk sahne) çıkarılamaz' + (evVar ? '; arsa+ev / anahtar teslim ev seçeneğini anlatan sahne de çıkarılamaz (kısalt ama ev m²\'si ve teslim süresi kalsın)' : '') + '. En güçlü satış bilgisini koru (metrekare, ruhsat, tapu türü, denize/merkeze uzaklık, fiyat); dolgu kelimeleri ve tekrarları at; aynı bilgiyi iki sahnede söyleme. Rakamları yazıyla yaz.',
  'YASAK: YENİ BİLGİ EKLEME. Yalnızca mevcut sözlerden kelime çıkar ya da kısalt; sözlerde olmayan hiçbir rakamı, özelliği, süreyi (örn. teslim süresi) ya da metrekareyi yazma; rakamları değiştirme. Metrekare geçen sahnede metrekareyi koru.',
  'KORUNACAKLAR: metrekare, oda sayısı, imar oranı, fiyat, denize uzaklık ve (varsa) ev m² / teslim süresi asla çıkarılmaz; önce sıfatları ve dolgu kelimelerini çıkar.',
  'ÇIKTI sadece JSON: {"sahneler":[{"no":1,"soz":"..."}]}'
].join('\n');
const govde = { model: 'gpt-4.1', temperature: 0.1, response_format: { type: 'json_object' }, messages: [ { role: 'system', content: sistem }, { role: 'user', content: JSON.stringify(liste, null, 1) } ] };
return [{ json: Object.assign({}, p, { govde, tur }) }];
