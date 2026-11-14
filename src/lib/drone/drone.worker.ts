/// <reference lib="webworker" />
// Drone dönüştürücünün ağır işleri: arayüz telefonda donmasın diye ayrı iş parçacığında.
// Durum burada tutulur; büyük görüntüler her adımda gidip gelmez.
import {
  autoCrop,
  colorAt,
  crop,
  detectLineColor,
  dilate,
  droneLook,
  inpaint,
  lineMask,
  obliqueParams,
  overlayMask,
  resize,
  warp,
  warpMask,
  type Img,
  type LookOptions,
  type OverlayStyle,
  type ParcelColor,
  type Rect,
} from './imageOps';

interface State {
  src: Img | null;
  work: Img | null; // kırpılmış + çıktı boyutuna getirilmiş orijinal ("önce")
  mask: Uint8Array | null; // parsel çizgisi (work boyutunda, 0-255)
  clean: Img | null; // çizgi rötuşlanmış temiz görüntü (dönüşüm bunun üzerinde yapılır)
  ai: Img | null; // yapay zekâ çıktısı (varsa, work boyutunda)
  looked: Img | null; // dönüşüm sonucu (bindirme öncesi)
  lookedMask: Uint8Array | null; // eğik bakışta maske de aynı dönüşümle eğilir
  lineSrc: Img | null; // orijinal çizgi renkleri (eğik bakışa göre)
  H: number[] | null;
}

const S: State = { src: null, work: null, mask: null, clean: null, ai: null, looked: null, lookedMask: null, lineSrc: null, H: null };

type Req =
  | { op: 'load'; img: Img }
  | { op: 'autoCrop'; aspect: number | null }
  | { op: 'prepare'; rect: Rect; maxLong: number; minLong: number }
  | { op: 'parcel'; mode: 'auto' | 'pick' | 'none'; x?: number; y?: number; tol: number; color?: ParcelColor | null }
  | { op: 'render'; look: LookOptions; style: OverlayStyle }
  | { op: 'overlay'; style: OverlayStyle }
  | { op: 'aiInput'; maxLong: number }
  | { op: 'aiResult'; img: Img | null };

const post = (id: number, result: unknown, transfer: Transferable[] = []) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, result }, transfer);

const copyOut = (im: Img): [Img, Transferable[]] => {
  const c = { w: im.w, h: im.h, d: new Uint8ClampedArray(im.d) };
  return [c, [c.d.buffer]];
};

function compose(style: OverlayStyle): Img {
  if (!S.looked) throw new Error('Önce dönüştürün');
  if (!S.lookedMask) return S.looked;
  return overlayMask(S.looked, S.lookedMask, S.lineSrc, style);
}

self.onmessage = (ev: MessageEvent<{ id: number; req: Req }>) => {
  const { id, req } = ev.data;
  try {
    switch (req.op) {
      case 'load': {
        S.src = req.img;
        S.work = S.mask = S.clean = S.ai = S.looked = S.lookedMask = S.lineSrc = null;
        const rect = autoCrop(S.src, S.src.w / S.src.h);
        post(id, { rect });
        return;
      }
      case 'autoCrop': {
        if (!S.src) throw new Error('Görüntü yok');
        post(id, { rect: autoCrop(S.src, req.aspect) });
        return;
      }
      case 'prepare': {
        if (!S.src) throw new Error('Görüntü yok');
        const c = crop(S.src, req.rect);
        // Çıktı boyutu: kırpılan bölge en az orijinal uzun kenara büyütülür (oran aynen korunur),
        // telefon belleği için üst sınır var.
        const long = Math.max(c.w, c.h);
        const target = Math.min(req.maxLong, Math.max(long, req.minLong));
        const k = target / long;
        S.work = Math.abs(k - 1) < 0.01 ? c : resize(c, c.w * k, c.h * k);
        S.mask = null; S.clean = S.work; S.ai = null; S.looked = null; S.lookedMask = null;
        const [out, tr] = copyOut(S.work);
        post(id, { img: out }, tr);
        return;
      }
      case 'parcel': {
        if (!S.work) throw new Error('Önce kırpın');
        S.ai = null; S.looked = null;
        if (req.mode === 'none') {
          S.mask = null; S.clean = S.work;
          post(id, { found: false, mask: null, color: null });
          return;
        }
        let color: ParcelColor | null = req.color ?? null;
        if (!color) color = req.mode === 'pick' && req.x != null && req.y != null ? colorAt(S.work, req.x, req.y) : detectLineColor(S.work);
        if (!color || (color.s < 0.2 && req.mode !== 'pick')) {
          S.mask = null; S.clean = S.work;
          post(id, { found: false, mask: null, color: null });
          return;
        }
        const m = lineMask(S.work, color, req.tol);
        let px = 0;
        for (let i = 0; i < m.length; i++) if (m[i]) px++;
        if (px < 30) {
          S.mask = null; S.clean = S.work;
          post(id, { found: false, mask: null, color });
          return;
        }
        // kenar yumuşatma pikselleri de katmana girsin: 1-2 px genişlet
        const r = Math.max(1, Math.round(Math.max(S.work.w, S.work.h) / 1600));
        S.mask = dilate(m, S.work.w, S.work.h, r);
        S.clean = inpaint(S.work, dilate(m, S.work.w, S.work.h, r + 1));
        const mk = new Uint8Array(S.mask);
        post(id, { found: true, mask: mk, color, pixels: px }, [mk.buffer]);
        return;
      }
      case 'render': {
        if (!S.work || !S.clean) throw new Error('Önce kırpın');
        const base = S.ai ?? S.clean;
        const look = S.ai ? { ...req.look, enhance: req.look.enhance * 0.35, drone: req.look.drone * 0.4 } : req.look;
        let looked = droneLook(base, look);
        let m = S.mask, line: Img | null = S.mask ? S.work : null;
        S.H = null;
        if (req.look.oblique > 0.01) {
          const H = obliqueParams(looked.w, looked.h, req.look.oblique);
          looked = warp(looked, H);
          if (m) { m = warpMask(m, looked.w, looked.h, H); line = warp(S.work, H); }
          S.H = H;
        }
        S.looked = looked; S.lookedMask = m; S.lineSrc = line;
        const [out, tr] = copyOut(compose(req.style));
        post(id, { img: out, H: S.H }, tr);
        return;
      }
      case 'overlay': {
        const [out, tr] = copyOut(compose(req.style));
        post(id, { img: out }, tr);
        return;
      }
      case 'aiInput': {
        if (!S.clean) throw new Error('Önce kırpın');
        const c = S.clean, long = Math.max(c.w, c.h);
        const im = long > req.maxLong ? resize(c, (c.w * req.maxLong) / long, (c.h * req.maxLong) / long) : c;
        const [out, tr] = copyOut(im);
        post(id, { img: out }, tr);
        return;
      }
      case 'aiResult': {
        if (!S.work) throw new Error('Önce kırpın');
        // Yapay zekâ çıktısı tam olarak aynı boyuta getirilir → parsel katmanı piksel piksel oturur.
        S.ai = req.img ? resize(req.img, S.work.w, S.work.h) : null;
        post(id, { ok: true });
        return;
      }
    }
  } catch (e) {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
