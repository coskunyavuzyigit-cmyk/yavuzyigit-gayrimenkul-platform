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


# ---------------- arsa (dış mekân) düzeltmeleri — OpenCV, Apache-2.0; gerçekte olmayan bir şey eklenmez ----------------
def arsa_olcum(rgb):
    """Arsa fotoğrafı ölçümleri: gökyüzü / zemin oranı, pus, ufuk eğimi, dikey kırpmada zeminin ne kadarı kalıyor."""
    h, w = rgb.shape[:2]
    k = min(1.0, 800.0 / max(h, w))
    sm = cv2.resize(rgb, (max(1, int(w * k)), max(1, int(h * k))), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(sm, cv2.COLOR_RGB2HSV)
    H, S, V = hsv[..., 0].astype(np.float32), hsv[..., 1].astype(np.float32) / 255, hsv[..., 2].astype(np.float32) / 255
    sh, sw = sm.shape[:2]
    ust = np.zeros((sh, sw), bool); ust[: int(sh * 0.6)] = True
    gok = ust & (((H >= 90) & (H <= 130) & (S > 0.12) & (V > 0.45)) | ((S < 0.12) & (V > 0.72)))   # mavi ya da beyaz/bulutlu gök
    zemin = (~gok) & (((H >= 25) & (H <= 90) & (S > 0.15)) | ((H < 25) & (S > 0.18) & (V < 0.85)) | ((S < 0.25) & (V > 0.25) & (V < 0.7)))
    gokyuzu_orani = float(gok.mean()); zemin_orani = float(zemin.mean())
    # dikey (9:16) orta kırpmada kalan zemin oranı / tüm fotoğraftaki zemin
    kw = min(sw, int(sh * 9 / 16)); x0 = (sw - kw) // 2
    kirpik_zemin = float(zemin[:, x0:x0 + kw].sum()) / max(1.0, float(zemin.sum()))
    # pus: dark channel prior ortalaması (yüksek = puslu / soluk)
    karanlik = cv2.erode(sm.min(axis=2), np.ones((15, 15), np.uint8))
    pus = float(karanlik.mean() / 255)
    # ufuk eğimi: uzun, yataya yakın çizgilerin ağırlıklı açısı
    g = cv2.cvtColor(sm, cv2.COLOR_RGB2GRAY)
    cz = cv2.HoughLinesP(cv2.Canny(cv2.GaussianBlur(g, (5, 5), 0), 50, 150), 1, np.pi / 720, 80, minLineLength=int(0.30 * sw), maxLineGap=8)
    ac, ag = [], []
    if cz is not None:
        for x1, y1, x2, y2 in cz.reshape(-1, 4).astype(float):
            a = np.degrees(np.arctan2(y2 - y1, x2 - x1))
            if abs(a) <= 8: ac.append(a); ag.append(np.hypot(x2 - x1, y2 - y1))
    ufuk_egim = float(np.average(ac, weights=ag)) if len(ac) >= 2 else 0.0
    return dict(en_boy=round(w / h, 2), gokyuzu_orani=round(gokyuzu_orani, 2), zemin_orani=round(zemin_orani, 2),
                dikeyde_kalan_zemin=round(kirpik_zemin, 2), pus=round(pus, 2), ufuk_egim=round(ufuk_egim, 1))


def ufuk_duzelt(rgb, aci=None):
    """Yatık ufku/yolu düzeltir (0,5°-6° arası), dönüşten kalan köşe boşluğu kırpılır."""
    if aci is None: aci = arsa_olcum(rgb)["ufuk_egim"]
    if abs(aci) < 0.5 or abs(aci) > 6: return rgb
    h, w = rgb.shape[:2]
    M = cv2.getRotationMatrix2D((w / 2, h / 2), aci, 1.0)
    don = cv2.warpAffine(rgb, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    t = np.radians(abs(aci)); s = 1.0 / (np.cos(t) + max(w, h) / min(w, h) * np.sin(t))   # boşluksuz iç dikdörtgen
    cw, ch = int(w * s), int(h * s); x0, y0 = (w - cw) // 2, (h - ch) // 2
    return cv2.resize(don[y0:y0 + ch, x0:x0 + cw], (w, h), interpolation=cv2.INTER_CUBIC)


def pus_gider(rgb, guc=0.55):
    """Puslu / soluk dış mekân: dark channel prior (He vd. 2009) ile hafif pus giderme; guc < 1 doğal kalsın diye."""
    f = rgb.astype(np.float32) / 255.0
    dc = cv2.erode(f.min(axis=2), np.ones((15, 15), np.uint8))
    n = max(1, int(dc.size * 0.001)); idx = np.argsort(dc.ravel())[-n:]
    A = np.clip(f.reshape(-1, 3)[idx].mean(0), 0.6, 1.0)
    t = 1 - 0.85 * cv2.erode((f / A).min(axis=2), np.ones((15, 15), np.uint8))
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    try:
        t = cv2.ximgproc.guidedFilter(g, t.astype(np.float32), 40, 1e-3)
    except Exception:
        t = cv2.bilateralFilter(t.astype(np.float32), 9, 0.1, 15)
    t = np.clip(t, 0.35, 1.0)[..., None]
    J = (f - A) / t + A
    out = f * (1 - guc) + np.clip(J, 0, 1) * guc
    return (np.clip(out, 0, 1) * 255).astype(np.uint8)


def golge_ac(rgb):
    """Karanlık ön plan / ağaç gölgesi: koyu tonları kaldırır, gökyüzünü patlatmaz."""
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
    L = lab[..., 0].astype(np.float32) / 255.0
    maske = np.clip((0.55 - cv2.GaussianBlur(L, (0, 0), 25)) / 0.55, 0, 1)
    L = np.clip(L + maske * 0.18 * (1 - L), 0, 1)
    lab[..., 0] = (L * 255).astype(np.uint8)
    lab[..., 0] = cv2.createCLAHE(clipLimit=1.4, tileGridSize=(6, 6)).apply(lab[..., 0])
    return cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)


def renk_uzmani(rgb):
    """Renk uzmanı (son kat renk kalibrasyonu, tek seferde):
    - yumuşak S-eğrisi (gölgeler hafif derin, parlaklar korunur)
    - vibrance (soluk renkler öncelikli; zaten doygun olan az artar)
    - soluk/beyazlamış gökyüzü: üst bölgedeki açık mavi/gri gök maviye doğru derinleşir (patlama olmaz)
    - yeşillik: sarımsı yeşiller doğal çim yeşiline çekilir, fosforlaşmaz
    Gerçekte olmayan bir şey eklenmez; aşırıya kaçarsa en_iyi_secenek karşılaştırması geri alır."""
    h, w = rgb.shape[:2]
    # 1) ton: yumuşak S-eğrisi (LAB L)
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
    L = lab[..., 0].astype(np.float32) / 255.0
    L = np.clip(L + 0.10 * np.sin((L - 0.5) * np.pi) * (1 - np.abs(L - 0.5) * 0.6), 0, 1)
    lab[..., 0] = (L * 255).astype(np.uint8)
    rgb = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
    # 2) vibrance
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV).astype(np.float32)
    H_, S, V = hsv[..., 0], hsv[..., 1] / 255.0, hsv[..., 2] / 255.0
    # neredeyse renksiz pikseller (beyaz duvar/tavan, gri zemin) artırılmaz: gürültüdeki rastgele renk tonu
    # gökkuşağı lekesine dönüşüyordu (Coşkun Bey: "villa resimleri rezalet")
    S2 = np.clip(S + 0.22 * S * (1 - S) * 2 * np.clip((S - 0.08) / 0.12, 0, 1), 0, 1)
    # 3) gökyüzü: üst %55'te açık ve az doygun mavi/gri alanlar
    ust = np.zeros((h, w), np.float32); ust[: int(h * 0.55)] = 1.0
    ust = cv2.GaussianBlur(ust, (0, 0), h / 20)
    gok = ust * np.clip((V - 0.55) / 0.45, 0, 1) * np.clip((0.45 - S) / 0.45, 0, 1) \
          * ((H_ >= 85) & (H_ <= 135) & (S >= 0.06)).astype(np.float32)   # yalnız gerçekten mavi gök; beyaz/gri yüzeyin tonu değişmez (yeşil/camgöbeği leke yapıyordu)
    gok = cv2.GaussianBlur(gok, (0, 0), max(h, w) / 90)
    H_ = np.where(gok > 0.05, H_ + (108 - H_) * 0.5 * gok, H_)          # griye kaçan gök maviye
    S2 = np.clip(S2 + 0.30 * gok * (1 - S2), 0, 1)
    V = np.clip(V - 0.07 * gok * np.clip((V - 0.75) / 0.25, 0, 1), 0, 1)  # beyaz patlamış gök hafif derinleşir
    # 4) yeşillik: sarımsı yeşil (H 30-55) doğal çime (62) doğru, hafif
    yesil = (((H_ >= 30) & (H_ <= 85)) & (S2 > 0.12)).astype(np.float32)
    yesil = cv2.GaussianBlur(yesil, (0, 0), max(h, w) / 120)
    H_ = np.where((H_ >= 30) & (H_ <= 55), H_ + (62 - H_) * 0.35 * yesil, H_)
    hsv[..., 0] = np.clip(H_, 0, 179); hsv[..., 1] = S2 * 255; hsv[..., 2] = V * 255
    return cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)


