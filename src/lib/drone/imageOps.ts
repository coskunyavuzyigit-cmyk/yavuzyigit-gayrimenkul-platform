// Uydu görüntüsü → drone fotoğrafı: tarayıcıda çalışan saf görüntü işlemleri (bağımlılık yok).
// Hepsi RGBA piksel dizisi üzerinde çalışır; Web Worker içinden çağrılır, arayüzü dondurmaz.
//
// İlham alınan açık kaynak yöntemler:
//  - Pus giderme: "Dark Channel Prior" (He, Sun, Tang 2009; OpenCV/ImageMagick uygulamaları)
//  - Rötuş (inpainting): soğan kabuğu doldurma (OpenCV cv::inpaint Telea yönteminin sade hâli)
//  - Yerel kontrast: büyük yarıçaplı keskinleştirme (darktable "local contrast", GIMP "unsharp mask")
//  - Arayüz bulma: integral görüntü ile en büyük temiz dikdörtgen araması
//  - Eğik bakış: 4 nokta homografi (OpenCV getPerspectiveTransform/warpPerspective)

export interface Img {
  w: number;
  h: number;
  d: Uint8ClampedArray; // RGBA
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const newImg = (w: number, h: number): Img => ({ w, h, d: new Uint8ClampedArray(w * h * 4) });
export const cloneImg = (im: Img): Img => ({ w: im.w, h: im.h, d: new Uint8ClampedArray(im.d) });

// ---------------------------------------------------------------- temel yardımcılar

/** Kutu bulanıklığı (ayrılabilir, kayan toplam) — tek kanallı Float32 dizi. */
export function boxBlur1(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return new Float32Array(src);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[o + Math.min(w - 1, Math.max(0, i))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / n;
      s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, i)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** Üç geçişli kutu bulanıklığı ≈ Gauss. */
export function gauss1(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const k = Math.max(1, Math.round(r / 1.7));
  return boxBlur1(boxBlur1(boxBlur1(src, w, h, k), w, h, k), w, h, k);
}

/** Minimum süzgeci (karanlık kanal için), ayrılabilir. */
function minFilter(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      let m = 1e9;
      const a = Math.max(0, x - r), b = Math.min(w - 1, x + r);
      for (let i = a; i <= b; i++) if (src[o + i] < m) m = src[o + i];
      tmp[o + x] = m;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let m = 1e9;
      const a = Math.max(0, y - r), b = Math.min(h - 1, y + r);
      for (let i = a; i <= b; i++) if (tmp[i * w + x] < m) m = tmp[i * w + x];
      out[y * w + x] = m;
    }
  }
  return out;
}

/** Çift doğrusal örnekleme ile yeniden boyutlandırma (küçültmede önce kutu ortalaması). */
export function resize(im: Img, W: number, H: number): Img {
  W = Math.max(1, Math.round(W));
  H = Math.max(1, Math.round(H));
  let src = im;
  // Çok küçültmede yarıya indirerek git (örtüşmeyi azaltır)
  while (src.w / W >= 2 && src.h / H >= 2) src = halve(src);
  const out = newImg(W, H);
  const sx = src.w / W, sy = src.h / H;
  const s = src.d, o = out.d;
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, (y + 0.5) * sy - 0.5);
    const y0 = Math.min(src.h - 1, Math.floor(fy)), y1 = Math.min(src.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, (x + 0.5) * sx - 0.5);
      const x0 = Math.min(src.w - 1, Math.floor(fx)), x1 = Math.min(src.w - 1, x0 + 1), tx = fx - x0;
      const a = (y0 * src.w + x0) * 4, b = (y0 * src.w + x1) * 4, c = (y1 * src.w + x0) * 4, d = (y1 * src.w + x1) * 4;
      const p = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) {
        o[p + k] = (s[a + k] * (1 - tx) + s[b + k] * tx) * (1 - ty) + (s[c + k] * (1 - tx) + s[d + k] * tx) * ty;
      }
    }
  }
  return out;
}

function halve(im: Img): Img {
  const W = Math.max(1, im.w >> 1), H = Math.max(1, im.h >> 1);
  const out = newImg(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = (y * W + x) * 4;
    const a = (2 * y * im.w + 2 * x) * 4, b = a + 4, c = a + im.w * 4, d = c + 4;
    for (let k = 0; k < 4; k++) out.d[p + k] = (im.d[a + k] + im.d[b + k] + im.d[c + k] + im.d[d + k]) / 4;
  }
  return out;
}

export function crop(im: Img, r: Rect): Img {
  const x0 = Math.max(0, Math.round(r.x)), y0 = Math.max(0, Math.round(r.y));
  const W = Math.min(im.w - x0, Math.round(r.w)), H = Math.min(im.h - y0, Math.round(r.h));
  const out = newImg(W, H);
  for (let y = 0; y < H; y++) out.d.set(im.d.subarray(((y0 + y) * im.w + x0) * 4, ((y0 + y) * im.w + x0 + W) * 4), y * W * 4);
  return out;
}

