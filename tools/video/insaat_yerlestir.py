#!/usr/bin/env python3
"""İnşaat süreci videosunun ÜCRETSİZ yolu: hazır aşama görsellerinden evi başka bir arsa fotoğrafına yerleştirir.

Ev kütüphanesi: Kozluk 125/30 işinin aşama görselleri (100 m² tek katlı ev; 1-5 inşaat aşamaları yapay zekâ ile
bir kez üretildi, 6 = bitmiş ev + bahçe). Her aşamadan ev bölgesi kesilir ve hedef fotoğrafta işaretlenen 3 noktaya
oturtulur: bahçe çitinin SOL ucu, YOL KÖŞESİ (iki yolun birleştiği alt köşe) ve SAĞ ucu. Afin dönüşüm (döndür +
ölçekle + yamult) çitin iki kenarını iki yola paralel yapar; ölçek de noktalardan gelir (fazladan ayar yok).
Renk tonu hedef fotoğrafa yaklaştırılır, kenarlar yumuşatılır. Yapay zekâ çağrısı yok.

Eğik (yaklaşık 45°) drone fotoğraflarında doğal durur; tam tepeden (dik) çekimde ev yandan görünür, önerilmez.

Kullanım:
  python insaat_yerlestir.py hedef.jpg "x,y x,y x,y" cikis_klasoru    (noktalar piksel ya da 0-1 arası oran)
Kod içinden: yerlestir(hedef_yolu, noktalar, klasor) -> [asama_1.jpg ... asama_6.jpg]
"""
import os, sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

V = os.path.dirname(os.path.abspath(__file__))
KUTUPHANE = os.path.join(V, "insaat_kuyruk", "kozluk-125-30", "asamalar")
KAYNAK = [(505, 345), (780, 595), (1130, 445)]          # kütüphane görselinde çitin sol, alt (yol köşesi), sağ köşesi
SIKI = [(600, 330), (800, 262), (990, 350), (985, 470), (800, 545), (615, 470)]   # ev + yakın çevre (1-5. aşama)
PARSEL = [(505, 345), (810, 250), (1130, 445), (780, 595)]                        # çitli bahçe (6. aşama)


def noktalari_coz(noktalar, w, h):
    """[(x,y)]*3; 0-1 arası oranlar piksele çevrilir."""
    p = [(float(x), float(y)) for x, y in noktalar]
    if all(0 <= x <= 1.0001 and 0 <= y <= 1.0001 for x, y in p):
        p = [(x * w, y * h) for x, y in p]
    if len(p) != 3:
        raise ValueError("3 nokta gerekli: sol uç, yol köşesi, sağ uç")
    return p


def cit_dortgeni(p):
    """Sol, köşe, sağ → çitin 4 köşesi (dördüncüsü paralelkenardan)."""
    (sx, sy), (kx, ky), (gx, gy) = p
    return [(sx, sy), (kx, ky), (gx, gy), (sx + gx - kx, sy + gy - ky)]


def _lab_esle(k, ref, w):
    import cv2
    a = cv2.cvtColor(k.astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    b = cv2.cvtColor(ref.astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    for c in range(3):
        m, s = a[..., c].mean(), a[..., c].std() + 1e-6
        mr, sr = b[..., c].mean(), b[..., c].std() + 1e-6
        a[..., c] = a[..., c] * (1 - w) + ((a[..., c] - m) * (sr / s) + mr) * w
    return cv2.cvtColor(np.clip(a, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB).astype(np.float32)


def yerlestir(hedef_yolu, noktalar, klasor):
    import cv2
    os.makedirs(klasor, exist_ok=True)
    hedef_im = Image.open(hedef_yolu).convert("RGB")
    hedef = np.array(hedef_im).astype(np.float32)
    H, W = hedef.shape[:2]
    T = np.float32(noktalari_coz(noktalar, W, H))
    M = cv2.getAffineTransform(np.float32(KAYNAK), T)
    olcek = float(np.sqrt(abs(np.linalg.det(M[:, :2]))))
    cikti = []
    for n in range(1, 7):
        k = _lab_esle(np.array(Image.open(os.path.join(KUTUPHANE, f"asama_{n}.jpg")).convert("RGB")).astype(np.float32), hedef, 0.6)
        m = Image.new("L", (k.shape[1], k.shape[0]), 0)
        ImageDraw.Draw(m).polygon(PARSEL if n == 6 else SIKI, fill=255)
        bulan = (12 if n < 6 else 8) * max(0.6, min(1.6, 0.5 / max(olcek, 1e-3)))   # küçük ölçekte kenar yumuşaklığı korunur
        m = np.array(m.filter(ImageFilter.GaussianBlur(bulan))).astype(np.float32) / 255
        kw = cv2.warpAffine(k, M, (W, H), flags=cv2.INTER_AREA if olcek < 1 else cv2.INTER_CUBIC)
        mw = cv2.warpAffine(m, M, (W, H), flags=cv2.INTER_LINEAR)[..., None]
        yol = os.path.join(klasor, f"asama_{n}.jpg")
        Image.fromarray((hedef * (1 - mw) + kw * mw).astype(np.uint8)).save(yol, quality=93)
        cikti.append(yol)
    return cikti


def kamera_ayari(noktalar, w, h, kadraj="tam", doluluk=0.8):
    """Evin yerine göre odak (0-1) ve yakınlık: çit genişliği ekran genişliğinin ~%80'ini kaplasın.
    tam kadrajda tuval genişliği 1080*1.12; görünen genişlik 1080/z tuval pikseli."""
    d = cit_dortgeni(noktalari_coz(noktalar, w, h))
    xs, ys = [x for x, _ in d], [y for _, y in d]
    odak = ((min(xs) + max(xs)) / 2 / w, (min(ys) + max(ys)) / 2 / h)
    cit_tuval = (max(xs) - min(xs)) * (1080 * 1.12 / w) if kadraj == "tam" else (max(xs) - min(xs)) * (1920 * 1.12 / h)
    z_son = max(1.2, min(4.5, doluluk * 1080 / max(cit_tuval, 1)))
    return odak, round(max(1.0, z_son * 0.76), 2), round(z_son, 2)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    nk = [tuple(p.split(",")) for p in sys.argv[2].split()]
    for y in yerlestir(sys.argv[1], nk, sys.argv[3]):
        print(y)
