const m = $input.first().json || {};
if (!m.task_id) throw new Error('Manus görevi açılamadı: ' + JSON.stringify(m).slice(0, 300));
return [{ json: { manus_task_id: m.task_id, manus_task_url: m.task_url || null, adet: $('Eksik Ses Talimatı').first().json.adet } }];
