// /sitemap.xml — yalnız asıl adresi bu sitede olan sayfalar (kampanya sayfaları).
// İlan, bölge ve ana sayfanın asıl adresi yavuzyigitgayrimenkul.com'dadır (src/lib/anaSite.ts); onlar ana
// sitenin haritasında yer alır. Asıl adresi başka sitede olan sayfayı haritaya koymak arama motoruna çelişkili sinyal verir.

const SITE = 'https://karasukocaali.com';
const STATIC_PAGES = ['/kampanya/kocaali-arsa', '/kampanya/arsa-anahtar-teslim-ev', '/kampanya/karasu-villa'];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c);

export default async function handler(): Promise<Response> {
  const today = new Date().toISOString().slice(0, 10);
  const urls = STATIC_PAGES.map((p) => ({ loc: `${SITE}${p}`, lastmod: today, priority: '0.6' }));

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
