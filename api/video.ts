// /videolar?v=<id> — paylaşılan video bağlantısının önizlemesi: sayfa kabuğuna
// ilgili ilanın paylaşım kartı (yoksa video kapağı), başlık ve açıklama işlenir.
// Böylece WhatsApp/Facebook/Telegram önizlemesinde ilanın fotoğrafı görünür;
// ziyaretçi için sayfa aynı React akışı olarak açılır.
export const config = { runtime: 'edge' };

const BRAND = 'Karasu Mertyapı';
const MAIN_URL = 'https://jtguowhsagoihxdqqshf.supabase.co';
const MAIN_KEY = 'sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0';
const DEPO = `${MAIN_URL}/storage/v1/object/public/gunluk-video/`;

type Row = Record<string, unknown>;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
const tl = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(n) + ' TL';

function setMeta(html: string, attr: 'name' | 'property', key: string, value: string): string {
  const tag = `<meta ${attr}="${key}" content="${esc(value)}" />`;
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[.:]/g, '\\$&')}"[^>]*>`, 'i');
  return re.test(html) ? html.replace(re, tag) : html.replace('</head>', `    ${tag}\n</head>`);
}

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const id = (url.searchParams.get('v') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100);

  const shellHeaders: Record<string, string> = { accept: 'text/html' };
  const cookie = request.headers.get('cookie');
  if (cookie) shellHeaders.cookie = cookie;
  const shellRes = await fetch(new URL('/index.html', url.origin), { headers: shellHeaders });
  if (!shellRes.ok) return Response.redirect(new URL('/videolar', url.origin).toString(), 302);
  let html = await shellRes.text();
  const plain = () =>
    new Response(html, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=60' },
    });
  if (!id) return plain();

  let row: Row | null = null;
  try {
    const q = new URL(`${MAIN_URL}/rest/v1/ilan_videolari`);
    q.searchParams.set('select', 'id,baslik,aciklama,kapak_yolu,video_yolu,durum,site_gorunur,listings(title,price,og_image,image,status)');
    q.searchParams.set('id', `eq.${id}`);
    q.searchParams.set('limit', '1');
    const r = await fetch(q, { headers: { apikey: MAIN_KEY, accept: 'application/json' } });
    if (r.ok) row = ((await r.json()) as Row[])[0] ?? null;
  } catch {
    /* önizleme etiketleri eklenmeden kabuk döner */
  }
  const gorunur = row && str(row.site_gorunur) !== 'false' && ['onaylandi', 'yayinda'].includes(str(row.durum));
  if (!row || !gorunur) return plain();

  const ilan = (row.listings ?? null) as Row | null;
  const ilanYayinda = ilan && (str(ilan.status) || 'published') === 'published';
  const fiyat = ilanYayinda ? num(ilan!.price) : 0;
  const baslik = ilanYayinda && str(ilan!.title)
    ? `${str(ilan!.title).slice(0, 80)}${fiyat > 0 ? ` · ${tl(fiyat)}` : ''} | ${BRAND}`
    : str(row.baslik) || `İlan Videosu | ${BRAND}`;
  const aciklama =
    str(row.aciklama)
      .split('\n')
      .filter((l) => !/^\s*(#\S+\s*)+$/.test(l))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200) || 'Karasu ve Kocaali ilanlarını kısa videolarla izleyin.';

  // Önizleme görseli: önce ilanın 1200x630 paylaşım kartı, yoksa ilan kapağı, yoksa video kapağı.
  const httpsVar = (v: unknown) => (/^https:\/\//.test(str(v)) ? str(v) : '');
  const ogKart = ilanYayinda ? httpsVar(ilan!.og_image) : '';
  const gorsel = ogKart || (ilanYayinda ? httpsVar(ilan!.image) : '') || (str(row.kapak_yolu) ? DEPO + str(row.kapak_yolu) : '');
  const canonical = `${url.origin}/videolar?v=${encodeURIComponent(id)}`;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(baslik)}</title>`);
  html = html.replace(/<meta\s+name="description"[\s\S]*?\/>/i, `<meta name="description" content="${esc(aciklama)}" />`);
  html = setMeta(html, 'property', 'og:type', 'video.other');
  html = setMeta(html, 'property', 'og:url', canonical);
  html = setMeta(html, 'property', 'og:title', baslik);
  html = setMeta(html, 'property', 'og:description', aciklama);
  html = setMeta(html, 'name', 'twitter:title', baslik);
  html = setMeta(html, 'name', 'twitter:description', aciklama);
  if (gorsel) {
    html = setMeta(html, 'property', 'og:image', gorsel);
    html = setMeta(html, 'name', 'twitter:image', gorsel);
    html = setMeta(html, 'name', 'twitter:card', 'summary_large_image');
    if (ogKart) {
      html = setMeta(html, 'property', 'og:image:width', '1200');
      html = setMeta(html, 'property', 'og:image:height', '630');
    }
  }
  if (str(row.video_yolu)) {
    html = setMeta(html, 'property', 'og:video', DEPO + str(row.video_yolu));
    html = setMeta(html, 'property', 'og:video:type', 'video/mp4');
  }
  // Paylaşım bağlantısı dizine girmesin; sayfanın asıl adresi /videolar.
  html = setMeta(html, 'name', 'robots', 'noindex, follow');

  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400',
    },
  });
}
