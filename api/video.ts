// /videolar?v=<id> — paylaşılan video bağlantısının önizlemesi: sayfa kabuğuna
// videonun dik kapağı (yoksa ilan kapağı), kısa başlık ve yer işlenir.
// Böylece WhatsApp/Facebook/Telegram önizlemesinde ilanın fotoğrafı görünür;
// ziyaretçi için sayfa aynı React akışı olarak açılır.
import { anaVideo } from '../worker/ana';
import type { Env } from '../worker/index';

const BRAND = 'Karasu Mertyapı';


const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
const tl = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(n) + ' TL';
const TYPE: Record<string, string> = { arsa: 'Arsa', ev: 'Ev / Villa', 'arsa-ev': 'Arsa + Ev', isyeri: 'İşyeri' };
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

export default async function handler(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const id = (url.searchParams.get('v') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100);

  const shellRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { headers: { accept: 'text/html' } }));
  if (!shellRes.ok) return Response.redirect(new URL('/videolar', url.origin).toString(), 302);
  let html = await shellRes.text();
  const plain = () =>
    new Response(html, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=60' },
    });
  if (!id) return plain();

  // Ana sitenin video kapısı yalnız ziyaretçiye açık (onaylı + sitede görünür) videoyu verir.
  let row: Awaited<ReturnType<typeof anaVideo>> = null;
  try {
    row = await anaVideo(id);
  } catch {
    /* önizleme etiketleri eklenmeden kabuk döner */
  }
  if (!row) return plain();

  const ilan = row.ilan ?? null;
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
  const kapak = httpsVar(row.kapak_url);
  const ham = kapak || (ilanYayinda ? httpsVar(ilan!.image) : '') || (ilanYayinda ? httpsVar(ilan!.og_image) : '');
  const kart = ilanYayinda ? httpsVar(ilan!.og_image) : '';
  const fbKart = isFacebookCrawler(request) && !!kart;
  const gorsel = fbKart ? kart : ham;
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
  if (httpsVar(row.video_url)) {
    html = setMeta(html, 'property', 'og:video', httpsVar(row.video_url));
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
