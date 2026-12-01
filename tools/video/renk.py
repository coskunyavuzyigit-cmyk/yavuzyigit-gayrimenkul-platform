#!/usr/bin/env python3
"""Marka renk tonu (LUT) + otomatik beyaz dengesi — bütün video şablonlarında aynı görünüm.

Her şablon görüntüyü YAZILAR/LOGO EKLENMEDEN ÖNCE buradan geçirir (marka renkleri ve yazılar bozulmaz):
  fotoğraflar  -> renk.pil(im)                      (sablon_v6, insaat_sureci, yatay_video)
  drone/video  -> renk.ffmpeg_filtreleri(video, sn)  (drone_kurgu: ffmpeg -vf zincirine eklenir)
Aynı ton iki yolda da birebir aynıdır: ton() fonksiyonu fotoğrafa doğrudan uygulanır, ffmpeg için de
aynı fonksiyondan üretilen renk/yavuzyigit.cube (33x33x33) lut3d ile kullanılır.

Ton (hafif, "sinematik ama doğal"): yumuşak S eğrisi (kontrast), %7 doygunluk, orta-açık tonlarda hafif sıcaklık,
gölgelerde hafif serinlik. Saf beyaz ve saf siyah yerinde kalır (beyaz duvar sararmaz).
Beyaz dengesi: görüntüdeki nötr (gri/beyaz) yüzeylerin ortalamasından kanal kazancı; en çok ±%8 (renk lekesi giderilir,
gün batımı gibi bilinçli renkler silinmez).
Kapatmak için: RENK_LUT=0 (ton yok), RENK_BEYAZ=0 (beyaz dengesi yok).
Küpü yeniden üretmek: python tools/video/renk.py --uret
"""
import os, subprocess, sys

import numpy as np

V = os.path.dirname(os.path.abspath(__file__))
KUP = os.path.join(V, "renk", "yavuzyigit.cube")
BOYUT = 33
LUT_ACIK = os.environ.get("RENK_LUT", "1") != "0"
BEYAZ_ACIK = os.environ.get("RENK_BEYAZ", "1") != "0"


def ton(x):
    """x: (..., 3) float32, 0-1 RGB -> marka tonu (aynı biçim)."""
    x = np.clip(x, 0.0, 1.0)
    s = x * x * (3 - 2 * x)                                   # smoothstep: yumuşak S eğrisi
    x = x + 0.22 * (s - x)
    L = (0.2126 * x[..., 0] + 0.7152 * x[..., 1] + 0.0722 * x[..., 2])[..., None]
    x = L + (x - L) * 1.07                                    # doygunluk +%7
    Lf = L[..., 0]
    sicak = np.clip((Lf - 0.45) / 0.25, 0, 1) * np.clip((0.97 - Lf) / 0.22, 0, 1)   # açık tonlar (beyaza yaklaşınca söner)
    serin = np.clip((0.32 - Lf) / 0.32, 0, 1) * np.clip(Lf / 0.06, 0, 1)            # gölgeler (siyaha yaklaşınca söner)
    x = x.copy()
    x[..., 0] += 0.014 * sicak - 0.006 * serin
    x[..., 1] += 0.004 * sicak
    x[..., 2] += -0.014 * sicak + 0.012 * serin
    return np.clip(x, 0.0, 1.0)


def kup_uret(yol=KUP, n=BOYUT):
    os.makedirs(os.path.dirname(yol), exist_ok=True)
    i = np.linspace(0, 1, n, dtype=np.float32)
    b, g, r = np.meshgrid(i, i, i, indexing="ij")             # .cube sırası: R en hızlı değişen
    rgb = ton(np.stack([r, g, b], -1).reshape(-1, 3))
    with open(yol, "w") as f:
        f.write('TITLE "Yavuzyigit marka tonu"\n# renk.py --uret ile üretildi; elle düzenlemeyin\n')
        f.write(f"LUT_3D_SIZE {n}\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n")
        for p in rgb: f.write(f"{p[0]:.6f} {p[1]:.6f} {p[2]:.6f}\n")
    return yol


