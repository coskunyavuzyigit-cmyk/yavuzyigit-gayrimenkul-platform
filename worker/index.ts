// karasukocaali.com — Cloudflare Worker (Kasım 2026'da Vercel'den taşındı).
// Sayfalar dist/ içindeki hazır uygulamadan (ASSETS) gelir; bu dosya yalnız eskiden
// vercel.json + api/*.ts'in yaptığı işleri yapar:
//   /ilan/<slug>      → ilan sayfası, arama motoru ve WhatsApp önizlemesi etiketleriyle (api/ilan.ts)
//   /videolar?v=<id>  → paylaşılan videonun önizlemesi (api/video.ts)
//   /i/<kod>, /v/<kod>→ kısa paylaşım bağlantıları (api/kisa.ts)
//   /sitemap.xml      → site haritası (api/sitemap.ts)
//   /<ilçe>-satilik-arsa → bölge rehberi, arama motoru için hazır HTML ile (api/bolge.ts)
//   /api/ana/*        → ana sitenin anahtarsız kapıları (ilan listesi, parsel, videolar), aynı adresten
//   /api/ana/ilan-olay→ ziyaretçi sayımı (POST), ana sitenin panelinde "karasukocaali.com payı" olarak görünür
//   /api/drone-ai     → isteğe bağlı yapay zekâ drone görseli (api/drone-ai.ts)
// İlan verisi ana siteyle aynı yerden gelir (worker/ana.ts); Supabase'e gidilmez.
import { BU_SITE, kanonik } from '../src/lib/anaSite';
import ilan from '../api/ilan';
import bolge from '../api/bolge';
import { regionByPath } from '../src/content/regions';
import kisa from '../api/kisa';
import sitemap from '../api/sitemap';
import video from '../api/video';
import droneAi from '../api/drone-ai';
import { ANA } from './ana';

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  REPLICATE_API_TOKEN?: string;
  DRONE_AI_ANAHTAR?: string;
  DRONE_AI_MODEL?: string;
}

// vercel.json'daki kalıcı yönlendirmeler (eski ilan adresleri).
const YONLENDIR: Record<string, string> = {
  '/ilan/sosyal-medya-satis-odakli-ilan-metni-aydogan-mahallesi-nde-p-ilan_1789895235253':
    '/ilan/kocaali-aydogan-291-m-proje-ruhsatli-imarli-arsa-ilan_1789895235253',
  '/ilan/1-761-m-imarli-kose-arsa-mup051zp': '/ilan/kocaali-gumusoluk-1-761-m-imarli-kose-arsa-mup051zp',
};

// Tarayıcının okuyabildiği ana site kapıları (ana site CORS başlığı vermez; bu yüzden aynı adresten geçer).
const ANA_KAPILAR = new Set(['ilan-listesi', 'parsel', 'videolar']);

// Uygulamanın bildiği sayfa adresleri. Bunların dışındaki uzantısız adresler (ör. /eski-sayfa)
// ana sayfanın kopyası olarak 200 dönmesin diye 404 + noindex ile verilir (arama motoru "yumuşak 404" görmez).
const UYGULAMA_SAYFALARI = new Set(['/', '/index.html', '/videolar', '/drone', '/admin',
  '/kampanya/kocaali-arsa', '/kampanya/arsa-anahtar-teslim-ev', '/kampanya/karasu-villa']);
const NOINDEX_SAYFALAR = new Set(['/admin']);

// Her yanıta eklenen güvenlik başlıkları. CSP yalnız betik/görsel kaynaklarını kısıtlamayan
// güvenli kısımları içerir (harita, video ve ana site görselleri bozulmasın).
const GUVENLIK: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()',
  'cross-origin-opener-policy': 'same-origin-allow-popups',
  'content-security-policy': "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https://wa.me https://api.whatsapp.com; upgrade-insecure-requests",
};

function guvenli(res: Response, ekle: Record<string, string> = {}): Response {
  // Yönlendirme ve değiştirilemez başlıklı yanıtlar kopyalanarak düzenlenir.
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...GUVENLIK, ...ekle })) out.headers.set(k, v);
  return out;
}

async function bilinmeyenSayfa(request: Request, env: Env, url: URL): Promise<Response> {
  const kabuk = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { headers: { accept: 'text/html' } }));
  if (!kabuk.ok) return kabuk;
  const html = (await kabuk.text()).replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="noindex, follow" />');
  return new Response(request.method === 'HEAD' ? null : html, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=300' },
  });
}

async function anaKapi(url: URL, kapi: string): Promise<Response> {
  const r = await fetch(`${ANA}${kapi}${url.search}`, {
    headers: { accept: 'application/json', 'user-agent': 'karasukocaali.com' },
    cf: { cacheTtl: 60, cacheEverything: true },
  } as RequestInit);
  return new Response(r.body, {
    status: r.status,
    headers: {
      'content-type': r.headers.get('content-type') ?? 'application/json',
      'cache-control': 'public, max-age=60, stale-while-revalidate=600',
    },
  });
}