const rgb2hsv = (r: number, g: number, b: number): [number, number, number] => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, mx === 0 ? 0 : d / mx, mx / 255];
};

// ---------------------------------------------------------------- 1) Google Earth arayüzünü bulma

/**
 * Arayüz maskesi: ekran görüntüsündeki araç çubukları, düğmeler, pusula, logo ve yazılar.
 * Arayüz pikselleri: tamamen düz (yerel değişim ~0) ve renksiz/çok açık/çok koyu, ya da
 * düz zemin üzerinde keskin beyaz/siyah yazı. Uydu dokusu hiçbir zaman piksel piksel düz değildir.
 */
export function uiMask(im: Img, gridLong: number): { m: Uint8Array; w: number; h: number } {
  // Orta çözünürlükte hesapla (uzun kenar ≈900 px), sonra ızgaraya indir.
  const ws = Math.min(1, 900 / Math.max(im.w, im.h));
  const work = ws < 1 ? resize(im, im.w * ws, im.h * ws) : im;
  const w = work.w, h = work.h, d = work.d;
  const scale = gridLong / Math.max(w, h);
  const lum = new Float32Array(w * h);
  const sat = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat[i] = mx - mn;
  }
  // yerel varyans (3x3)
  const mean = boxBlur1(lum, w, h, 2);
  const sq = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) sq[i] = lum[i] * lum[i];
  const meanSq = boxBlur1(sq, w, h, 2);
  const flat = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const v = meanSq[i] - mean[i] * mean[i];
    const L = lum[i];
    // tamamen düz + renksiz → panel/çubuk/düğme zemini
    if (v < 1.2 && sat[i] < 22 && (L > 200 || L < 70)) flat[i] = 1;
  }
  // Yazı/ikon: düz piksellerin hemen yanındaki keskin pikseller (genişlet)
  const near = boxBlur1(Float32Array.from(flat), w, h, 3);
  const m0 = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (flat[i]) m0[i] = 1;
    else if (near[i] > 0.35 && (sat[i] < 30 || lum[i] > 225 || lum[i] < 40)) m0[i] = 1;
  }
  // Izgaraya indir (her hücre: arayüz oranı)
  const gw = Math.max(8, Math.round(w * scale)), gh = Math.max(8, Math.round(h * scale));
  const acc = new Float32Array(gw * gh), cnt = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.floor((y * gh) / h));
    for (let x = 0; x < w; x++) {
      const gi = gy * gw + Math.min(gw - 1, Math.floor((x * gw) / w));
      acc[gi] += m0[y * w + x];
      cnt[gi]++;
    }
  }
  const m = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) m[i] = acc[i] / cnt[i] > 0.18 ? 1 : 0;
  // tek başına küçük lekeleri at (beyaz çatılar, düz deniz parçaları): 3x3 komşulukta en az 3 hücre
  const m2 = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!m[y * gw + x]) continue;
    let n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = x + i, yy = y + j;
      if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) n += m[yy * gw + xx];
    }
    if (n >= 3) m2[y * gw + x] = 1;
  }
  // Google Earth arayüzü hep kenarlardadır (çubuklar, yüzen düğmeler, pusula, logo, tarih yazısı).
  // Kenar bandına (%12) değmeyen parçalar haritanın kendisidir (düz çatı, sakin deniz) → yok say.
  const lab = new Int32Array(gw * gh).fill(-1);
  const bx = Math.ceil(gw * 0.12), by = Math.ceil(gh * 0.12);
  const stack: number[] = [];
  for (let s = 0; s < gw * gh; s++) {
    if (!m2[s] || lab[s] >= 0) continue;
    const comp: number[] = [];
    let edge = false;
    stack.push(s); lab[s] = s;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      const x = i % gw, y = (i / gw) | 0;
      if (x < bx || y < by || x >= gw - bx || y >= gh - by) edge = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
        const j = yy * gw + xx;
        if (m2[j] && lab[j] < 0) { lab[j] = s; stack.push(j); }
      }
    }
    if (!edge) for (const i of comp) m2[i] = 0;
  }
  return { m: m2, w: gw, h: gh };
}

/** Telefon ekran görüntüsünde üstteki durum çubuğu ve alttaki gezinme çizgisi (harita üstünde, düz değil). */
function phoneBars(im: Img): { top: number; bottom: number } {
  const ratio = im.h / im.w;
  if (ratio < 1.6) return { top: 0, bottom: 0 }; // dikey telefon ekranı değil
  return { top: Math.round(im.h * 0.045), bottom: Math.round(im.h * 0.02) };
}

/**
 * Otomatik kırpma: arayüzden arınmış en büyük dikdörtgen.
 * aspect verilirse (genişlik/yükseklik) oran kilitli arama; yoksa kenar kırpma.
 */