def akilli_odak(rgb, oran=9 / 16):
    """Boyutlandırma uzmanı: dikey kırpma penceresini (9:16) fotoğraf içinde kaydırıp
    en dolu yeri seçer — kenar yoğunluğu + zemin/arazi örtüsü birlikte puanlanır,
    sadece kenar merkezine bakan eski odak_x'ten daha isabetli. Dönen değer 0-1 arası merkez x."""
    h, w = rgb.shape[:2]
    kw = int(h * oran)
    if kw >= w: return 0.5
    k = min(1.0, 700.0 / max(h, w))
    sm = cv2.resize(rgb, (max(1, int(w * k)), max(1, int(h * k))), interpolation=cv2.INTER_AREA)
    sh, sw = sm.shape[:2]; skw = max(1, int(sh * oran))
    gri = cv2.cvtColor(sm, cv2.COLOR_RGB2GRAY)
    kenar = cv2.Canny(cv2.GaussianBlur(gri, (3, 3), 0), 60, 160).astype(np.float32) / 255.0
    hsv = cv2.cvtColor(sm, cv2.COLOR_RGB2HSV)
    Hh, S, V = hsv[..., 0].astype(np.float32), hsv[..., 1].astype(np.float32) / 255, hsv[..., 2].astype(np.float32) / 255
    zemin = (((Hh >= 25) & (Hh <= 90) & (S > 0.15)) | ((Hh < 25) & (S > 0.18) & (V < 0.85))).astype(np.float32)
    # kenar ve zemin kendi ortalamalarına bölünür: biri diğerini ezmesin (zemin her yerde çimse kenar karar verir)
    kenar_c, zemin_c = kenar.sum(0), zemin.sum(0)
    puan_sutun = kenar_c / max(kenar_c.mean(), 1e-3) + 0.8 * zemin_c / max(zemin_c.mean(), 1e-3)
    birikim = np.concatenate([[0], np.cumsum(puan_sutun)])
    en_iyi_x, en_iyi_p = sw // 2, -1.0
    for x0 in range(0, sw - skw + 1, max(1, sw // 120)):
        p = birikim[x0 + skw] - birikim[x0]
        p *= 1.0 - 0.10 * abs((x0 + skw / 2) / sw - 0.5) * 2
        if p > en_iyi_p: en_iyi_p, en_iyi_x = p, x0 + skw // 2
    if en_iyi_p < 1e-5: return 0.5                      # düz/boş fotoğraf: ortala
    return float(np.clip(en_iyi_x / sw, skw / 2 / sw, 1 - skw / 2 / sw))


def genis_aci(rgb, k=1.30):
    """Geniş açı yardımcısı (her resim için geçerli): yatay fotoğrafı dikey kadraja hazırlar.
    Merkez şerit BİREBİR korunur; üstteki gök ve alttaki zemin kenara doğru yumuşakça esnetilir
    (aksiyon kamerası SuperView mantığı). Hiçbir şey uydurulmaz, yalnız gerçek kare esner —
    böylece dikey kırpmada arazinin çok daha fazlası kadrajda kalır.
    Üst/alt bantlar yoğunsa (bina, ağaç detayı) esneme otomatik azaltılır; eğri bozulma olmaz."""
    h, w = rgb.shape[:2]
    # bant yoğunluğu: üst/alt %18 kenar yoğunluğuna göre O TARAFIN esnemesi ayrı ayrı kısılır
    # (sakin gök çok esner, binalı/eşyalı taraf az ya da hiç — yapı eğrilmez)
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    kenar = cv2.Canny(cv2.GaussianBlur(g, (3, 3), 0), 60, 160).astype(np.float32) / 255.0
    bant = max(1, int(h * 0.18))
    sakin = lambda e: float(np.clip(1.0 - (e - 0.015) / 0.045, 0.0, 1.0))
    k_ust = 1.0 + (k - 1.0) * sakin(kenar[:bant].mean())
    k_alt = 1.0 + (k - 1.0) * sakin(kenar[-bant:].mean())
    if k_ust <= 1.03 and k_alt <= 1.03: return rgb
    h2 = int(round(h * (k_ust + k_alt) / 2))
    # çıkış satırı u (0-1) -> kaynak satırı s(u): merkezde satırlar birebire yakın, kenara doğru esner;
    # üst ve alt yarının esneme katsayısı ayrı (asimetrik SuperView)
    u = (np.arange(h2, dtype=np.float32) + 0.5) / h2 - 0.5
    kk = np.where(u < 0, k_ust, k_alt).astype(np.float32)
    s = 0.5 + u * kk + 4.0 * (1.0 - kk) * u ** 3
    map_y = np.clip(s * h - 0.5, 0, h - 1).astype(np.float32)[:, None].repeat(w, 1)
    map_x = np.tile(np.arange(w, dtype=np.float32), (h2, 1))
    return cv2.remap(rgb, map_x, map_y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def dogal_canli(rgb):
    """Vibrance: soluk renkleri daha çok, zaten doygun renkleri az artırır (yeşil fosforlu olmasın)."""
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV).astype(np.float32)
    s = hsv[..., 1] / 255.0
    hsv[..., 1] = np.clip((s + 0.28 * s * (1 - s) * 2) * 255, 0, 255)
    return cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)


def ic_duzenle(rgb):
    """İÇ MEKÂN / VİLLA RENK DÜZENLEMESİ (emlak fotoğrafçısı ayarı, ölçerek, tek seferde):
    1) beyaz dengesi: açık-nötr yüzeylere (beyaz duvar, tavan, mermer) bakılır, renk kayması (yeşil/mavi/sarı) giderilir
    2) pozlama: ortalama parlaklık ~%60'a çekilir (karanlık oda aydınlanır, beyazlar patlamaz)
    3) kontrast: yalnız parlaklık kanalında hafif yerel kontrast (renk tonu değişmez)
    4) sıcaklık: çok hafif sıcak ton (davetkâr, sarıya kaçmaz)
    5) canlılık: yalnız zaten renkli yüzeylerde çok hafif; beyaz/gri yüzeye renk eklenmez
    Gerçekte olmayan hiçbir şey eklenmez."""
    f = rgb.astype(np.float32) / 255.0
    # 1) beyaz dengesi (nötr açık pikseller)
    mx, mn = f.max(2), f.min(2)
    notr = (mx > 0.55) & ((mx - mn) < 0.12 + 0.10 * mx)
    if notr.mean() > 0.02:
        ort = f[notr].mean(0)
        kaz = np.clip(ort.mean() / np.maximum(ort, 1e-3), 0.85, 1.18)
        f = f * kaz
    # 2) pozlama (parlaklık hedefi ~0.60, gamma ile; parlaklar korunur)
    Y = 0.299 * f[..., 0] + 0.587 * f[..., 1] + 0.114 * f[..., 2]
    ort = float(np.clip(Y.mean(), 0.05, 0.95))
    if ort < 0.58:
        g = float(np.clip(np.log(0.60) / np.log(ort), 0.55, 1.0))
        Yn = np.power(np.clip(Y, 1e-4, 1), g)
        f = f * (Yn / np.maximum(Y, 1e-4))[..., None]
    f = np.clip(f, 0, 1)
    # 3) yerel kontrast (L kanalı, düşük şiddet)
    lab = cv2.cvtColor((f * 255).astype(np.uint8), cv2.COLOR_RGB2LAB)
    L0 = lab[..., 0].copy()
    L1 = cv2.createCLAHE(clipLimit=1.15, tileGridSize=(8, 8)).apply(L0)
    lab[..., 0] = cv2.addWeighted(L0, 0.55, L1, 0.45, 0)
    # 4) sıcaklık: b kanalı hafif sarıya, a kanalına dokunulmaz
    lab[..., 2] = np.clip(lab[..., 2].astype(np.int16) + 3, 0, 255).astype(np.uint8)
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
    # 5) canlılık yalnız renkli yüzeylerde
    hsv = cv2.cvtColor(out, cv2.COLOR_RGB2HSV).astype(np.float32)
    S = hsv[..., 1] / 255.0
    hsv[..., 1] = np.clip((S + 0.12 * S * (1 - S) * np.clip((S - 0.15) / 0.15, 0, 1)) * 255, 0, 255)
    return cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)


def uygula(im, islemler):
    rgb = np.asarray(im.convert('RGB')).copy()
    for i in islemler:
        if i == 'dikey_duzelt':
            rgb, _ = dikey_duzelt(rgb)
        elif i == 'ton_dengele':
            rgb = ton_dengele(rgb)
        elif i == 'ufuk_duzelt':
            rgb = ufuk_duzelt(rgb)
        elif i == 'pus_gider':
            rgb = pus_gider(rgb)
        elif i == 'golge_ac':
            rgb = golge_ac(rgb)
        elif i == 'dogal_canli':
            rgb = dogal_canli(rgb)
        elif i == 'renk_uzmani':
            rgb = renk_uzmani(rgb)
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
        elif i == 'ic_aydinlat':
            rgb = ic_duzenle(rgb)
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
