// karasukocaali.com — Cloudflare Worker (Kasım 2026'da Vercel'den taşındı).
// Sayfalar dist/ içindeki hazır uygulamadan (ASSETS) gelir; bu dosya yalnız eskiden
// vercel.json + api/*.ts'in yaptığı işleri yapar:
//   /ilan/<slug>      → ilan sayfası, arama motoru ve WhatsApp önizlemesi etiketleriyle (api/ilan.ts)
//   /videolar?v=<id>  → paylaşılan videonun önizlemesi (api/video.ts)
//   /i/<kod>, /v/<kod>→ kısa paylaşım bağlantıları (api/kisa.ts)
//   /sitemap.xml      → site haritası (api/sitemap.ts)
//   /<ilçe>-satilik-arsa → bölge rehberi, arama motoru için hazır HTML ile (api/bolge.ts)
//   /api/ana/*        → ana sitenin anahtarsız kapıları (ilan listesi, parsel, videolar), aynı adresten
//   /api/drone-ai     → isteğe bağlı yapay zekâ drone görseli (api/drone-ai.ts)
// İlan verisi ana siteyle aynı yerden gelir (worker/ana.ts); Supabase'e gidilmez.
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const yol = url.pathname;

    // www → çıplak alan adı (tek adres, arama motoru için).
    if (url.hostname === 'www.karasukocaali.com') {
      url.hostname = 'karasukocaali.com';
      return Response.redirect(url.toString(), 301);
    }
    if (YONLENDIR[yol]) return Response.redirect(new URL(YONLENDIR[yol], url.origin).toString(), 301);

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

    // Geri kalan her şey: hazır uygulama (bilinmeyen adres → index.html, uygulama kendi yönlendirir).
    return env.ASSETS.fetch(request);
  },
};
