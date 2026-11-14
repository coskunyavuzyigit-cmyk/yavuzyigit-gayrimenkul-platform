// Ana iş parçacığı tarafı: dosya okuma, worker ile konuşma, PNG/JPEG üretme, yapay zekâ çağrısı.
import type { Img, LookOptions, OverlayStyle, ParcelColor, Rect } from './imageOps';

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (v: unknown) => void; err: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./drone.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const w = waiting.get(ev.data.id);
      if (!w) return;
      waiting.delete(ev.data.id);
      if (ev.data.error) w.err(new Error(ev.data.error));
      else w.ok(ev.data.result);
    };
    worker.onerror = (e) => {
      waiting.forEach((w) => w.err(new Error(e.message || 'İşlem hatası')));
      waiting.clear();
    };
  }
  return worker;
}

function call<T>(req: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  const id = ++seq;
  return new Promise<T>((ok, err) => {
    waiting.set(id, { ok: ok as (v: unknown) => void, err });
    getWorker().postMessage({ id, req }, transfer);
  });
}

export const drone = {
  load: (img: Img) => call<{ rect: Rect }>({ op: 'load', img }, [img.d.buffer]),
  autoCrop: (aspect: number | null) => call<{ rect: Rect }>({ op: 'autoCrop', aspect }),
  prepare: (rect: Rect, maxLong: number, minLong: number) => call<{ img: Img }>({ op: 'prepare', rect, maxLong, minLong }),
  parcel: (p: { mode: 'auto' | 'pick' | 'none'; x?: number; y?: number; tol: number; color?: ParcelColor | null }) =>
    call<{ found: boolean; mask: Uint8Array | null; color: ParcelColor | null; pixels?: number }>({ op: 'parcel', ...p }),
  render: (look: LookOptions, style: OverlayStyle) => call<{ img: Img; H: number[] | null }>({ op: 'render', look, style }),
  overlay: (style: OverlayStyle) => call<{ img: Img }>({ op: 'overlay', style }),
  aiInput: (maxLong: number) => call<{ img: Img }>({ op: 'aiInput', maxLong }),
  aiResult: (img: Img | null) => call<{ ok: boolean }>({ op: 'aiResult', img }, img ? [img.d.buffer] : []),
};

/** Fotoğraf dosyasını piksel dizisine çevir (EXIF yönü uygulanır; çok büyükse küçültülür). */
export async function fileToImg(file: Blob, maxLong = 4096): Promise<Img> {
  let bmp: ImageBitmap | HTMLImageElement;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  } catch {
    bmp = await new Promise<HTMLImageElement>((ok, err) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => err(new Error('Görüntü açılamadı'));
      im.src = URL.createObjectURL(file);
    });
  }
  const w0 = 'naturalWidth' in bmp ? bmp.naturalWidth : bmp.width;
  const h0 = 'naturalHeight' in bmp ? bmp.naturalHeight : bmp.height;
  const k = Math.min(1, maxLong / Math.max(w0, h0));
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  const id = ctx.getImageData(0, 0, w, h);
  if ('close' in bmp) bmp.close();
  return { w, h, d: id.data };
}

export function imgToCanvas(im: Img, c?: HTMLCanvasElement): HTMLCanvasElement {
  const cv = c ?? document.createElement('canvas');
  cv.width = im.w; cv.height = im.h;
  cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(im.d), im.w, im.h), 0, 0);
  return cv;
}

export const canvasBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number) =>
  new Promise<Blob>((ok, err) => c.toBlob((b) => (b ? ok(b) : err(new Error('Dosya üretilemedi'))), type, q));

export async function imgToObjectUrl(im: Img, type = 'image/jpeg', q = 0.9): Promise<string> {
  return URL.createObjectURL(await canvasBlob(imgToCanvas(im), type, q));
}

export interface Point { x: number; y: number }

/** Elle çizilen parsel çokgenini çıktı tuvaline vektör olarak çiz. */
export function drawPolygon(c: HTMLCanvasElement, pts: Point[], st: OverlayStyle) {
  if (pts.length < 2 || st.mode === 'hidden') return;
  const ctx = c.getContext('2d')!;
  const [r, g, b] = st.mode === 'original' ? [255, 255, 255] : st.color;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (pts.length > 2) ctx.closePath();
  if (st.fill > 0 && pts.length > 2) {
    ctx.fillStyle = `rgba(${r},${g},${b},${st.fill})`;
    ctx.fill();
  }
  if (st.glow) {
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = st.width * 3;
  }
  ctx.strokeStyle = `rgb(${r},${g},${b})`;
  ctx.lineWidth = st.width;
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- yapay zekâ (isteğe bağlı, sunucu üzerinden)

export async function aiStatus(): Promise<{ aktif: boolean; sifreli: boolean; model?: string }> {
  try {
    const r = await fetch('/api/drone-ai?durum=1');
    if (!r.ok) return { aktif: false, sifreli: false };
    return await r.json();
  } catch {
    return { aktif: false, sifreli: false };
  }
}

/**
 * Temiz (parsel çizgisi çıkarılmış) görüntüyü yapay zekâya gönderir, sonucu piksel dizisi olarak döner.
 * Görüntü sunucuya gider, sonra model sağlayıcısına (Replicate) iletilir.
 */
export async function aiConvert(im: Img, key: string, onStatus: (s: string) => void, signal?: AbortSignal): Promise<Img> {
  const dataUrl = await new Promise<string>((ok, err) => {
    imgToCanvas(im).toBlob((b) => {
      if (!b) return err(new Error('Görüntü hazırlanamadı'));
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.onerror = () => err(new Error('Görüntü okunamadı'));
      fr.readAsDataURL(b);
    }, 'image/jpeg', 0.88);
  });
  onStatus('Gönderiliyor…');
  const r = await fetch('/api/drone-ai', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-drone-key': key },
    body: JSON.stringify({ image: dataUrl }),
    signal,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Sunucu hatası (${r.status})`);
  const id: string = j.id;
  const t0 = Date.now();
  for (;;) {
    await new Promise((ok) => setTimeout(ok, 2500));
    if (signal?.aborted) throw new Error('İptal edildi');
    const s = await fetch(`/api/drone-ai?id=${encodeURIComponent(id)}`, { headers: { 'x-drone-key': key }, signal });
    const sj = await s.json().catch(() => ({}));
    if (!s.ok) throw new Error(sj.error || 'Durum alınamadı');
    if (sj.status === 'succeeded') break;
    if (sj.status === 'failed' || sj.status === 'canceled') throw new Error(sj.error || 'Yapay zekâ dönüşümü başarısız');
    onStatus(`Yapay zekâ çalışıyor… ${Math.round((Date.now() - t0) / 1000)} sn`);
    if (Date.now() - t0 > 180000) throw new Error('Zaman aşımı');
  }
  onStatus('Sonuç indiriliyor…');
  const img = await fetch(`/api/drone-ai?id=${encodeURIComponent(id)}&img=1`, { headers: { 'x-drone-key': key }, signal });
  if (!img.ok) throw new Error('Sonuç indirilemedi');
  return fileToImg(await img.blob(), 4096);
}
