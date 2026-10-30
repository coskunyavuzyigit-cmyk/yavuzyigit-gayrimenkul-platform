// /sitemap.xml — built on every request (cached briefly) from the main site's
// live database, so a listing published in the panel is listed automatically.
export const config = { runtime: 'edge' };

const SITE = 'https://karasukocaali.com';
const MAIN_URL = 'https://llistmubnxxuqwwormkn.supabase.co';
const MAIN_KEY = 'sb_publishable_L4PjqHZq78Q2N9O63Ogchw_4kqzHY6g';
const HIDDEN = ['passive', 'sold', 'draft'];
const STATIC_PAGES = ['/', '/kampanya/kocaali-arsa', '/kampanya/arsa-anahtar-teslim-ev', '/kampanya/karasu-villa'];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c);

export default async function handler(): Promise<Response> {
  let rows: { id: string; slug: string | null; status: string | null; updated_at: string | null }[] = [];
  try {
    const q = new URL(`${MAIN_URL}/rest/v1/listings`);
    q.searchParams.set('select', 'id,slug,status,updated_at');
    q.searchParams.set('order', 'updated_at.desc');
    const r = await fetch(q, { headers: { apikey: MAIN_KEY, accept: 'application/json' } });
    if (r.ok) rows = await r.json();
  } catch { /* still return the static pages */ }

  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    ...STATIC_PAGES.map((p) => ({ loc: `${SITE}${p === '/' ? '/' : p}`, lastmod: today, priority: p === '/' ? '1.0' : '0.6' })),
    ...rows
      .filter((r) => !HIDDEN.includes(r.status ?? 'published'))
      .map((r) => ({
        loc: `${SITE}/ilan/${encodeURIComponent(r.slug || r.id)}`,
        lastmod: (r.updated_at ?? today).slice(0, 10),
        priority: '0.8',
      })),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`;
  return new Response(body, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=0, s-maxage=900, stale-while-revalidate=86400',
    },
  });
}