export function autoCrop(im: Img, aspect: number | null): Rect {
  const { m, w: gw, h: gh } = uiMask(im, 180);
  const pb = phoneBars(im);
  const topCut = Math.ceil((pb.top / im.h) * gh), botCut = Math.ceil((pb.bottom / im.h) * gh);
  for (let y = 0; y < gh; y++) if (y < topCut || y >= gh - botCut) for (let x = 0; x < gw; x++) m[y * gw + x] = 1;

  // integral görüntü
  const I = new Float64Array((gw + 1) * (gh + 1));
  for (let y = 0; y < gh; y++) {
    let row = 0;
    for (let x = 0; x < gw; x++) {
      row += m[y * gw + x];
      I[(y + 1) * (gw + 1) + x + 1] = I[y * (gw + 1) + x + 1] + row;
    }
  }
  const sum = (x: number, y: number, w: number, h: number) =>
    I[(y + h) * (gw + 1) + x + w] - I[y * (gw + 1) + x + w] - I[(y + h) * (gw + 1) + x] + I[y * (gw + 1) + x];

  const toImg = (x: number, y: number, w: number, h: number): Rect => {
    const sx = im.w / gw, sy = im.h / gh;
    // hücre sınırında arayüz kalmasın diye içe doğru yarım hücre pay
    const r = { x: (x + 0.5) * sx, y: (y + 0.5) * sy, w: (w - 1) * sx, h: (h - 1) * sy };
    if (w >= gw) { r.x = 0; r.w = im.w; }
    if (h >= gh) { r.y = 0; r.h = im.h; }
    return r;
  };

  // Oran kilitliyken: arayüzsüz, o orandaki en büyük dikdörtgen (merkeze en yakın konum).
  const cellAspect = (im.w / gw) / (im.h / gh); // bir hücrenin en/boy oranı (≈1)
  const search = (a: number): { r: [number, number, number, number]; area: number } | null => {
    const ga = a / cellAspect; // ızgara biriminde en/boy
    for (let s = 1; s >= 0.3; s -= 0.02) {
      let w = Math.min(gw, Math.round(gw * s)), h = Math.round(w / ga);
      if (h > gh) { h = Math.min(gh, Math.round(gh * s)); w = Math.round(h * ga); }
      if (w < 4 || h < 4 || w > gw || h > gh) continue;
      const tol = Math.min(3, Math.floor(w * h * 0.002)); // yalnız tek tük gürültü hücresine izin
      let best: [number, number] | null = null, bestD = 1e9;
      for (let y = 0; y + h <= gh; y++) for (let x = 0; x + w <= gw; x++) {
        if (sum(x, y, w, h) <= tol) {
          const dc = Math.hypot(x + w / 2 - gw / 2, y + h / 2 - gh / 2);
          if (dc < bestD) { bestD = dc; best = [x, y]; }
        }
      }
      if (best) return { r: [best[0], best[1], w, h], area: w * h };
    }
    return null;
  };

  if (aspect) {
    const b = search(aspect);
    return fitAspect(b ? toImg(...b.r) : { x: 0, y: 0, w: im.w, h: im.h }, aspect, im);
  }

  // Serbest: önce kenarları, arayüz oranı en yüksek olandan başlayarak içeri çek …
  let x0 = 0, y0 = 0, x1 = gw, y1 = gh;
  for (let guard = 0; guard < gw + gh; guard++) {
    const w = x1 - x0, h = y1 - y0;
    if (w < gw * 0.3 || h < gh * 0.3) break;
    const t = sum(x0, y0, w, 1) / w, b = sum(x0, y1 - 1, w, 1) / w;
    const l = sum(x0, y0, 1, h) / h, r = sum(x1 - 1, y0, 1, h) / h;
    const mx = Math.max(t, b, l, r);
    if (mx <= 0.02) break;
    if (mx === t) y0++; else if (mx === b) y1--; else if (mx === l) x0++; else x1--;
  }
  const gwR = x1 - x0, ghR = y1 - y0;
  if (sum(x0, y0, gwR, ghR) <= 3) return toImg(x0, y0, gwR, ghR);
  // … içeride hâlâ yüzen düğme/pusula kaldıysa birçok oranı dene, en geniş temiz alanı al.
  const ga0 = (gwR / ghR) * cellAspect;
  let best: { r: [number, number, number, number]; area: number } | null = null;
  for (const k of [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.2]) {
    const c = search(ga0 * k);
    if (c && (!best || c.area > best.area)) best = c;
  }
  return best ? toImg(...best.r) : toImg(x0, y0, gwR, ghR);
}

/** Dikdörtgeni verilen orana, merkezini koruyarak içe sığdır. */
export function fitAspect(r: Rect, aspect: number, im: Img): Rect {
  let w = r.w, h = r.h;
  if (w / h > aspect) w = h * aspect; else h = w / aspect;
  const x = Math.max(0, Math.min(im.w - w, r.x + (r.w - w) / 2));
  const y = Math.max(0, Math.min(im.h - h, r.y + (r.h - h) / 2));
  return { x, y, w, h };
}

