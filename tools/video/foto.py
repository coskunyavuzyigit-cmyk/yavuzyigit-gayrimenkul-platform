"""İlan fotoğrafı analiz + iyileştirme.

analiz(im)  -> ölçümler, bulunan sorunlar ve önerilen işlemler (sayısal, tahmin yok)
uygula(im, islemler) -> iyileştirilmiş kopya (orijinal dosyaya dokunulmaz)

Kullanılan yazılımlar: OpenCV (ölçüm, gürültü azaltma, CLAHE), Real-ESRGAN general-x4v3
(hızlı netleştirme/büyütme, BSD-3 lisans). Gerçekte olmayan bir şey eklenmez.
"""
import os, json, sys
import numpy as np
import cv2
from PIL import Image

AGIRLIK = os.environ.get('ESRGAN_GENEL', os.path.join(os.path.dirname(__file__), 'modeller', 'realesr-general-x4v3.pth'))
HEDEF_UZUN = 2400          # dikey videoda 1.22x Ken Burns için yeterli çözünürlük


# ---------------- ölçüm ----------------
def analiz(im):
    rgb = np.asarray(im.convert('RGB'))
    h, w = rgb.shape[:2]
    olcek = 1000.0 / max(h, w)
    k = cv2.resize(rgb, (max(1, int(w * olcek)), max(1, int(h * olcek))), interpolation=cv2.INTER_AREA)
    gri = cv2.cvtColor(k, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    hsv = cv2.cvtColor(k, cv2.COLOR_RGB2HSV).astype(np.float32)

    netlik = float(cv2.Laplacian((gri * 255).astype(np.uint8), cv2.CV_64F).var())
    parlaklik = float(gri.mean())
    kontrast = float(gri.std())
    patlama = float((gri > 0.97).mean())
    gomulme = float((gri < 0.03).mean())
    doygunluk = float(hsv[..., 1].mean() / 255.0)
    # gürültü: düz bölgelerde yüksek frekans (Immerkær yöntemi)
    M = np.array([[1, -2, 1], [-2, 4, -2], [1, -2, 1]], np.float32)
    sigma = float(np.abs(cv2.filter2D(gri, -1, M)).mean() * np.sqrt(np.pi / 2) / 6 * 255)
    # renk kayması (gri dünya varsayımı)
    ort = k.reshape(-1, 3).mean(0)
    kayma = float(np.abs(ort - ort.mean()).max() / max(ort.mean(), 1))
    # dikey kadraj için odak (kenar yoğunluğu) — yatay foto dikeye kırpılırken merkez
    kenar = cv2.Canny((gri * 255).astype(np.uint8), 60, 160).astype(np.float32)
    sut = kenar.sum(0) + 1e-3
    odak_x = float((np.arange(len(sut)) * sut).sum() / sut.sum() / len(sut))

    o = dict(genislik=w, yukseklik=h, netlik=round(netlik, 1), parlaklik=round(parlaklik, 3),
             kontrast=round(kontrast, 3), patlama=round(patlama, 4), gomulme=round(gomulme, 4),
             doygunluk=round(doygunluk, 3), gurultu=round(sigma, 2), renk_kaymasi=round(kayma, 3),
             odak_x=round(odak_x, 3))

    sorun, islem = [], []
    if max(w, h) < HEDEF_UZUN * 0.8:
        sorun.append(f'düşük çözünürlük ({w}x{h})'); islem.append('buyut')
    elif netlik < 120:
        sorun.append('bulanık'); islem.append('netlestir')
    if sigma > 4.5:
        sorun.append('kumlu/gürültülü'); islem.insert(0, 'gurultu')
    if parlaklik < 0.36 or gomulme > 0.08:
        sorun.append('karanlık'); islem.append('aydinlat')
    elif parlaklik > 0.68 or patlama > 0.06:
        sorun.append('aşırı parlak'); islem.append('karart')
    if kontrast < 0.17:
        sorun.append('soluk/kontrastsız'); islem.append('kontrast')
    if kayma > 0.12:
        sorun.append('renk kayması'); islem.append('beyaz_dengesi')
    if doygunluk < 0.28:
        sorun.append('renkler soluk'); islem.append('canli')
    islem.append('son_dokunus')        # hafif keskinlik + marka renk filtresi
    # kalite puanı (0-100): video sırası için
    puan = 100
    puan -= 25 if netlik < 60 else (12 if netlik < 120 else 0)
    puan -= 15 if max(w, h) < 1200 else 0
    puan -= 12 if 'karanlık' in sorun or 'aşırı parlak' in sorun else 0
    puan -= 8 if sigma > 4.5 else 0
    puan -= 6 if kontrast < 0.17 else 0
    o['puan'] = max(0, puan)
    return dict(olcum=o, sorunlar=sorun, islemler=islem)


# ---------------- Real-ESRGAN general-x4v3 (SRVGGNetCompact) ----------------
_model = None
def _esrgan():
    global _model
    if _model is None:
        import torch, torch.nn as nn
        class SRVGG(nn.Module):
            def __init__(s, nf=64, nc=32, up=4):
                super().__init__()
                b = [nn.Conv2d(3, nf, 3, 1, 1), nn.PReLU(num_parameters=nf)]
                for _ in range(nc):
                    b += [nn.Conv2d(nf, nf, 3, 1, 1), nn.PReLU(num_parameters=nf)]
                b += [nn.Conv2d(nf, 3 * up * up, 3, 1, 1)]
                s.body = nn.ModuleList(b); s.up = nn.PixelShuffle(up); s.k = up
            def forward(s, x):
                o = x
                for m in s.body: o = m(o)
                return s.up(o) + nn.functional.interpolate(x, scale_factor=s.k, mode='nearest')
        sd = torch.load(AGIRLIK, map_location='cpu'); sd = sd.get('params', sd.get('params_ema', sd))
        _model = SRVGG(); _model.load_state_dict(sd, strict=True); _model.eval()
    return _model

def esrgan_4x(rgb, parca=384):
    import torch
    m = _esrgan()
    h, w = rgb.shape[:2]
    cikis = np.zeros((h * 4, w * 4, 3), np.float32)
    x = torch.from_numpy(rgb.astype(np.float32) / 255.).permute(2, 0, 1)[None]
    pay = 16
    with torch.no_grad():
        for y0 in range(0, h, parca):
            for x0 in range(0, w, parca):
                ya, xa = max(0, y0 - pay), max(0, x0 - pay)
                yb, xb = min(h, y0 + parca + pay), min(w, x0 + parca + pay)
                o = m(x[:, :, ya:yb, xa:xb]).clamp(0, 1)[0].permute(1, 2, 0).numpy()
                oy, ox = (y0 - ya) * 4, (x0 - xa) * 4
                hh, ww = min(parca, h - y0) * 4, min(parca, w - x0) * 4
                cikis[y0 * 4:y0 * 4 + hh, x0 * 4:x0 * 4 + ww] = o[oy:oy + hh, ox:ox + ww]
    return (cikis * 255 + 0.5).astype(np.uint8)


# ---------------- uygulama ----------------
def dikey_duzelt(rgb, sinir=0.08):
    """İç mekân / cephe: eğik ve birbirine yaklaşan dikey çizgileri (duvar, kapı, pencere kenarı) düzeltir.
    Çizgi eğimi s (yatay kayma / dikey boy) x konumuna göre s = a + b*(x/w - 0.5) olarak uydurulur:
    a = kamera yana yatık (eğiklik), b = kamera aşağı/yukarı bakmış (çizgiler birbirine yaklaşıyor).
    Köşeler buna göre kaydırılıp perspektif düzeltilir, kenardaki boşluk kırpılır. Çizgi azsa dokunmaz."""
    h, w = rgb.shape[:2]
    k = min(1.0, 1000.0 / max(h, w))
    g = cv2.cvtColor(cv2.resize(rgb, (int(w * k), int(h * k))), cv2.COLOR_RGB2GRAY)
    kenar = cv2.Canny(cv2.GaussianBlur(g, (3, 3), 0), 60, 160)
    cizgi = cv2.HoughLinesP(kenar, 1, np.pi / 360, 60, minLineLength=int(0.12 * max(g.shape)), maxLineGap=6)
    if cizgi is None: return rgb, None
    xs, ss, ag = [], [], []
    for x1, y1, x2, y2 in cizgi.reshape(-1, 4).astype(float):
        dy = y2 - y1
        if abs(dy) < 1: continue
        egim = (x2 - x1) / dy
        if abs(egim) > 0.21: continue                 # sadece dikeye yakın (±12°)
        xs.append(((x1 + x2) / 2) / g.shape[1] - 0.5); ss.append(egim); ag.append(abs(dy))
    if len(xs) < 6: return rgb, None
    A = np.stack([np.ones(len(xs)), np.array(xs)], 1); W = np.sqrt(np.array(ag, dtype=np.float64))
    a, b = np.linalg.lstsq(A * W[:, None], np.array(ss) * W, rcond=None)[0]
    def egim_x(x): return a + b * (x / w - 0.5)
    koseler = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    yeni = np.float32([[x - egim_x(x) * (y - h / 2), y] for x, y in koseler])
    kayma = np.abs(yeni[:, 0] - koseler[:, 0]).max()
    if kayma < 0.004 * w or abs(b) > 1.2:              # zaten düz ya da tahmin güvenilmez
        return rgb, {"a": round(float(a), 4), "b": round(float(b), 4), "uygulandi": False}
    oran = min(1.0, sinir * w / kayma)                  # güçlü eğimde kısmi düzeltme (fazla kırpma olmasın)
    yeni = koseler + (yeni - koseler) * oran; kayma *= oran
    H = cv2.getPerspectiveTransform(koseler, yeni)
    duz = cv2.warpPerspective(rgb, H, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    m = int(np.ceil(kayma)) + 2                        # kenardaki yansıyan boşluğu kırp, boyu koru
    mh = int(m * h / w)
    duz = cv2.resize(duz[mh:h - mh, m:w - m], (w, h), interpolation=cv2.INTER_CUBIC)
    return duz, {"a": round(float(a), 4), "b": round(float(b), 4), "uygulandi": True, "oran": round(float(oran), 2)}


def ton_dengele(rgb):
    """Pencereden gelen parlak ışık / karanlık iç mekân: yerel ton eşleme (ayrıntı korunur, aralık sıkıştırılır)."""
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
    L = lab[..., 0].astype(np.float32) / 255.0
    taban = cv2.bilateralFilter(L, 9, 0.12, max(L.shape) / 60)
    ayrinti = L - taban
    taban = 0.5 + (taban - 0.5) * 0.72                 # parlakları indir, gölgeleri kaldır
    taban = np.where(taban < 0.5, taban + 0.06 * (0.5 - taban) * 2, taban)
    L2 = np.clip(taban + ayrinti * 1.15, 0, 1)
    lab[..., 0] = (L2 * 255).astype(np.uint8)
    lab[..., 0] = cv2.createCLAHE(clipLimit=1.3, tileGridSize=(8, 8)).apply(lab[..., 0])
    return cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)


def uygula(im, islemler):
    rgb = np.asarray(im.convert('RGB')).copy()
    for i in islemler:
        if i == 'dikey_duzelt':
            rgb, _ = dikey_duzelt(rgb)
        elif i == 'ton_dengele':
            rgb = ton_dengele(rgb)
        elif i == 'gurultu':
            rgb = cv2.fastNlMeansDenoisingColored(rgb, None, 4, 4, 7, 21)
        elif i in ('buyut', 'netlestir'):
            h, w = rgb.shape[:2]
            # ESRGAN girişini en fazla ~900 px uzun kenara indir (hız), 4x büyüt, hedefe getir
            s = min(1.0, 1100.0 / max(h, w))
            kucuk = cv2.resize(rgb, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA) if s < 1 else rgb
            b = esrgan_4x(kucuk)
            # dikey videoda yatay foto ortadan kırpılır: kısa kenar da en az 2340 px olmalı
            hedef = max(HEDEF_UZUN / max(b.shape[:2]), 2340 / min(b.shape[:2]))
            b = cv2.resize(b, (int(b.shape[1] * hedef), int(b.shape[0] * hedef)), interpolation=cv2.INTER_AREA)
            # orijinal ayrıntıyı koru: büyütülmüş orijinal ile %30 harmanla (yapay doku olmasın)
            asil = cv2.resize(rgb, (b.shape[1], b.shape[0]), interpolation=cv2.INTER_LANCZOS4)
            rgb = cv2.addWeighted(b, 0.7, asil, 0.3, 0)
        elif i in ('aydinlat', 'karart', 'kontrast'):
            lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
            L = lab[..., 0].astype(np.float32) / 255.0
            if i == 'aydinlat':
                L = np.power(L, 0.78)
            elif i == 'karart':
                L = np.power(L, 1.18)
            lab[..., 0] = np.clip(L * 255, 0, 255).astype(np.uint8)
            if i == 'kontrast' or i == 'aydinlat':
                lab[..., 0] = cv2.createCLAHE(clipLimit=1.6, tileGridSize=(8, 8)).apply(lab[..., 0])
            rgb = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
        elif i == 'beyaz_dengesi':
            f = rgb.astype(np.float32); ort = f.reshape(-1, 3).mean(0)
            f *= (ort.mean() / np.maximum(ort, 1)) * 0.6 + 0.4     # yarı şiddette düzelt
            rgb = np.clip(f, 0, 255).astype(np.uint8)
        elif i == 'canli':
            hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV).astype(np.float32)
            hsv[..., 1] = np.clip(hsv[..., 1] * 1.22, 0, 255)
            rgb = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)
        elif i == 'son_dokunus':
            bl = cv2.GaussianBlur(rgb, (0, 0), 1.2)
            rgb = cv2.addWeighted(rgb, 1.35, bl, -0.35, 0)
    out = Image.fromarray(rgb)
    if max(out.size) < HEDEF_UZUN * 0.8:   # büyütme istenmediyse yine de makul boya getir
        s = HEDEF_UZUN * 0.8 / max(out.size)
        out = out.resize((int(out.width * s), int(out.height * s)), Image.LANCZOS)
    return out


if __name__ == '__main__':
    # kullanım: python foto.py giris.jpg cikis.jpg  -> analiz yazdırır, iyileştirilmiş kopyayı kaydeder
    im = Image.open(sys.argv[1])
    a = analiz(im)
    print(json.dumps(a, ensure_ascii=False))
    if len(sys.argv) > 2:
        uygula(im, a['islemler']).save(sys.argv[2], quality=93)
