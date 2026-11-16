// /ilan/<slug> — serves the app page with listing-specific SEO tags already in
// the HTML (title, description, canonical, Open Graph, JSON-LD) and a short
// crawlable summary inside #root that React replaces on load.
//
// Wording is Karasu Mertyapı's own template (not the main site's text), so the
// two brands' pages are not exact duplicates for search engines.
export const config = { runtime: 'edge' };

const SITE = 'https://karasukocaali.com';
const BRAND = 'Karasu Mertyapı';
const MAIN_URL = 'https://jtguowhsagoihxdqqshf.supabase.co';
const MAIN_KEY = 'sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0';
const HIDDEN = ['passive', 'sold', 'draft'];
const DISTRICTS = ['Karasu', 'Kocaali', 'Kaynarca', 'Ferizli', 'Sapanca', 'Serdivan', 'Adapazarı', 'Erenler', 'Akçakoca', 'Söğütlü'];
const TYPE: Record<string, string> = { arsa: 'Arsa', ev: 'Ev / Villa', 'arsa-ev': 'Arsa + Ev' };

type Row = Record<string, unknown>;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
const titleCase = (s: string) =>
  s.toLocaleLowerCase('tr').split(/\s+/).filter(Boolean)
    .map((w) => w.charAt(0).toLocaleUpperCase('tr') + w.slice(1)).join(' ');

function district(raw: unknown): string {
  const s = str(raw).toLocaleLowerCase('tr');
  return DISTRICTS.find((d) => s.includes(d.toLocaleLowerCase('tr'))) ?? (s && s !== 'sakarya' ? titleCase(s) : '');
}
// "KUZULUK MAHALLESİ" → "Kuzuluk". Lower-case with Turkish rules first: a
// plain /i regex does not match the dotted capital İ.
function neighborhood(raw: unknown): string {
  const s = str(raw).toLocaleLowerCase('tr').replace(/(^|\s)(mahallesi|mahalle|mah\.?|köyü|köy)(?=\s|$)/g, ' ');
  return titleCase(s.replace(/\s+/g, ' ').trim());
}
const tl = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(n) + ' TL';
const m2 = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(n) + ' m²';

function texts(row: Row) {
  const d = district(row.region);
  const n = neighborhood(row.neighborhood);
  const type = TYPE[str(row.category)] ?? 'Arsa';
  const area = num(row.area_m2);
  const price = num(row.price);
  const place = [d, n].filter(Boolean).join(' ');
  const offer = str(row.offer_type) === 'kiralik' ? 'Kiralık' : 'Satılık';
  const title = [
    `${place ? place + ' ' : ''}${offer} ${type}`,
    area > 0 ? m2(area) : '',
    price > 0 ? tl(price) : '',
  ].filter(Boolean).join(' · ') + ` | ${BRAND}`;
  const imar = str(row.imar_status);
  const ada = str(row.ada);
  const parsel = str(row.parsel);
  const parts = [
    `${place || 'Sakarya'} bölgesinde ${offer.toLocaleLowerCase('tr')} ${area > 0 ? m2(area) + ' ' : ''}${type.toLocaleLowerCase('tr')}.`,
    imar && !/^yok$/i.test(imar) ? `İmar: ${titleCase(imar)}.` : '',
    ada && parsel ? `Ada ${ada}, parsel ${parsel}.` : '',
    price > 0 ? `Fiyat ${tl(price)}.` : 'Fiyat için arayın.',
    `${BRAND} ile yerinde inceleme ve tapu kontrolü.`,
  ];
  let description = parts.filter(Boolean).join(' ');
  if (description.length > 160) description = description.slice(0, 157).replace(/\s+\S*$/, '') + '…';
  return { title, description, place, type, area, price, d, n };
}