// ---------------------------------------------------------------- 2) Parsel sınırını ayrı katmana alma

export interface ParcelColor {
  h: number; // 0-360
  s: number;
  v: number;
}

/** Görüntüdeki baskın "çizim rengi"ni bul (TKGM kırmızısı, KML sarısı, camgöbeği…). Yoksa null. */
export function detectLineColor(im: Img): ParcelColor | null {
  const bins = new Float64Array(24);
  const sums: [number, number, number][] = Array.from({ length: 24 }, () => [0, 0, 0]);
  const step = Math.max(1, Math.floor(Math.sqrt((im.w * im.h) / 400000)));
  let total = 0;
  for (let y = 0; y < im.h; y += step) for (let x = 0; x < im.w; x += step) {
    const p = (y * im.w + x) * 4;
    const [h, s, v] = rgb2hsv(im.d[p], im.d[p + 1], im.d[p + 2]);
    total++;
    if (s < 0.6 || v < 0.45) continue;
    const b = Math.floor(h / 15) % 24;
    bins[b]++;
    sums[b][0] += h; sums[b][1] += s; sums[b][2] += v;
  }
  let bi = 0;
  for (let i = 1; i < 24; i++) if (bins[i] + bins[(i + 23) % 24] * 0.5 > bins[bi] + bins[(bi + 23) % 24] * 0.5) bi = i;
  // doğal yüzeylerde bu kadar doygun renk nadirdir; en az %0.05 piksel ve en çok %12 (tarla değil çizgi)
  const frac = bins[bi] / total;
  if (frac < 0.0005 || frac > 0.12) return null;
  return { h: sums[bi][0] / bins[bi], s: sums[bi][1] / bins[bi], v: sums[bi][2] / bins[bi] };
}

export function colorAt(im: Img, x: number, y: number): ParcelColor {
  // dokunulan yerin çevresindeki en doygun pikseli al (parmakla tam çizgiye denk gelmek zor)
  let best: ParcelColor = { h: 0, s: 0, v: 0 }, bs = -1;
  const R = Math.max(4, Math.round(Math.max(im.w, im.h) / 150));
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const xx = Math.round(x + i), yy = Math.round(y + j);
    if (xx < 0 || yy < 0 || xx >= im.w || yy >= im.h) continue;
    const p = (yy * im.w + xx) * 4;
    const c = rgb2hsv(im.d[p], im.d[p + 1], im.d[p + 2]);
    const sc = c[1] * c[2];
    if (sc > bs) { bs = sc; best = { h: c[0], s: c[1], v: c[2] }; }
  }
  return best;
}

/** Renge göre parsel maskesi (0-255, kenar yumuşatmalı). tol: 0-1 */
export function lineMask(im: Img, c: ParcelColor, tol: number): Uint8Array {
  const n = im.w * im.h;
  const m = new Float32Array(n);
  const dh = 10 + tol * 30, ds = 0.25 + tol * 0.35, dv = 0.3 + tol * 0.35;
  for (let i = 0; i < n; i++) {
    const [h, s, v] = rgb2hsv(im.d[i * 4], im.d[i * 4 + 1], im.d[i * 4 + 2]);
    let hd = Math.abs(h - c.h);
    if (hd > 180) hd = 360 - hd;
    if (c.s < 0.2) { // beyaz/siyah çizgi: ton yerine parlaklık
      if (s < 0.2 && Math.abs(v - c.v) < 0.08 + tol * 0.1) m[i] = 1;
      continue;
    }
    if (hd < dh && s > c.s - ds && v > c.v - dv) m[i] = 1 - Math.max(0, (hd - dh * 0.6) / (dh * 0.4));
  }
  // küçük gürültü lekelerini temizle: 5x5 çevrede yeterli çizgi yoksa sil
  const dens = boxBlur1(m, im.w, im.h, 2);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (m[i] > 0 && dens[i] > 0.12) out[i] = Math.round(m[i] * 255);
  return keepThin(out, im.w, im.h);
}

/**
 * Parsel sınırı incedir; aynı renkteki kırmızı çatı ya da tabela ise dolu bir bloktur.
 * Her bağlı parçada "kalın çekirdek" oranına bakılır (aşındırmaya dayanan pikseller) ve bloklar atılır.
 */
function keepThin(m: Uint8Array, w: number, h: number): Uint8Array {
  const r = Math.max(2, Math.round(Math.max(w, h) / 500)); // tipik çizgi kalınlığının biraz üstü
  const f = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) f[i] = m[i] ? 1 : 0;
  const full = boxBlur1(f, w, h, r); // çevresi tamamen dolu = kalın bölge
  const lab = new Int32Array(w * h).fill(-1);
  const out = new Uint8Array(m);
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || lab[s] >= 0) continue;
    const comp: number[] = [];
    let core = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack.push(s); lab[s] = s;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      if (full[i] > 0.97) core++;
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (m[j] && lab[j] < 0) { lab[j] = s; stack.push(j); }
      }
    }
    const span = Math.max(x1 - x0, y1 - y0);
    const blob = core / comp.length > 0.25; // içi dolu
    const tiny = span < Math.max(w, h) * 0.02 && comp.length < 400; // tek başına küçük leke
    if (blob || tiny) for (const i of comp) out[i] = 0;
  }
  return out;
}

