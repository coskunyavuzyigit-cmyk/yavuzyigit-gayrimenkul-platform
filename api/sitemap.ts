// /sitemap.xml — built on every request (cached briefly) from the main site's
// visible listing list (Cloudflare copy), so a listing published in the panel is listed automatically.
import { anaIlanlar } from '../worker/ana';
import { REGIONS } from '../src/content/regions';

const SITE = 'https://karasukocaali.com';
const HIDDEN = ['passive', 'sold', 'draft'];
const STATIC_PAGES = ['/', ...REGIONS.map((r) => r.path), '/kampanya/kocaali-arsa', '/kampanya/arsa-anahtar-teslim-ev', '/kampanya/karasu-villa'];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c);

export default async function handler(): Promise<Response> {
  let rows: { id: string; slug: string | null; status: string | null; updated_at: string | null }[] = [];
  try {
    rows = (await anaIlanlar()).map((r) => ({
      id: String(r.id), slug: (r.slug as string | null) ?? null, status: (r.status as string | null) ?? null,
      updated_at: (r.updated_at as string | null) ?? null,
    }));
  } catch { /* still return the static pages */ }

  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    ...STATIC_PAGES.map((p) => ({ loc: `${SITE}${p === '/' ? '/' : p}`, lastmod: today, priority: p === '/' ? '1.0' : REGIONS.some((r) => r.path === p) ? '0.9' : '0.6' })),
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
      'cache-control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=600',
    },
  });
}
