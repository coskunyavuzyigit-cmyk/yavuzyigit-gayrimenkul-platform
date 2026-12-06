#!/usr/bin/env python3
"""360° sanal tur motoru — telefonla çekilmiş kare halkasından eşdikdörtgen (equirectangular) panorama.

Çekim (panel sihirbazı): oda ortasında, telefon dikey, kişi ayaklarıyla dönerken yön sensörü her ~22,5°'de bir kare
çeker. Her kare için sensörden yaw (sağa dönüş, derece), pitch (yukarı +), roll gelir.

Birleştirme (ücretsiz, açık kaynak: OpenCV + numpy; yapay zekâ yok):
  1) Görüş açısı (FOV) bilinmez: aday açılar denenir, komşu karelerin en iyi örtüştüğü açı seçilir.
  2) Sensör yaw/pitch hataları komşu kareler arası faz korelasyonuyla ölçülür; halka kapanış koşuluyla
     (toplam = 360°) en küçük kareler çözülür.
  3) Pozlama farkı (telefonun otomatik pozlaması): kareler arası kazanç dengelenir.
  4) Kareler kenara doğru sönen ağırlıklarla harmanlanır (dikiş görünmez, hayalet azalır).
  5) Çıktı: tam 2:1 eşdikdörtgen tuval + kapsanan dikey bant (görüntüleyici yalnız bu bandı gösterir:
     tavan/zemin uydurulmaz).
İç mekân aydınlatma (aydinlat): emlak fotoğrafçılığındaki HDR görünümü tek kareden — sözde pozlama dizisi
(Mertens birleştirme) + nötr yüzeylere göre beyaz dengesi + pencere koruması + hafif sıcaklık; sonra marka tonu.

Kullanım (komut satırı):  python tur_motor.py kareler.json cikis_klasoru
  kareler.json: {"kareler": [{"dosya": "k01.jpg", "yaw": 0, "pitch": 0, "roll": 0}, ...], "hfov": null}
Çıktı: panorama.jpg (bant, görüntüleyici için), panorama_tam.jpg (2:1, bant dışı koyu), kucuk.jpg, sonuc.json
"""
import json, math, os, sys

import cv2
import numpy as np

V = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(V), "video"))


# ---------------------------------------------------------------- geometri
def _rot(yaw, pitch, roll):
    """Dünya -> kamera dönüşü (derece). Dünya: x sağ, y yukarı, z ileri (yaw=0)."""
    y, p, r = map(math.radians, (yaw, pitch, roll))
    Ry = np.array([[math.cos(y), 0, -math.sin(y)], [0, 1, 0], [math.sin(y), 0, math.cos(y)]])   # sağa dönüş (+yaw)
    Rx = np.array([[1, 0, 0], [0, math.cos(p), -math.sin(p)], [0, math.sin(p), math.cos(p)]])  # yukarı bakış (+pitch)
    Rz = np.array([[math.cos(r), math.sin(r), 0], [-math.sin(r), math.cos(r), 0], [0, 0, 1]])
    return Rz @ Rx @ Ry


def _yonler(W, H, x0=0, x1=None, y0=0, y1=None):
    x1 = W if x1 is None else x1; y1 = H if y1 is None else y1
    lon = (np.arange(x0, x1, dtype=np.float32) + 0.5) / W * 2 * np.pi - np.pi
    lat = np.pi / 2 - (np.arange(y0, y1, dtype=np.float32) + 0.5) / H * np.pi
    lon, lat = np.meshgrid(lon, lat)
    return np.stack([np.cos(lat) * np.sin(lon), np.sin(lat), np.cos(lat) * np.cos(lon)], -1)