/** Maskeyi r piksel genişlet (kenar yumuşatması/antialias pikselleri de katmana girsin). */
export function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const f = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) f[i] = m[i] > 20 ? 1 : 0;
  const b = boxBlur1(f, w, h, r);
  const out = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = b[i] > 0.01 ? 255 : 0;
  return out;
}

/**
 * Rötuş: maskeli pikselleri çevredeki gerçek piksellerden içe doğru doldur (soğan kabuğu).
 * İnce çizgiler için hızlı ve iz bırakmaz; ardından doldurulan bölge hafifçe yumuşatılır.
 */
export function inpaint(im: Img, mask: Uint8Array): Img {
  const { w, h } = im;
  const out = cloneImg(im);
  const d = out.d;
  const known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = mask[i] ? 0 : 1;
  let front: number[] = [];
  for (let i = 0; i < w * h; i++) if (!known[i]) front.push(i);
  const nb = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  for (let pass = 0; pass < 400 && front.length; pass++) {
    const fill: [number, number, number, number][] = [];
    const rest: number[] = [];
    for (const i of front) {
      const x = i % w;
      let r = 0, g = 0, b = 0, c = 0;
      for (let k = 0; k < 8; k++) {
        const j = i + nb[k];
        if (j < 0 || j >= w * h) continue;
        const jx = j % w;
        if (Math.abs(jx - x) > 1) continue;
        if (known[j]) {
          const wt = k < 4 ? 1 : 0.7;
          r += d[j * 4] * wt; g += d[j * 4 + 1] * wt; b += d[j * 4 + 2] * wt; c += wt;
        }
      }
      if (c > 0) fill.push([i, r / c, g / c, b / c]); else rest.push(i);
    }
    for (const [i, r, g, b] of fill) { d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; known[i] = 1; }
    front = rest;
  }
  // doldurulan bölgeyi doku ile kaynaştır: 2 tur yerel ortalama yalnız maske içinde
  for (let t = 0; t < 2; t++) {
    const src = new Uint8ClampedArray(d);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      for (let k = 0; k < 3; k++) {
        let s = 0;
        for (let j = -1; j <= 1; j++) for (let q = -1; q <= 1; q++) s += src[((y + j) * w + x + q) * 4 + k];
        d[i * 4 + k] = s / 9;
      }
    }
  }
  return out;
}

/** Maskeyi yeni boyuta ölçekle (çift doğrusal → yumuşak kenar). */
export function resizeMask(m: Uint8Array, w: number, h: number, W: number, H: number): Uint8Array {
  const tmp: Img = { w, h, d: new Uint8ClampedArray(w * h * 4) };
  for (let i = 0; i < w * h; i++) tmp.d[i * 4] = m[i];
  const r = resize(tmp, W, H);
  const out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) out[i] = r.d[i * 4];
  return out;
}

// ---------------------------------------------------------------- 3) Görüntü iyileştirme + drone görünümü

export interface LookOptions {
  enhance: number; // 0-1: pus giderme, otomatik seviye, netlik
  drone: number; // 0-1: renk/ışık karakteri
  warmth: number; // -1..1
  oblique: number; // 0-1: eğik drone açısı (0 = dik bakış, coğrafya birebir)
  grain: number; // 0-1
}

/** Pus giderme (Dark Channel Prior), düşük çözünürlükte iletim haritası. */
function dehaze(f: Float32Array[], w: number, h: number, strength: number) {
  if (strength <= 0) return;
  const sc = Math.min(1, 400 / Math.max(w, h));
  const sw = Math.max(8, Math.round(w * sc)), sh = Math.max(8, Math.round(h * sc));
  const dark = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const i = Math.min(h - 1, Math.floor(y / sc)) * w + Math.min(w - 1, Math.floor(x / sc));
    dark[y * sw + x] = Math.min(f[0][i], f[1][i], f[2][i]);
  }
  const dc = minFilter(dark, sw, sh, Math.max(2, Math.round(sw / 60)));
  // atmosfer ışığı: karanlık kanalın en parlak %0.1'i
  const sorted = Float32Array.from(dc).sort();
  const thr = sorted[Math.floor(sorted.length * 0.999)];
  let A = 0, c = 0;
  for (let i = 0; i < dc.length; i++) if (dc[i] >= thr) { A += dark[i]; c++; }
  A = Math.max(0.6, Math.min(1, A / Math.max(1, c)));
  const omega = 0.4 * strength; // uydu görüntüsünde aşırı pus giderme renkleri bozar
  const t = new Float32Array(sw * sh);
  for (let i = 0; i < t.length; i++) t[i] = 1 - omega * (dc[i] / A);
  const ts = gauss1(t, sw, sh, Math.max(2, Math.round(sw / 40)));
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, y * sc);
    const y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1, x * sc);
      const x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const tv = (ts[y0 * sw + x0] * (1 - tx) + ts[y0 * sw + x1] * tx) * (1 - ty) + (ts[y1 * sw + x0] * (1 - tx) + ts[y1 * sw + x1] * tx) * ty;
      const tt = Math.max(0.45, tv);
      const i = y * w + x;
      for (let k = 0; k < 3; k++) f[k][i] = (f[k][i] - A) / tt + A;
    }
  }
}

