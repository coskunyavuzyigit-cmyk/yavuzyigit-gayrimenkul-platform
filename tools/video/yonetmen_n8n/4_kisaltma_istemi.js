// Süre denetimi: plan bütçeyi aştı → yönetmenden sadece sözleri kısaltması istenir
const p = $input.first().json;
const say = s => String(s.soz).split(/\s+/).filter(Boolean).length;
const liste = p.plan.sahneler.filter(s => s.tip !== 'kapanis').map(s => ({ no: s.no, tip: s.tip, kelime: say(s), en_fazla_kelime: s.tip === 'harita' ? 10 : (s.tip === 'fiyat' ? 9 : 7), soz: s.soz }));
const tur = (p.tur || 0) + 1;
const sistem = [
  'Sen bu videonun yönetmenisin. Seslendirme süresi bütçeyi aştı: kapanış hariç toplam ' + p.plan.kelime_sayisi + ' kelime, hedef 36-42 (video yaklaşık 30 saniye olmalı).',
  'Her sahnenin sözünü TEK cümleye indir ve o sahnenin en_fazla_kelime sınırını KESİNLİKLE aşma (kelimeleri tek tek say). Toplam en fazla 40 kelime olmalı. Tüm sahneleri sığdıramıyorsan EN ZAYIF bir sahneyi tamamen çıkar (o sahnenin soz alanını boş "" yaz); harita, fiyat ve kanca (ilk sahne) çıkarılamaz. En güçlü satış bilgisini koru (ruhsat, tapu türü, ev seçeneği rakamları, denize uzaklık, fiyat); dolgu kelimeleri ve tekrarları at. Rakamları yazıyla yaz. Anlamı ve ilan bilgisini değiştirme, yeni bilgi ekleme.',
  'ÇIKTI sadece JSON: {"sahneler":[{"no":1,"soz":"..."}]}'
].join('\n');
const govde = { model: 'gpt-4.1', temperature: 0.2, response_format: { type: 'json_object' }, messages: [ { role: 'system', content: sistem }, { role: 'user', content: JSON.stringify(liste, null, 1) } ] };
return [{ json: Object.assign({}, p, { govde, tur }) }];