// Ziyaretçi sayımı (görüntülenme, WhatsApp, arama) ana sitenin paneline gider: POST /api/public/ilan-olay.
// Yalnız bilinen alanlar ve küçük gövde iletilir; site adı burada sabitlenir, tarayıcı değiştiremez.
const OLAY_TURLERI = new Set(['view', 'whatsapp', 'call', 'share']);
async function ilanOlay(request: Request): Promise<Response> {
  if (request.method !== 'POST') return new Response('bulunamadı', { status: 404 });
  let g: Record<string, unknown>;
  try {
    const metin = await request.text();
    if (metin.length > 1000) return new Response(null, { status: 413 });
    g = JSON.parse(metin) as Record<string, unknown>;
  } catch {
    return new Response(null, { status: 400 });
  }
  const ilanId = String(g.ilan_id ?? '').slice(0, 200);
  const tur = String(g.tur ?? '');
  if (!ilanId || !OLAY_TURLERI.has(tur)) return new Response(null, { status: 400 });
  try {
    const r = await fetch(`${ANA}ilan-olay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'karasukocaali.com' },
      body: JSON.stringify({ ilan_id: ilanId, ilan_slug: String(g.ilan_slug ?? '').slice(0, 200), tur, site: 'karasukocaali' }),
    });
    return new Response(null, { status: r.ok ? 204 : r.status, headers: { 'cache-control': 'no-store' } });
  } catch {
    return new Response(null, { status: 502 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const res = await yonlendir(request, env, url);
    const ek: Record<string, string> = NOINDEX_SAYFALAR.has(url.pathname.replace(/\/+$/, '')) ? { 'x-robots-tag': 'noindex, nofollow' } : {};
    if (url.pathname.startsWith('/api/')) ek['x-robots-tag'] = 'noindex';
    return guvenli(res, ek);
  },
};

async function yonlendir(request: Request, env: Env, url: URL): Promise<Response> {
  const yol = url.pathname;

  // www → çıplak alan adı (tek adres, arama motoru için).
  if (url.hostname === 'www.karasukocaali.com') {
    url.hostname = 'karasukocaali.com';
    return Response.redirect(url.toString(), 301);
  }
  if (YONLENDIR[yol]) return Response.redirect(new URL(YONLENDIR[yol], url.origin).toString(), 301);

  if (yol === '/api/ana/ilan-olay') return ilanOlay(request);
  if (yol.startsWith('/api/ana/')) {
    const kapi = yol.slice('/api/ana/'.length);
    if (request.method !== 'GET' || !ANA_KAPILAR.has(kapi)) return new Response('bulunamadı', { status: 404 });
    return anaKapi(url, kapi);
  }
  if (yol === '/api/drone-ai') return droneAi(request, env);
  if (yol === '/sitemap.xml') return sitemap();
  if (yol.startsWith('/ilan/')) return ilan(request, env);
  if (regionByPath(yol)) return bolge(request, env);
  if (yol.startsWith('/i/')) {
    const u = new URL(url); u.searchParams.set('kod', decodeURIComponent(yol.slice(3)));
    return kisa(new Request(u.toString(), request));
  }
  if (yol.startsWith('/v/')) {
    const u = new URL(url); u.searchParams.set('vkod', decodeURIComponent(yol.slice(3)));
    return kisa(new Request(u.toString(), request));
  }
  if (yol === '/videolar' && url.searchParams.has('v')) return video(request, env);

  // Uzantısız ve uygulamanın tanımadığı adres → 404 (noindex). Dosyalar ve bilinen sayfalar → hazır uygulama.
  const temiz = yol.replace(/\/+$/, '') || '/';
  if (!/\.[a-z0-9]{2,5}$/i.test(temiz) && !UYGULAMA_SAYFALARI.has(temiz) && !temiz.startsWith('/admin/') && temiz !== '/home') {
    return bilinmeyenSayfa(request, env, url);
  }
  if (UYGULAMA_SAYFALARI.has(temiz) && temiz !== '/index.html') return uygulamaSayfasi(request, env, temiz);
  return env.ASSETS.fetch(request);
}

/** Hazır uygulama sayfası; canonical, sayfanın asıl adresine çevrilir (ana sayfa → ana site, kampanya → kendisi). */
async function uygulamaSayfasi(request: Request, env: Env, yol: string): Promise<Response> {
  const res = await env.ASSETS.fetch(request);
  if (!(res.headers.get('content-type') ?? '').includes('text/html')) return res;
  const href = kanonik(yol);
  return new HTMLRewriter()
    .on('link[rel="canonical"]', { element: (e) => { e.setAttribute('href', href); } })
    // Paylaşım önizlemesi sayfanın kendi adresinde kalır.
    .on('meta[property="og:url"]', { element: (e) => { e.setAttribute('content', `${BU_SITE}${yol === '/' ? '/' : yol}`); } })
    .transform(res);
}