/** Kanal başına %0.5 kırpmalı otomatik seviye + gri dünya beyaz dengesi karışımı. */
function autoLevels(f: Float32Array[], n: number, strength: number) {
  if (strength <= 0) return;
  const lo: number[] = [], hi: number[] = [], mean: number[] = [];
  for (let k = 0; k < 3; k++) {
    const hist = new Uint32Array(1024);
    let s = 0;
    for (let i = 0; i < n; i++) { const v = Math.max(0, Math.min(1, f[k][i])); hist[Math.round(v * 1023)]++; s += v; }
    mean.push(s / n);
    let acc = 0, a = 0, b = 1023;
    for (let i = 0; i < 1024; i++) { acc += hist[i]; if (acc > n * 0.002) { a = i; break; } }
    acc = 0;
    for (let i = 1023; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.002) { b = i; break; } }
    lo.push(a / 1023); hi.push(Math.max(a / 1023 + 0.2, b / 1023));
  }
  // kanalları ortak bir aralığa çek (renk kaymasını azaltır ama doğal tonu da korur)
  const gm = (mean[0] + mean[1] + mean[2]) / 3;
  for (let k = 0; k < 3; k++) {
    const wb = 1 + (gm / Math.max(0.05, mean[k]) - 1) * 0.35; // hafif gri dünya
    const a = lo[k], b = hi[k];
    for (let i = 0; i < n; i++) {
      const v = ((f[k][i] - a) / (b - a)) * wb;
      f[k][i] = f[k][i] + (v - f[k][i]) * strength;
    }
  }
}

/** Parlaklık kanalında keskinleştirme (yerel kontrast ya da ince netlik). */
function unsharpLum(f: Float32Array[], w: number, h: number, radius: number, amount: number, threshold = 0) {
  if (amount <= 0) return;
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = 0.299 * f[0][i] + 0.587 * f[1][i] + 0.114 * f[2][i];
  const B = gauss1(L, w, h, radius);
  for (let i = 0; i < n; i++) {
    let dlt = L[i] - B[i];
    if (Math.abs(dlt) < threshold) dlt = 0;
    const add = dlt * amount;
    f[0][i] += add; f[1][i] += add; f[2][i] += add;
  }
}

/** Kenar koruyan hafif gürültü azaltma (JPEG blok/uydu sıkıştırma izleri). */
function denoise(f: Float32Array[], w: number, h: number, strength: number) {
  if (strength <= 0) return;
  for (let k = 0; k < 3; k++) {
    const b = gauss1(f[k], w, h, 1.5);
    for (let i = 0; i < w * h; i++) {
      const dlt = Math.abs(f[k][i] - b[i]);
      const wt = strength * Math.max(0, 1 - dlt / 0.04); // düz bölgelerde yumuşat, kenarı koru
      f[k][i] += (b[i] - f[k][i]) * wt;
    }
  }
}

/** Drone fotoğrafı karakteri: S eğrisi, bitki/su canlılığı, güneş ışığı, sıcak ton, vinyet. */
function droneGrade(f: Float32Array[], w: number, h: number, o: LookOptions) {
  const a = o.drone;
  if (a <= 0 && o.warmth === 0) return;
  // güneş: sol üstten gelen yumuşak ışık (uydu görüntüsü düz ve yönsüz görünür)
  const sunX = -0.6, sunY = -0.8;
  const warm = o.warmth * 0.06 + a * 0.025;
  for (let y = 0; y < h; y++) {
    const ny = (y / h) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const nx = (x / w) * 2 - 1;
      const i = y * w + x;
      let r = f[0][i], g = f[1][i], b = f[2][i];
      // ton eğrisi (yumuşak S + gölgeleri az kaldır)
      const L = 0.299 * r + 0.587 * g + 0.114 * b;
      const Lc = Math.max(0, Math.min(1, L));
      // yumuşak S: orta tonlarda kontrast, gölgeler kaldırılır, açık tonlar sıkıştırılır (patlamasın)
      let s = Lc + a * 0.12 * (Lc - 0.5) * (1 - Math.abs(2 * Lc - 1)) * 2 + a * 0.08 * (1 - Lc) * (1 - Lc) * Lc * 4;
      if (s > 0.8) s = 0.8 + (s - 0.8) * (1 - 0.5 * a);
      const ratio = L > 1e-4 ? s / L : 1;
      r *= ratio; g *= ratio; b *= ratio;
      // seçici doygunluk: yeşil (bitki) ve mavi (deniz/gök) canlı, diğerleri hafif
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx - mn;
      const isGreen = g >= r && g >= b ? 1 : 0;
      const isBlue = b >= r && b >= g ? 1 : 0;
      const vib = a * (0.1 + 0.16 * isGreen + 0.08 * isBlue) * (1 - Math.min(1, sat * 2)); // canlılık: soluk renklere daha çok
      const Lm = 0.299 * r + 0.587 * g + 0.114 * b;
      r = Lm + (r - Lm) * (1 + vib); g = Lm + (g - Lm) * (1 + vib); b = Lm + (b - Lm) * (1 + vib);
      // güneş ışığı yönü + sıcaklık
      const sun = (nx * sunX + ny * sunY) * 0.5; // -0.5..0.5
      const light = 1 + a * 0.05 * sun;
      r = r * light * (1 + warm); g = g * light * (1 + warm * 0.35); b = b * light * (1 - warm * 0.8);
      // vinyet (lens hissi)
      const rr = nx * nx + ny * ny;
      const vig = 1 - a * 0.10 * Math.max(0, rr - 0.35);
      f[0][i] = r * vig; f[1][i] = g * vig; f[2][i] = b * vig;
    }
  }
}

