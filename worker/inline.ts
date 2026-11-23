// karasukocaali.com — gömülü dosyalarla yayın girişi (npm run deploy:inline).
// worker/index.ts aynen çalışır; yalnız env.ASSETS (Workers Assets) yerine .inline/assets.js'deki
// dosyalar verilir. Davranış wrangler.jsonc'deki ayarla aynı: dosya yoksa index.html (tek sayfa uygulama).
// /media/<ad> (büyük videolar) gömülmez: R2'deki kampanya/<ad> kopyasına, ana sitenin medya adresinden.
import uygulama, { type Env } from './index';
import { ANA } from './ana';
// @ts-expect-error — tipsiz, derleme sırasında scripts/inline-assets.mjs üretir
import gomulu from '../.inline/assets.js';

type Dosya = { tur: string; b64: string };
const DOSYALAR = gomulu as Record<string, Dosya>;
const cozulmus = new Map<string, Uint8Array>();

function bayt(adres: string): Uint8Array {
  let b = cozulmus.get(adres);
  if (!b) {
    const s = atob(DOSYALAR[adres].b64);
    b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    cozulmus.set(adres, b);
  }
  return b;
}

function ver(adres: string, istek: Request): Response {
  const d = DOSYALAR[adres];
  const govde = bayt(adres);
  const headers = new Headers({
    'content-type': d.tur,
    'content-length': String(govde.byteLength),
    // Vite'ın adı içerikten türetilmiş dosyaları değişmez; geri kalanı her seferinde denetlenir.
    'cache-control': adres.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
  });
  return new Response(istek.method === 'HEAD' ? null : govde, { status: 200, headers });
}

const ASSETS = {
  async fetch(istek: Request): Promise<Response> {
    const url = new URL(istek.url);
    let yol = decodeURIComponent(url.pathname);
    if (yol.endsWith('/')) yol += 'index.html';
    if (DOSYALAR[yol]) return ver(yol, istek);
    if (yol.startsWith('/media/') && !yol.includes('..')) {
      const ana = new URL(ANA).origin;
      return Response.redirect(`${ana}/api/public/medya/kampanya/${encodeURIComponent(yol.slice('/media/'.length))}`, 302);
    }
    return ver('/index.html', istek);
  },
};

export default {
  fetch(istek: Request, env: Omit<Env, 'ASSETS'>): Promise<Response> {
    return uygulama.fetch(istek, { ...env, ASSETS } as Env);
  },
};