function firstImage(row: Row): string {
  // Önce ilanın kendi (dik) kapağı — videolu ilanda video kapağı; WhatsApp Durum'da büyük görünür.
  const img = str(row.image);
  if (/^https?:\/\//.test(img)) return img;
  const imgs = Array.isArray(row.images) ? row.images : [];
  for (const x of imgs) {
    const u = typeof x === 'string' ? x : str((x as Row)?.url ?? (x as Row)?.src);
    if (/^https?:\/\//.test(u)) return u;
  }
  const card = str(row.og_image);
  return /^https?:\/\//.test(card) ? card : '';
}

// Hafif sürüm: Vercel görsel küçültücüsü (vercel.json images.remotePatterns ile izinli adresler).
// Ağır görseli WhatsApp küçük gösteriyor.
const OPTIMIZABLE = [
  'https://yavuzyigitgayrimenkul.com/api/public/',
  `${MAIN_URL}/storage/v1/object/public/gunluk-video/`,
  `${MAIN_URL}/storage/v1/object/public/ilan-medya/`,
];
const shareImage = (u: string) =>
  OPTIMIZABLE.some((p) => u.startsWith(p)) ? `${SITE}/_vercel/image?url=${encodeURIComponent(u)}&w=828&q=70` : u;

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
  const raw = url.searchParams.get('slug') ?? decodeURIComponent(url.pathname.replace(/^\/ilan\//, ''));
  const key = raw.replace(/[^A-Za-z0-9_\-çğıöşüÇĞİÖŞÜ]/g, '').slice(0, 200);

  // Forward the visitor's cookie so protected preview deployments can read
  // their own shell; on the public site it is simply ignored.
  const shellHeaders: Record<string, string> = { accept: 'text/html' };
  const cookie = request.headers.get('cookie');
  if (cookie) shellHeaders.cookie = cookie;
  const shellRes = await fetch(new URL('/index.html', url.origin), { headers: shellHeaders });
  if (!shellRes.ok) {
    // Shell not reachable (e.g. a protected preview): fall back to the app route.
    return Response.redirect(new URL(`/#/ilan/${encodeURIComponent(key)}`, url.origin).toString(), 302);
  }
  let html = await shellRes.text();

  let row: Row | null = null;
  if (key) {
    const q = new URL(`${MAIN_URL}/rest/v1/listings`);
    q.searchParams.set('select', 'id,slug,title,category,status,offer_type,region,neighborhood,area_m2,price,image,images,og_image,imar_status,ada,parsel,updated_at');
    q.searchParams.set('or', `(slug.eq.${key},id.eq.${key})`);
    q.searchParams.set('limit', '1');
    try {
      const r = await fetch(q, { headers: { apikey: MAIN_KEY, accept: 'application/json' } });
      if (r.ok) {
        const rows = (await r.json()) as Row[];
        row = rows[0] ?? null;
      }
      // Renamed listing: the old slug ends with the same id token, so find it by that.
      const tail = key.match(/-(ilan_\d+|\d{6})$/)?.[1];
      if (!row && tail) {
        const q2 = new URL(`${MAIN_URL}/rest/v1/listings`);
        q2.searchParams.set('select', q.searchParams.get('select') ?? '*');
        q2.searchParams.set('slug', `like.*-${tail}`);
        q2.searchParams.set('limit', '1');
        const r2 = await fetch(q2, { headers: { apikey: MAIN_KEY, accept: 'application/json' } });
        if (r2.ok) row = ((await r2.json()) as Row[])[0] ?? null;
      }
    } catch { /* show the generic page */ }
  }

  const visible = row && !HIDDEN.includes(str(row.status) || 'published');
  if (!row || !visible) {
    html = setMeta(html, 'name', 'robots', 'noindex, follow');
    return new Response(html, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=60' } });
  }

  const t = texts(row);
  const slug = str(row.slug) || str(row.id);
  const canonical = `${SITE}/ilan/${encodeURIComponent(slug)}`;
  // Old address (id or previous slug) → permanent redirect to the current slug.
  if (key && key !== slug.replace(/[^A-Za-z0-9_\-çğıöşüÇĞİÖŞÜ]/g, '').slice(0, 200)) {
    return Response.redirect(canonical, 301);
  }
  const image = firstImage(row);

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(t.title)}</title>`);
  html = html.replace(/<meta\s+name="description"[\s\S]*?\/>/i, `<meta name="description" content="${esc(t.description)}" />`);
  html = html.replace(/<link rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(canonical)}" />`);
  html = setMeta(html, 'property', 'og:type', 'product');
  html = setMeta(html, 'property', 'og:url', canonical);
  // WhatsApp önizlemesi: kısa yazı (1 satır başlık + 1 satır yer) ki dik fotoğraf büyük görünsün.
  const shareTitle = [t.area > 0 ? `${m2(t.area)} ${t.type}` : '', t.price > 0 ? tl(t.price) : ''].filter(Boolean).join(' · ') || t.title;
  const sharePlace = [t.n, t.d].filter(Boolean).join(', ') || BRAND;
  html = setMeta(html, 'property', 'og:title', shareTitle);
  html = setMeta(html, 'property', 'og:description', sharePlace);
  html = setMeta(html, 'name', 'twitter:title', shareTitle);
  html = setMeta(html, 'name', 'twitter:description', sharePlace);
  const card = str(row.og_image);
  const fbCard = isFacebookCrawler(request) && /^https:\/\//.test(card);
  if (fbCard) {
    html = setMeta(html, 'property', 'og:image', card);
    html = setMeta(html, 'property', 'og:image:width', '1200');
    html = setMeta(html, 'property', 'og:image:height', '630');
    html = setMeta(html, 'name', 'twitter:image', card);
  } else if (image) {
    html = setMeta(html, 'property', 'og:image', shareImage(image));
    html = setMeta(html, 'name', 'twitter:image', shareImage(image));
  }

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: t.title.replace(` | ${BRAND}`, ''),
    description: t.description,
    url: canonical,
    ...(image ? { image } : {}),
    datePosted: str(row.updated_at) || undefined,
    offers: t.price > 0
      ? { '@type': 'Offer', price: t.price, priceCurrency: 'TRY', availability: 'https://schema.org/InStock', seller: { '@type': 'RealEstateAgent', name: BRAND, telephone: '+905326276194' } }
      : undefined,
    about: {
      '@type': 'Place',
      address: { '@type': 'PostalAddress', addressLocality: t.d || 'Sakarya', addressRegion: 'Sakarya', addressCountry: 'TR', ...(t.n ? { streetAddress: `${t.n} Mahallesi` } : {}) },
    },
  };
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: BRAND, item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: t.title.replace(` | ${BRAND}`, ''), item: canonical },
    ],
  };
  const safeJson = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c');
  html = html.replace('</head>', `    <script type="application/ld+json">${safeJson(ld)}</script>\n    <script type="application/ld+json">${safeJson(breadcrumb)}</script>\n</head>`);

  // Crawlable summary; React replaces #root's content as soon as it starts.
  const summary = `<main style="min-height:100vh;display:grid;place-items:center;background:#0f172a;color:#e2e8f0;padding:24px;text-align:center;font-family:Inter,system-ui,sans-serif"><div style="max-width:640px"><h1 style="font-size:20px;margin:0 0 8px">${esc(t.title.replace(` | ${BRAND}`, ''))}</h1><p style="margin:0;color:#94a3b8;font-size:14px">${esc(t.description)}</p></div></main>`;
  html = html.replace(/<div id="root">[\s\S]*?<\/div>\s*<noscript>/i, `<div id="root">${summary}</div>\n    <noscript>`);

  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // Önizleme görseli okuyan uygulamaya göre değişir; CDN'de ortak saklanmaz.
      'cache-control': 'public, max-age=0, must-revalidate',
    },
  });
}