/** Eğik bakış için atmosfer: üst (uzak) bölümde hafif pus ve kontrast düşüşü. */
function aerialHaze(f: Float32Array[], w: number, h: number, amount: number) {
  if (amount <= 0) return;
  const haze = [0.78, 0.84, 0.9];
  for (let y = 0; y < h; y++) {
    const t = Math.pow(1 - y / h, 2.2) * amount * 0.35;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      for (let k = 0; k < 3; k++) f[k][i] = f[k][i] * (1 - t) + haze[k] * t;
    }
  }
}

function toFloat(im: Img): Float32Array[] {
  const n = im.w * im.h;
  const f = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) { f[0][i] = im.d[i * 4] / 255; f[1][i] = im.d[i * 4 + 1] / 255; f[2][i] = im.d[i * 4 + 2] / 255; }
  return f;
}

function fromFloat(f: Float32Array[], w: number, h: number, grain: number, seed = 7): Img {
  const out = newImg(w, h);
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < w * h; i++) {
    const g = grain > 0 ? (rnd() + rnd() - 1) * grain * 0.018 : 0;
    out.d[i * 4] = (f[0][i] + g) * 255;
    out.d[i * 4 + 1] = (f[1][i] + g) * 255;
    out.d[i * 4 + 2] = (f[2][i] + g) * 255;
    out.d[i * 4 + 3] = 255;
  }
  return out;
}

/** İyileştirme + drone görünümü. Geometriye dokunmaz (eğik bakış ayrı adımdır). */
export function droneLook(im: Img, o: LookOptions): Img {
  const { w, h } = im;
  const f = toFloat(im);
  const e = o.enhance;
  denoise(f, w, h, e * 0.6);
  dehaze(f, w, h, e);
  autoLevels(f, w * h, e * 0.6);
  unsharpLum(f, w, h, Math.max(8, Math.round(Math.max(w, h) / 70)), e * 0.25 + o.drone * 0.1); // yerel kontrast
  droneGrade(f, w, h, o);
  aerialHaze(f, w, h, o.oblique);
  unsharpLum(f, w, h, 1.2, e * 0.7, 0.006); // ince netlik (gürültüyü büyütmeden)
  return fromFloat(f, w, h, o.grain);
}

// ---------------------------------------------------------------- 4) Eğik drone açısı (homografi)

/** 4 kaynak → 4 hedef nokta için 3x3 homografi (hedef→kaynak ters eşleme döner). */
function homography(src: number[][], dst: number[][]): number[] {
  // dst → src eşlemesi: A h = b
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  // Gauss eleme
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = A[r][c] / A[c][c];
      for (let q = c; q < 8; q++) A[r][q] -= k * A[c][q];
      b[r] -= k * b[c];
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}

/**
 * Eğik bakış: görüntünün üst kenarı daralır (uzakta), alt kenar yakında — drone kamerası öne eğik.
 * Sonra kenarlardaki boşluk kalmasın diye aynı oranda içeriden kırpılıp eski boyuta getirilir.
 * Aynı dönüşüm parsel maskesine de uygulanır → çizgi yerinden kaymaz.
 */
