// /i/<kod> — kısa paylaşım bağlantısı → /ilan/<slug>. <kod>, ilan kimliğinin son "_"
// sonrası kısmının en çok son 6 karakteridir (ana sitedeki shortKey ile aynı kural).
// Yalnız TAM eşleşen tek yayındaki ilana gider; yoksa ana sayfaya düşer.
// WhatsApp/Facebook yönlendirmeyi izleyip /ilan sayfasının fotoğraflı önizlemesini okur.
export const config = { runtime: 'edge' };

const MAIN_URL = 'https://jtguowhsagoihxdqqshf.supabase.co';
const MAIN_KEY = 'sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0';
const HIDDEN = ['passive', 'sold', 'draft'];

const shortKey = (id: string) => {
  const tail = id.split('_').pop() ?? id;
  return tail.length > 6 ? tail.slice(-6) : tail;
};

async function videoYonlendir(url: URL, kanal: string): Promise<Response> {
  // /v/<kod>: video kimliğinin ilk 8 karakteri → /videolar?v=<id> (önizlemeyi api/video.ts verir).
  const kod = (url.searchParams.get('vkod') ?? '').toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 8);
  let id = '';
  if (kod.length === 8) {
    try {
      const q = new URL(`${MAIN_URL}/rest/v1/ilan_videolari`);
      q.searchParams.set('select', 'id');
      q.searchParams.append('id', `gte.${kod}-0000-0000-0000-000000000000`);
      q.searchParams.append('id', `lte.${kod}-ffff-ffff-ffff-ffffffffffff`);
      q.searchParams.set('limit', '2');
      const r = await fetch(q, { headers: { apikey: MAIN_KEY, accept: 'application/json' } });
      if (r.ok) {
        const rows = (await r.json()) as { id: string }[];
        if (rows.length === 1) id = rows[0].id;
      }
    } catch { /* video listesine düşer */ }
  }
  const hedef = id ? `/videolar?v=${encodeURIComponent(id)}&ref=paylas&kanal=${kanal}` : '/videolar';
  return new Response(null, {
    status: 302,
    headers: { location: new URL(hedef, url.origin).toString(), 'cache-control': 'public, max-age=0, s-maxage=300' },
  });
}

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.has('vkod')) {
    const k = (url.searchParams.get('k') ?? 'kopyala').replace(/[^a-z]/g, '').slice(0, 20) || 'kopyala';
    return videoYonlendir(url, k);
  }
  const raw = url.searchParams.get('kod') ?? url.pathname.replace(/^\/i\//, '');
  const kod = decodeURIComponent(raw).replace(/[^A-Za-z0-9-]/g, '').slice(0, 80);
  const kanal = (url.searchParams.get('k') ?? 'kopyala').replace(/[^a-z]/g, '').slice(0, 20) || 'kopyala';

  let slug = '';
  if (kod) {
    try {
      const q = new URL(`${MAIN_URL}/rest/v1/listings`);
      q.searchParams.set('select', 'id,slug,status');
      q.searchParams.set('id', `like.*${kod}`);
      q.searchParams.set('limit', '10');
      const r = await fetch(q, { headers: { apikey: MAIN_KEY, accept: 'application/json' } });
      if (r.ok) {
        const rows = ((await r.json()) as { id: string; slug: string | null; status: string | null }[])
          .filter((x) => shortKey(String(x.id)) === kod && !HIDDEN.includes(x.status || 'published'));
        if (rows.length === 1) slug = rows[0].slug || rows[0].id;
      }
    } catch { /* ana sayfaya düşer */ }
  }
  const hedef = slug
    ? `/ilan/${encodeURIComponent(slug)}?ref=paylas&kanal=${kanal}`
    : '/';
  return new Response(null, {
    status: 302,
    headers: { location: new URL(hedef, url.origin).toString(), 'cache-control': 'public, max-age=0, s-maxage=300' },
  });
}
