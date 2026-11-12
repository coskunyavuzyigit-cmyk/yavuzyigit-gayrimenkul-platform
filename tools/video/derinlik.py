"""Derinlikli kamera hareketi (2.5B paralaks) — Depth Anything V2 Small (Apache-2.0, 24.8M parametre).

Gerçek fotoğraf yeniden üretilmez: yalnızca derinlik haritasına göre pikseller hafifçe kaydırılır;
yakındaki nesneler uzaktakilerden biraz daha çok hareket eder ve fotoğraf 3 boyutlu hissi verir.
Hareket genliği küçük tutulur (kenarlarda yırtılma/esneme olmasın).

Kullanım:
    d = derinlik_haritasi(pil_resim)          # 0-1, yakın = 1
    kare = paralaks_kare(pil_resim, d, t, sure, yon)   # yon: 0 yaklaş, 1 uzaklaş, 2 sağa, 3 sola
Model: DERINLIK_MODEL (varsayılan depth-anything/Depth-Anything-V2-Small-hf). Kapatmak için DERINLIK_KAPALI=1.
"""
import os
import numpy as np
import cv2
from PIL import Image

W, H = 1080, 1920
_m = {}


def _model():
    if not _m:
        import torch
        from transformers import AutoImageProcessor, AutoModelForDepthEstimation
        ad = os.environ.get("DERINLIK_MODEL", "depth-anything/Depth-Anything-V2-Small-hf")
        _m.update(isl=AutoImageProcessor.from_pretrained(ad, use_fast=False), m=AutoModelForDepthEstimation.from_pretrained(ad).eval(), torch=torch)
    return _m


def derinlik_haritasi(im):
    """Göreli derinlik (0-1, yakın = 1), resimle aynı boyutta, kenarları korunarak yumuşatılmış."""
    M = _model(); torch = M["torch"]
    k = im.convert("RGB").copy(); k.thumbnail((640, 640))
    with torch.no_grad():
        girdi = M["isl"](images=k, return_tensors="pt")
        d = M["m"](**girdi).predicted_depth[0].numpy().astype(np.float32)
    d = cv2.resize(d, im.size, interpolation=cv2.INTER_CUBIC)
    lo, hi = np.percentile(d, 2), np.percentile(d, 98)
    d = np.clip((d - lo) / max(hi - lo, 1e-6), 0, 1)
    # yırtılmayı azaltmak için kenar koruyan yumuşatma
    d = cv2.bilateralFilter(d, 9, 0.15, 15)
    return cv2.GaussianBlur(d, (0, 0), max(im.size) / 300)


def _kolay(x):
    x = min(max(x, 0.0), 1.0)
    return x * x * (3 - 2 * x)


def paralaks_kare(im, d, t, sure, yon, genlik=1.0, zoom=0.12):
    """Ken Burns hareketinin derinlikli hali. im: 9:16'dan biraz büyük (1.22x) hazırlanmış foto."""
    bw, bh = im.size
    p = _kolay(t / max(sure, 0.01)) * 0.85 + (t / max(sure, 0.01)) * 0.15
    if yon == 0:   z = 1.0 + zoom * p; cx, cy = 0.5, 0.48
    elif yon == 1: z = 1.0 + zoom - zoom * p; cx, cy = 0.5, 0.52
    elif yon == 2: z = 1.06; cx, cy = 0.40 + 0.20 * p, 0.5
    elif yon == 3: z = 1.06; cx, cy = 0.60 - 0.20 * p, 0.5
    elif yon == 4: z = 1.08; cx, cy = 0.5, 0.64 - 0.28 * p     # yukarı kalk (crane up): alttan üste, ufuk/deniz açılır
    else:          z = 1.08; cx, cy = 0.5, 0.36 + 0.28 * p     # aşağı in (crane down): manzaradan araziye iner
    gw, gh = min(bw / z, bw), min(bh / z, bh)
    if gw / gh > W / H: gw = gh * W / H
    else: gh = gw * H / W
    x0 = max(0, min(bw - gw, cx * bw - gw / 2)); y0 = max(0, min(bh - gh, cy * bh - gh / 2))
    # çıkış pikseli -> kaynak koordinatı (yarım çözünürlükte hesapla, sonra büyüt: hız)
    ow, oh = W // 2, H // 2
    u, v = np.meshgrid(np.linspace(0, 1, ow, dtype=np.float32), np.linspace(0, 1, oh, dtype=np.float32))
    xs = (x0 + u * gw).astype(np.float32); ys = (y0 + v * gh).astype(np.float32)
    D = cv2.remap(d, xs, ys, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    Dm = float(np.median(D))
    if yon in (0, 1):     # yaklaş / uzaklaş: yakın nesneler biraz daha çok büyür
        s = 1.0 + genlik * 0.07 * (p if yon == 0 else (1 - p)) * (D - Dm)
        mx, my = x0 + gw / 2, y0 + gh / 2
        xs = mx + (xs - mx) / s; ys = my + (ys - my) / s
    elif yon in (2, 3):   # yana kayma: yakın nesneler arkaya göre daha hızlı kayar
        yonu = 1.0 if yon == 2 else -1.0
        xs = xs - yonu * genlik * 0.035 * gw * (p - 0.5) * (D - Dm)
    else:                 # vinç (yukarı/aşağı): yakın zemin uzak manzaraya göre daha hızlı kayar
        yonu = -1.0 if yon == 4 else 1.0
        ys = ys - yonu * genlik * 0.03 * gh * (p - 0.5) * (D - Dm)
    xs = cv2.resize(xs.astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR); ys = cv2.resize(ys.astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)
    kaynak = np.asarray(im.convert("RGB"))
    return Image.fromarray(cv2.remap(kaynak, xs, ys, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT))