def beyaz_kazanc(rgb):
    """rgb: uint8 (H, W, 3). Nötr yüzeylere göre (r, g, b) kazanç; yeterli nötr yüzey yoksa (1, 1, 1)."""
    f = rgb.reshape(-1, 3).astype(np.float32) / 255.0
    mx, mn = f.max(1), f.min(1)
    notr = (mx > 0.42) & (mx < 0.98) & ((mx - mn) < 0.10)     # açık gri/beyaz, patlamamış
    if notr.mean() < 0.01: return (1.0, 1.0, 1.0)
    ort = f[notr].mean(0)
    k = np.clip(ort.mean() / np.maximum(ort, 1e-3), 0.92, 1.08)
    if np.abs(k - 1).max() < 0.012: return (1.0, 1.0, 1.0)    # zaten nötr: dokunma
    return tuple(round(float(v), 4) for v in k)


def dizi(rgb, beyaz=True, kazanc=None):
    """uint8 (H, W, 3) -> beyaz dengesi + marka tonu uygulanmış uint8 (bellek için şerit şerit).
    kazanc verilirse o kullanılır (aynı sahnenin karelerinde ton titremesin diye)."""
    if not (LUT_ACIK or (beyaz and BEYAZ_ACIK)): return rgb
    if kazanc is None: kazanc = beyaz_kazanc(rgb) if beyaz and BEYAZ_ACIK else (1, 1, 1)
    k = np.array(kazanc, np.float32)
    out = np.empty_like(rgb)
    for y in range(0, rgb.shape[0], 256):
        p = rgb[y:y + 256].astype(np.float32) / 255.0 * k
        if LUT_ACIK: p = ton(p)
        out[y:y + 256] = np.clip(p * 255.0 + 0.5, 0, 255).astype(np.uint8)
    return out


def pil(im, beyaz=True, kazanc=None):
    """PIL görüntü (RGB/RGBA) -> aynı türde, renklendirilmiş; im.info korunur (kadraj bilgisi vb.)."""
    from PIL import Image
    if im.mode not in ("RGB", "RGBA"): im = im.convert("RGB")
    rgb = np.asarray(im.convert("RGB"))
    out = Image.fromarray(dizi(rgb, beyaz, kazanc))
    if im.mode == "RGBA": out.putalpha(im.getchannel("A"))
    out.info.update(im.info)
    return out


def _ornek_kare(video, sn):
    w = 320
    try:
        pr = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(max(0.0, float(sn))), "-i", video, "-frames:v", "1",
                             "-vf", f"scale={w}:-2", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, timeout=60)
        a = np.frombuffer(pr.stdout, np.uint8)
        return a.reshape(-1, w, 3) if a.size and a.size % (w * 3) == 0 else None
    except Exception:
        return None


_VIDEO_KAZANC = {}


def video_kazanc(video):
    """Videonun %20/%50/%80 karelerinden ortak beyaz dengesi (bütün sahneler aynı; sahneler arası renk atlamaz)."""
    if video not in _VIDEO_KAZANC:
        try:
            sure = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video],
                                        capture_output=True, text=True, timeout=60).stdout.strip() or 0)
        except Exception:
            sure = 0
        kareler = [k for k in (_ornek_kare(video, sure * o) for o in (0.2, 0.5, 0.8)) if k is not None]
        _VIDEO_KAZANC[video] = beyaz_kazanc(np.concatenate(kareler, 0)) if kareler else (1.0, 1.0, 1.0)
    return _VIDEO_KAZANC[video]


def ffmpeg_filtreleri(video=None, sn=None):
    """ffmpeg -vf zincirine eklenecek filtreler: [beyaz dengesi (videonun ortak kazancı), marka LUT'u]."""
    out = []
    if BEYAZ_ACIK and video:
        r, g, b = video_kazanc(video)
        if (r, g, b) != (1.0, 1.0, 1.0): out.append(f"colorchannelmixer=rr={r}:gg={g}:bb={b}")
    if LUT_ACIK:
        if not os.path.exists(KUP): kup_uret()
        out.append(f"lut3d=file={KUP}:interp=tetrahedral")
    return out


if __name__ == "__main__":
    if "--uret" in sys.argv:
        print("küp:", kup_uret())
    elif len(sys.argv) == 3:                                  # python renk.py giris.jpg cikis.jpg
        from PIL import Image
        pil(Image.open(sys.argv[1]).convert("RGB")).save(sys.argv[2], quality=93)
    else:
        sys.exit(__doc__)
