
const task = $('Ses Durumu İsteği').first().json.query.task;
const d = $('Manus Durum').first().json; const t = d.task || d.data || d;
const bitti = t.status === 'stopped' && !t.has_running_background_jobs;
const ses = {};
($input.first().json.data || []).forEach(a => {
  if (a.task_id !== task || !a.url) return;
  const ad = String(a.filename || a.display_name || '');
  const m = ad.match(/sahne[-_ ]?(\d+)\.(mp3|wav|m4a|aac|ogg)$/i);
  if (m) ses[Number(m[1])] = a.url;
});
return [{ json: { durum: t.status, bitti, hata: t.status === 'error', sesler: ses } }];
