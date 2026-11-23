const _buf = await this.helpers.getBinaryDataBuffer(0, 'data');
const c = JSON.parse(_buf.toString('utf8'));
let k;
try { k = JSON.parse(c.choices[0].message.content); } catch (e) { throw new Error('Kontrol sonucu okunamadı: ' + JSON.stringify(c).slice(0, 300)); }
return [{ json: Object.assign({ yayina_uygun: false, puan: 0, sorunlar: [] }, k, { kullanim: c.usage || null }) }];
