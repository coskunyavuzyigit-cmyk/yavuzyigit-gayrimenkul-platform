// /api/drone-ai — isteğe bağlı yapay zekâ ile "uydu → gerçekçi drone fotoğrafı" dönüşümü.
// Tarayıcıdaki yerel dönüşüm her zaman çalışır; bu uç yalnız REPLICATE_API_TOKEN tanımlıysa açılır.
//
// Gizli değişkenler (Cloudflare → Workers → karasukocaali → Settings → Variables and Secrets):
//   REPLICATE_API_TOKEN   zorunlu — Replicate API anahtarı
//   DRONE_AI_ANAHTAR      isteğe bağlı — tanımlıysa istemci bu şifreyi x-drone-key başlığında göndermeli (ücretli çağrıyı korur)
//   DRONE_AI_MODEL        isteğe bağlı — varsayılan black-forest-labs/flux-kontext-pro (talimatla düzenleme, düzeni korur)
//
// POST {image: dataURL}            → {id}
// GET  ?id=<id>                    → {status, error?}
// GET  ?id=<id>&img=1              → görüntü baytları (tuval "kirlenmesin" diye aynı alan adından)
// GET  ?durum=1                    → {aktif, sifreli, model}
import type { Env } from '../worker/index';

const PROMPT =
  'Convert this satellite image into a photorealistic aerial photograph taken by a DJI drone camera on a clear sunny day, ' +
  'looking straight down. Keep the exact same composition and geography: every road, building, roof, field boundary, ' +
  'tree, path, river and coastline must stay in exactly the same position, size and shape. Do not add, remove or move ' +
  'anything. Natural realistic colors, crisp fine detail, realistic soft sun shadows, rich green vegetation, ' +
  'high dynamic range, no text, no labels, no watermark, no lines.';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

let ortam: Record<string, unknown> = {};
const env = (k: string): string => (typeof ortam[k] === 'string' ? (ortam[k] as string) : '');

export default async function handler(req: Request, e: Env): Promise<Response> {
  ortam = e as unknown as Record<string, unknown>;
  const url = new URL(req.url);
  const token = env('REPLICATE_API_TOKEN');
  const secret = env('DRONE_AI_ANAHTAR');
  const model = env('DRONE_AI_MODEL') || 'black-forest-labs/flux-kontext-pro';

  if (url.searchParams.has('durum')) return json({ aktif: !!token, sifreli: !!secret, model });
  if (!token) return json({ error: 'Yapay zekâ kapalı (REPLICATE_API_TOKEN tanımlı değil)' }, 503);
  if (secret && req.headers.get('x-drone-key') !== secret) return json({ error: 'Şifre hatalı' }, 401);

  const auth = { authorization: `Bearer ${token}` };

  if (req.method === 'POST') {
    let body: { image?: string };
    try { body = await req.json(); } catch { return json({ error: 'Geçersiz istek' }, 400); }
    const image = body.image ?? '';
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(image)) return json({ error: 'Görüntü eksik' }, 400);
    if (image.length > 4_000_000) return json({ error: 'Görüntü çok büyük' }, 413);
    const r = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({
        input: {
          prompt: PROMPT,
          input_image: image,
          aspect_ratio: 'match_input_image',
          output_format: 'png',
          safety_tolerance: 2,
        },
      }),
    });
    const j = (await r.json().catch(() => ({}))) as { id?: string; status?: string; error?: unknown; detail?: string; title?: string; output?: string | string[] };
    if (!r.ok) return json({ error: j.detail || j.title || `Model hatası (${r.status})` }, 502);
    return json({ id: j.id });
  }

  const id = (url.searchParams.get('id') ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 64);
  if (!id) return json({ error: 'id eksik' }, 400);
  const r = await fetch(`https://api.replicate.com/v1/predictions/${id}`, { headers: auth });
  const j = (await r.json().catch(() => ({}))) as { id?: string; status?: string; error?: unknown; detail?: string; title?: string; output?: string | string[] };
  if (!r.ok) return json({ error: j.detail || 'Bulunamadı' }, r.status);

  if (url.searchParams.has('img')) {
    const out = Array.isArray(j.output) ? j.output[0] : j.output;
    if (j.status !== 'succeeded' || typeof out !== 'string' || !out.startsWith('https://')) return json({ error: 'Sonuç hazır değil' }, 409);
    const im = await fetch(out);
    if (!im.ok || !im.body) return json({ error: 'Sonuç indirilemedi' }, 502);
    return new Response(im.body, { headers: { 'content-type': im.headers.get('content-type') ?? 'image/png', 'cache-control': 'no-store' } });
  }
  return json({ status: j.status, error: j.error ?? undefined });
}
