
const p = $('Ses Talimatı').first().json;
const m = $input.first().json || {};
return [{ json: { plan: p.plan, ilan_id: p.ilan_id, fotolar: p.fotolar, link: p.link, bilgi: p.bilgi, kullanim: p.kullanim, manus_task_id: m.task_id || null, manus_task_url: m.task_url || null } }];