def kareyi_yerlestir(img, yaw, pitch, roll, hfov, W, H):
    """Kareyi W x H eşdikdörtgene izdüşür. Döner: (görüntü float32, ağırlık) — yalnız kapsadığı sütun/satır aralığı
    hesaplanır (hız). Ağırlık: kenarlara doğru sönen (harmanlama için)."""
    h, w = img.shape[:2]
    f = (w / 2) / math.tan(math.radians(hfov) / 2)
    vfov = 2 * math.degrees(math.atan((h / 2) / f))
    yari = math.hypot(hfov, vfov) / 2 + 2                      # kapsanan açısal yarıçap (pay ile)
    lat0, lat1 = max(-90, pitch - yari), min(90, pitch + yari)
    y0 = int(max(0, (90 - lat1) / 180 * H)); y1 = min(H, int((90 - lat0) / 180 * H) + 1)   # +1 payı H'yi aşmasın
    # sütun aralığı: yaw ± (yarı / cos(lat)) — kutuplara yakınsa hepsi
    if lat1 > 80 or lat0 < -80:
        araliklar = [(0, W)]
    else:
        gen = yari / max(0.2, math.cos(math.radians(max(abs(lat0), abs(lat1)))))
        a = (yaw - gen + 180) / 360 * W; b = (yaw + gen + 180) / 360 * W
        a, b = int(math.floor(a)), int(math.ceil(b))
        araliklar = [(a, b)] if 0 <= a and b <= W else [(a % W, W), (0, b % W)] if a < 0 or b > W else [(0, W)]
        if b - a >= W: araliklar = [(0, W)]
    R = _rot(yaw, pitch, roll)
    out = np.zeros((H, W, 3), np.float32); wt = np.zeros((H, W), np.float32)
    for xa, xb in araliklar:
        if xb <= xa: continue
        d = _yonler(W, H, xa, xb, y0, y1) @ R.T
        z = d[..., 2]
        ok = z > 1e-3
        u = np.where(ok, f * d[..., 0] / np.maximum(z, 1e-3) + w / 2, -1).astype(np.float32)
        v = np.where(ok, -f * d[..., 1] / np.maximum(z, 1e-3) + h / 2, -1).astype(np.float32)
        parca = cv2.remap(img, u, v, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0).astype(np.float32)
        # kenara doğru sönen ağırlık (iki yönlü üçgen, 3. kuvvet: dikiş bölgesi dar, hayalet az)
        ku = np.clip(np.minimum(u, w - 1 - u) / (w / 2), 0, 1); kv = np.clip(np.minimum(v, h - 1 - v) / (h / 2), 0, 1)
        ag = np.where(ok & (u >= 0) & (u < w - 1) & (v >= 0) & (v < h - 1), (ku * kv) ** 3, 0).astype(np.float32)
        out[y0:y1, xa:xb] = parca; wt[y0:y1, xa:xb] = ag
    return out, wt