export function obliqueParams(w: number, h: number, amount: number) {
  const k = amount * 0.22; // üst kenarın her yandan daralma oranı
  const src = [[0, 0], [w, 0], [w, h], [0, h]];
  // hedefte üst kenar daralmış yamuk; sonra yamuğun içindeki en büyük dikdörtgeni eski boyuta büyüt
  const top = k * w;
  const dstTrap = [[top, h * k * 0.6], [w - top, h * k * 0.6], [w, h], [0, h]];
  // yamuğun içindeki dikdörtgen: x ∈ [top, w-top], y ∈ [h*k*0.6, h] → oranı koru
  const rx0 = top, rx1 = w - top, ry0 = h * k * 0.6, ry1 = h;
  let rw = rx1 - rx0, rh = ry1 - ry0;
  if (rw / rh > w / h) rw = rh * (w / h); else rh = rw / (w / h);
  const cx = w / 2, cy = (ry0 + ry1) / 2 + (ry1 - ry0 - rh) / 2;
  const rect = { x: cx - rw / 2, y: cy - rh / 2, w: rw, h: rh };
  // nihai hedef: rect → [0,w]x[0,h] ölçekle
  const sx = w / rect.w, sy = h / rect.h;
  const dst = dstTrap.map(([x, y]) => [(x - rect.x) * sx, (y - rect.y) * sy]);
  return homography(src, dst);
}

export function warp(im: Img, H: number[]): Img {
  const { w, h } = im;
  const out = newImg(w, h);
  const s = im.d, o = out.d;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const z = H[6] * x + H[7] * y + H[8];
    const u = (H[0] * x + H[1] * y + H[2]) / z, v = (H[3] * x + H[4] * y + H[5]) / z;
    const x0 = Math.floor(u), y0 = Math.floor(v), tx = u - x0, ty = v - y0;
    const p = (y * w + x) * 4;
    const cx0 = Math.max(0, Math.min(w - 1, x0)), cx1 = Math.max(0, Math.min(w - 1, x0 + 1));
    const cy0 = Math.max(0, Math.min(h - 1, y0)), cy1 = Math.max(0, Math.min(h - 1, y0 + 1));
    const a = (cy0 * w + cx0) * 4, b = (cy0 * w + cx1) * 4, c = (cy1 * w + cx0) * 4, d = (cy1 * w + cx1) * 4;
    for (let k = 0; k < 4; k++) o[p + k] = (s[a + k] * (1 - tx) + s[b + k] * tx) * (1 - ty) + (s[c + k] * (1 - tx) + s[d + k] * tx) * ty;
  }
  return out;
}

export function warpMask(m: Uint8Array, w: number, h: number, H: number[]): Uint8Array {
  const tmp: Img = { w, h, d: new Uint8ClampedArray(w * h * 4) };
  for (let i = 0; i < w * h; i++) tmp.d[i * 4] = m[i];
  const r = warp(tmp, H);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = r.d[i * 4];
  return out;
}

export function warpPoint(H: number[], x: number, y: number): [number, number] {
  // H hedef→kaynak eşler; kaynak noktayı hedefe taşımak için H'nin tersi (eşlenik matris) kullanılır.
  const [a, b, c, d, e, f, g, h, i] = H;
  const X = (e * i - f * h) * x + (c * h - b * i) * y + (b * f - c * e);
  const Y = (f * g - d * i) * x + (a * i - c * g) * y + (c * d - a * f);
  const Z = (d * h - e * g) * x + (b * g - a * h) * y + (a * e - b * d);
  return [X / Z, Y / Z];
}

// ---------------------------------------------------------------- 5) Parsel katmanını geri bindirme

export interface OverlayStyle {
  mode: 'original' | 'color' | 'hidden';
  color: [number, number, number];
  width: number; // piksel (çıktı ölçeğinde) — renkli kipte çizgi kalınlığı
  glow: boolean; // dış hale (koyu gölge) — her zeminde okunur
  fill: number; // 0-1 parsel içi dolgu (yalnız elle çizilen çokgende)
}

/** Maskeyi çıktıya bindir. original: orijinal çizgi piksellerini geri koyar; color: yeni renkle çizer. */
export function overlayMask(base: Img, mask: Uint8Array, lineSrc: Img | null, st: OverlayStyle): Img {
  if (st.mode === 'hidden') return base;
  const { w, h } = base;
  const out = cloneImg(base);
  let m = mask;
  if (st.mode === 'color' && st.width > 1) {
    // kalınlaştır: yumuşak genişletme
    const f = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) f[i] = m[i] / 255;
    const b = boxBlur1(f, w, h, Math.round(st.width / 2));
    m = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) m[i] = Math.min(255, b[i] * 255 * (st.width + 1));
  }
  if (st.glow) {
    const f = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) f[i] = m[i] / 255;
    const g = gauss1(f, w, h, Math.max(3, st.width * 2));
    for (let i = 0; i < w * h; i++) {
      const a = Math.min(0.55, g[i] * 2.2);
      for (let k = 0; k < 3; k++) out.d[i * 4 + k] *= 1 - a;
    }
  }
  for (let i = 0; i < w * h; i++) {
    const a = m[i] / 255;
    if (a <= 0) continue;
    for (let k = 0; k < 3; k++) {
      const c = st.mode === 'original' && lineSrc ? lineSrc.d[i * 4 + k] : st.color[k];
      out.d[i * 4 + k] = out.d[i * 4 + k] * (1 - a) + c * a;
    }
  }
  return out;
}
