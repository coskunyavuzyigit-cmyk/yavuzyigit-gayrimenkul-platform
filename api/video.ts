// /videolar?v=<id> — paylaşılan video bağlantısının önizlemesi: sayfa kabuğuna
// videonun dik kapağı (yoksa ilan kapağı), kısa başlık ve yer işlenir.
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
const SITE = 'https://karasukocaali.com';
const TYPE: Record<string, string> = { arsa: 'Arsa', ev: 'Ev / Villa', 'arsa-ev': 'Arsa + Ev', isyeri: 'İşyeri' };
// Hafif önizleme görseli: Vercel küçültücüsü (vercel.json images.remotePatterns).
const OPTIMIZABLE = ['https://yavuzyigitgayrimenkul.com/api/public/', DEPO, `${MAIN_URL}/storage/v1/object/public/ilan-medya/`];
// "KUZULUK MAHALLESİ" → "Kuzuluk"
const yer = (raw: unknown) =>
  str(raw).toLocaleLowerCase('tr').replace(/(^|\s)(mahallesi|mahalle|mah\.?|köyü|köy)(?=\s|$)/g, ' ')
    .split(/\s+/).filter(Boolean).map((w) => w.charAt(0).toLocaleUpperCase('tr') + w.slice(1)).join(' ');

// Facebook gönderisi önizlemeyi yatay kutuya kırpar: Facebook tarayıcısına yatay fiyatlı kart
// (1200x630) verilir; WhatsApp ("WhatsApp/..." kimliği) dik kapağı alır.
const isFacebookCrawler = (req: Request) => {
  const ua = req.headers.get('user-agent') ?? '';
  return !/whatsapp/i.test(ua) && /facebookexternalhit|facebot|meta-externalagent/i.test(ua);
};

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
    q.searchParams.set('select', 'id,baslik,aciklama,kapak_yolu,video_yolu,durum,site_gorunur,listings(title,price,og_image,image,status,area_m2,category,neighborhood,region)');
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
  // WhatsApp önizlemesi ilan linkiyle aynı: dik video kapağı (büyük görünür) + tek satır başlık + tek satır yer.
  const alan = ilanYayinda ? num(ilan!.area_m2) : 0;
  const tur = TYPE[str(ilan?.category)] ?? 'Arsa';
  const baslik = ilanYayinda
    ? [alan > 0 ? `${new Intl.NumberFormat('tr-TR').format(alan)} m² ${tur}` : str(ilan!.title).slice(0, 60), fiyat > 0 ? tl(fiyat) : '']
        .filter(Boolean).join(' · ')
    : str(row.baslik) || `İlan Videosu | ${BRAND}`;
  const aciklama = (ilanYayinda ? [yer(ilan!.neighborhood), yer(ilan!.region)].filter(Boolean).join(', ') : '') || BRAND;

  const httpsVar = (v: unknown) => (/^https:\/\//.test(str(v)) ? str(v) : '');
  const kapak = str(row.kapak_yolu) ? DEPO + str(row.kapak_yolu) : '';
  const ham = kapak || (ilanYayinda ? httpsVar(ilan!.image) : '') || (ilanYayinda ? httpsVar(ilan!.og_image) : '');
  const kart = ilanYayinda ? httpsVar(ilan!.og_image) : '';
  const fbKart = isFacebookCrawler(request) && !!kart;
  const gorsel = fbKart
    ? kart
    : ham && OPTIMIZABLE.some((p) => ham.startsWith(p))
      ? `${SITE}/_vercel/image?url=${encodeURIComponent(ham)}&w=828&q=70`
      : ham;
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
    if (fbKart) {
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
      // Önizleme görseli okuyan uygulamaya göre değişir; CDN'de ortak saklanmaz.
      'cache-control': 'public, max-age=0, must-revalidate',
    },
  });
}
