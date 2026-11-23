const p = $('Drone Planı Çöz').first().json;
const m = $input.first().json || {};
return [{ json: { plan: p.plan, is_id: p.is_id, bilgi: p.bilgi, kullanim: p.kullanim, manus_task_id: m.task_id || null, manus_task_url: m.task_url || null } }];