def perspektif(eq, yaw, pitch, roll, hfov, w, h):
    """Eşdikdörtgenden düz (perspektif) görüntü — sentetik test ve tur videosu için."""
    H, W = eq.shape[:2]
    f = (w / 2) / math.tan(math.radians(hfov) / 2)
    xs, ys = np.meshgrid(np.arange(w, dtype=np.float32) - w / 2 + 0.5, h / 2 - np.arange(h, dtype=np.float32) - 0.5)
    d = np.stack([xs, ys, np.full_like(xs, f)], -1)
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    d = d @ _rot(yaw, pitch, roll)                             # kamera -> dünya
    lon = np.arctan2(d[..., 0], d[..., 2]); lat = np.arcsin(np.clip(d[..., 1], -1, 1))
    mx = ((lon + np.pi) / (2 * np.pi) * W - 0.5).astype(np.float32)
    my = ((np.pi / 2 - lat) / np.pi * H - 0.5).astype(np.float32)
    return cv2.remap(eq, mx % W, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


# ---------------------------------------------------------------- hizalama
def _gri(x): return cv2.cvtColor(np.clip(x, 0, 255).astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32)


def _cift_olc(A, wa, B, wb):
    """İki yerleşik kare arasındaki kayma (dx, dy piksel) ve örtüşme hatası — faz korelasyonu, örtüşme kutusunda."""
    m = (wa > 1e-5) & (wb > 1e-5)          # geçerli örtüşme (kenar ağırlığı düşük olsa da; tavan turu kenarda örtüşür)
    if m.sum() < 400: return 0.0, 0.0, None
    ys, xs = np.where(m)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    ga, gb = _gri(A[y0:y1, x0:x1]), _gri(B[y0:y1, x0:x1])
    mm = m[y0:y1, x0:x1].astype(np.float32)
    ga = (ga - ga[mm > 0].mean()) * mm; gb = (gb - gb[mm > 0].mean()) * mm
    pen = cv2.createHanningWindow((ga.shape[1], ga.shape[0]), cv2.CV_32F) if min(ga.shape) > 8 else None
    (dx, dy), guven = cv2.phaseCorrelate(gb, ga, pen)        # B'yi A'ya oturtan kayma
    hata = float(np.abs(ga - gb)[mm > 0].mean())
    return float(dx), float(dy), hata


def hizala(kareler, hfov, W=1024, tur=2):
    """Sensör yaw/pitch'lerini düzeltir. kareler: [{img, yaw, pitch, roll}] (küçük boy). Döner: düzeltilmiş liste, toplam hata."""
    n = len(kareler); H = W // 2
    yaw = np.array([k["yaw"] for k in kareler], float); pit = np.array([k["pitch"] for k in kareler], float)
    hata_top = None
    for _ in range(tur):
        yer = [kareyi_yerlestir(k["img"], yaw[i], pit[i], k["roll"], hfov, W, H) for i, k in enumerate(kareler)]
        dX, dY, hatalar = [], [], []
        for i in range(n):
            j = (i + 1) % n
            dx, dy, h = _cift_olc(*yer[i], *yer[j])
            dX.append(dx * 360 / W); dY.append(-dy * 180 / H); hatalar.append(h if h is not None else 60.0)
        hata_top = float(np.mean(hatalar))
        # en küçük kareler: (c_j - c_i) = d_ij (ölçülen kayma = j.nin i.ye göre sensör hatasının tersi), c_0 = 0
        A = np.zeros((n + 1, n)); by = np.zeros(n + 1); bp = np.zeros(n + 1)
        for i in range(n):
            j = (i + 1) % n
            A[i, j] += 1; A[i, i] -= 1; by[i] = dX[i]; bp[i] = dY[i]
        A[n, 0] = 1
        cy = np.linalg.lstsq(A, by, rcond=None)[0]; cp = np.linalg.lstsq(A, bp, rcond=None)[0]
        yaw = yaw + np.clip(cy, -12, 12); pit = pit + np.clip(cp, -8, 8)
    return yaw, pit, hata_top


def fov_bul(kareler, adaylar=(42, 48, 54, 60, 66, 74, 84, 96, 108), ust=None):
    """Telefonun kamera görüş açısı bilinmez (tarayıcı EXIF vermez): her aday için hizalama hatası ölçülür.
    Tavan turu (ust) varsa onun hatası da eklenir: iki halka birlikte yanlış açıda oturamaz (tahmin güçlenir)."""
    def hata(a):
        h = hizala(kareler, a, W=768, tur=1)[2]
        if ust: h += hizala(ust, a, W=768, tur=1)[2]
        return h
    sonuc = sorted((hata(a), a) for a in adaylar)
    en = sonuc[0][1]
    ince = [(hata(a), a) for a in np.arange(en - 4, en + 4.1, 2)]      # en iyinin çevresinde ince arama
    return float(min(ince)[1]), sonuc


# ---------------------------------------------------------------- birleştirme
def birlestir(kareler_tam, hfov=None, W=4096, log=print):
    """kareler_tam: [{img (RGB uint8), yaw, pitch, roll}]. Döner: (eq RGB uint8, kapsama maskesi, bilgi dict)."""
    if len(kareler_tam) < 6: raise ValueError(f"{len(kareler_tam)} kare az; en az 6 gerekir")
    kucuk = []
    for k in kareler_tam:
        h, w = k["img"].shape[:2]; s = 640 / max(h, w)
        kucuk.append({**k, "img": cv2.resize(k["img"], (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)})
    # HALKALAR: ana tur (göz hizası) + isteğe bağlı "tavan turu" (telefon ~45° yukarı). Pitch'e göre ayrılır.
    ust_mu = [k["pitch"] >= 22 for k in kucuk]
    ana = [i for i, u in enumerate(ust_mu) if not u]; ust = [i for i, u in enumerate(ust_mu) if u]
    if len(ana) < 6: ana, ust = list(range(len(kucuk))), []          # tek halka gibi davran
    if len(ust) < 6: ust = []                                         # tavan turu yarımsa kullanılmaz
    if not hfov:
        hfov, denemeler = fov_bul([kucuk[i] for i in ana], ust=[kucuk[i] for i in ust] or None)
        log(f"görüş açısı tahmini: {hfov:.0f}°")
    # yana yatma (roll) işareti tarayıcıdan tarayıcıya değişebilir: iki işaret denenir, iyi oturan seçilir
    if any(abs(kucuk[i]["roll"]) > 0.8 for i in ana):
        ak = [kucuk[i] for i in ana]
        ters = [{**k, "roll": -k["roll"]} for k in ak]
        if hizala(ters, hfov, W=768, tur=1)[2] < 0.9 * hizala(ak, hfov, W=768, tur=1)[2]:   # yalnız belirgin iyileşmede
            log("roll işareti ters çevrildi")
            kucuk = [{**k, "roll": -k["roll"]} for k in kucuk]; kareler_tam = [{**k, "roll": -k["roll"]} for k in kareler_tam]
    n = len(kucuk)
    yaw = np.array([k["yaw"] for k in kucuk], float); pit = np.array([k["pitch"] for k in kucuk], float)
    y_a, p_a, hata = hizala([kucuk[i] for i in ana], hfov, W=1024, tur=3)
    yaw[ana] = y_a; pit[ana] = p_a
    log(f"hizalama hatası: {hata:.1f}" + (f" (ana tur {len(ana)} kare, tavan turu {len(ust)} kare)" if ust else ""))
    if ust:
        y_u, p_u, h_u = hizala([kucuk[i] for i in ust], hfov, W=1024, tur=2)
        yaw[ust] = y_u; pit[ust] = p_u
        # tavan turunu ana tura oturt: her üst kare en yakın açılı ana kareyle örtüşür; ortanca kayma uygulanır
        Wk = 1024; Hk = Wk // 2; dxs, dys = [], []
        for i in ust:
            j = min(ana, key=lambda a: abs(((yaw[a] - yaw[i] + 180) % 360) - 180))
            A_ = kareyi_yerlestir(kucuk[j]["img"], yaw[j], pit[j], kucuk[j]["roll"], hfov, Wk, Hk)
            B_ = kareyi_yerlestir(kucuk[i]["img"], yaw[i], pit[i], kucuk[i]["roll"], hfov, Wk, Hk)
            dx, dy, h_ = _cift_olc(*A_, *B_)
            if h_ is not None: dxs.append(dx * 360 / Wk); dys.append(-dy * 180 / Hk)
        if len(dxs) >= 3:
            yaw[ust] += float(np.clip(np.median(dxs), -15, 15)); pit[ust] += float(np.clip(np.median(dys), -10, 10))
            log(f"tavan turu oturtuldu ({len(dxs)} çift): yaw {np.median(dxs):+.1f}°, pitch {np.median(dys):+.1f}°")
        else:
            log("tavan turu ana tura oturtulamadı (örtüşme az); yalnız ana tur kullanılıyor"); ust = []
    kullan = sorted(ana + ust)
    H = W // 2
    yer = {i: kareyi_yerlestir(kareler_tam[i]["img"].astype(np.float32), yaw[i], pit[i], kareler_tam[i]["roll"], hfov, W, H) for i in kullan}
    # kazanç dengeleme (otomatik pozlama farkı): örtüşen her çiftte ortalama parlaklıklar eşitlenir
    idx = {i: k for k, i in enumerate(kullan)}; m_ = len(kullan); A, b = [], []
    ciftler = [(ana[k], ana[(k + 1) % len(ana)]) for k in range(len(ana))] + \
              ([(ust[k], ust[(k + 1) % len(ust)]) for k in range(len(ust))] if ust else []) + \
              [(i, min(ana, key=lambda a: abs(((yaw[a] - yaw[i] + 180) % 360) - 180))) for i in ust]
    for i, j in ciftler:
        m = (yer[i][1] > 0.05) & (yer[j][1] > 0.05)
        if m.sum() > 500:
            li, lj = yer[i][0][m].mean(), yer[j][0][m].mean()
            r = np.zeros(m_); r[idx[i]] = li; r[idx[j]] = -lj; A.append(r); b.append(0)
    for k in range(m_):
        r = np.zeros(m_); r[k] = 0.15 * 128; A.append(r); b.append(0.15 * 128)   # kazancı 1'e yakın tut
    g = np.clip(np.linalg.lstsq(np.array(A), np.array(b, float), rcond=None)[0], 0.6, 1.6) if A else np.ones(m_)
    yer = [yer[i] for i in kullan]
    top = np.zeros((H, W, 3), np.float32); wt = np.zeros((H, W), np.float32)
    for (im, w_), gi in zip(yer, g):
        top += im * gi * w_[..., None]; wt += w_
    kapsama = wt > 1e-4
    eq = np.where(kapsama[..., None], top / np.maximum(wt, 1e-6)[..., None], 0)
    eq = np.clip(eq, 0, 255).astype(np.uint8)
    satir = np.where(kapsama.mean(1) > 0.97)[0]                 # neredeyse tam kapsanan satırlar
    bant = (int(satir.min()), int(satir.max()) + 1) if len(satir) else (0, 0)
    bilgi = {"hfov": round(float(hfov), 1), "hata": round(float(hata), 2), "kazanc": [round(float(x), 3) for x in g],
             "yaw": [round(float(x), 2) for x in yaw], "pitch": [round(float(x), 2) for x in pit], "tavan_turu": len(ust),
             "bant": bant, "bant_derece": [round(90 - bant[0] / H * 180, 1), round(90 - bant[1] / H * 180, 1)],
             "halka_kapali": bool(kapsama[(bant[0] + bant[1]) // 2].all()) if bant[1] > bant[0] else False}
    return eq, kapsama, bilgi


# ---------------------------------------------------------------- iç mekân aydınlatma
def aydinlat(rgb, maske=None):
    """EMLAKTA EN ÇOK KULLANILAN İÇ MEKÂN DÜZENLEMESİ (HDR görünümü), tek kareden:
      sözde pozlama dizisi (aydınlık / normal / koyu) -> Mertens birleştirme: karanlık köşeler açılır,
      pencere dışı yanmaz; nötr açık yüzeylere göre beyaz dengesi (ampul sarılığı alınır); hafif yerel kontrast;
      çok hafif sıcaklık. Uydurma yok; yalnız ton. maske: kapsanan alan (siyah boşluk ölçüme girmez)."""
    f = rgb.astype(np.float32) / 255.0
    m = maske if maske is not None else np.ones(f.shape[:2], bool)
    # 1) beyaz dengesi
    mx, mn = f.max(2), f.min(2)
    notr = m & (mx > 0.5) & (mx < 0.97) & ((mx - mn) < 0.10 + 0.10 * mx)
    if notr.mean() > 0.01:
        ort = f[notr].mean(0); f = f * np.clip(ort.mean() / np.maximum(ort, 1e-3), 0.85, 1.18)
    f = np.clip(f, 0, 1)
    # 2) sözde pozlama dizisi + Mertens (OpenCV, ücretsiz)
    Y = 0.299 * f[..., 0] + 0.587 * f[..., 1] + 0.114 * f[..., 2]
    ort = float(np.clip(Y[m].mean() if m.any() else 0.5, 0.05, 0.9))
    acik = np.power(f, 0.55 if ort < 0.35 else 0.7)              # gölgeler açık
    koyu = np.power(f, 1.35)                                     # parlaklar (pencere) detaylı
    seri = [(np.clip(x, 0, 1) * 255).astype(np.uint8) for x in (koyu, f, acik)]
    hdr = cv2.createMergeMertens(contrast_weight=1.0, saturation_weight=0.8, exposure_weight=1.0).process(seri)
    hdr = np.clip(hdr, 0, 1)
    # parlaklık hedefi ~0.58 (aydınlık ama patlamamış)
    Yh = 0.299 * hdr[..., 0] + 0.587 * hdr[..., 1] + 0.114 * hdr[..., 2]
    o2 = float(np.clip(Yh[m].mean() if m.any() else 0.5, 0.05, 0.95))
    if o2 < 0.56:
        g = float(np.clip(math.log(0.58) / math.log(o2), 0.6, 1.0))
        Yn = np.power(np.clip(Yh, 1e-4, 1), g); hdr = hdr * (Yn / np.maximum(Yh, 1e-4))[..., None]
    hdr = np.clip(hdr, 0, 1)
    # 3) yerel kontrast (yalnız parlaklık) + 4) hafif sıcaklık
    lab = cv2.cvtColor((hdr * 255).astype(np.uint8), cv2.COLOR_RGB2LAB)
    L0 = lab[..., 0].copy(); L1 = cv2.createCLAHE(clipLimit=1.2, tileGridSize=(8, 8)).apply(L0)
    lab[..., 0] = cv2.addWeighted(L0, 0.6, L1, 0.4, 0)
    lab[..., 2] = np.clip(lab[..., 2].astype(np.int16) + 2, 0, 255).astype(np.uint8)
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
    try:
        import renk                                              # marka tonu (videolarla aynı görünüm)
        out = renk.dizi(out, beyaz=False)
    except Exception:
        pass
    if maske is not None: out[~maske] = 0
    return out


# ---------------------------------------------------------------- komut satırı
def main(liste, cikis):
    j = json.load(open(liste, encoding="utf-8")); kok = os.path.dirname(os.path.abspath(liste))
    kareler = []
    for k in j["kareler"]:
        im = cv2.imread(os.path.join(kok, k["dosya"]), cv2.IMREAD_COLOR)
        if im is None: continue
        kareler.append({"img": cv2.cvtColor(im, cv2.COLOR_BGR2RGB), "yaw": float(k.get("yaw", 0)),
                        "pitch": float(k.get("pitch", 0)), "roll": float(k.get("roll", 0))})
    os.makedirs(cikis, exist_ok=True)
    eq, kaps, bilgi = birlestir(kareler, j.get("hfov"))
    eq = aydinlat(eq, kaps)
    b0, b1 = bilgi["bant"]
    cv2.imwrite(os.path.join(cikis, "panorama_tam.jpg"), cv2.cvtColor(eq, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
    bant = eq[b0:b1]
    cv2.imwrite(os.path.join(cikis, "panorama.jpg"), cv2.cvtColor(bant, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
    kh = 512; kw = int(bant.shape[1] * kh / max(1, bant.shape[0]))
    cv2.imwrite(os.path.join(cikis, "kucuk.jpg"), cv2.cvtColor(cv2.resize(bant, (min(kw, 2048), kh)), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 82])
    H, W = eq.shape[:2]
    bilgi["panoData"] = {"fullWidth": W, "fullHeight": H, "croppedWidth": W, "croppedHeight": b1 - b0, "croppedX": 0, "croppedY": b0}
    # kalite kararı: halka kapanmadıysa ya da bant çok darsa yeniden çekim önerilir
    sebep = []
    if not bilgi["halka_kapali"]: sebep.append("360° tamamlanmadı: dönüşte boşluk kaldı (tam tur dönün)")
    if (b1 - b0) < H * 0.22: sebep.append("dikey kapsama dar: telefonu dik ve göğüs hizasında tutun")
    if bilgi["hata"] > 28: sebep.append("kareler birbirine oturmadı: çok hızlı dönülmüş ya da telefon yer değiştirmiş")
    bilgi["yeniden_cek"] = sebep
    json.dump(bilgi, open(os.path.join(cikis, "sonuc.json"), "w"), ensure_ascii=False, indent=1)
    print(json.dumps({k: bilgi[k] for k in ("hfov", "hata", "bant_derece", "halka_kapali", "yeniden_cek")}, ensure_ascii=False))
    return bilgi


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
