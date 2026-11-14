"""Panelden eklenen "uydudan drone fotoğrafı"nı 3B açılışın yakın plan karolarına yerleştirir.

Girdi: TKGM parseli (GeoJSON), parsel çizgisiz temiz görüntü (…uydu-drone-<zaman>.temiz.jpg) ve aynı boyutta
parsel maskesi (…maske.png; panel aracı parsel çizgisini ayrı katmanda tuttuğu için elde var).

1. Maskeden parsel sınırı (çizginin ortası) çıkarılır.
2. TKGM parseli z20 küresel piksel koordinatına (Web Mercator) çevrilir.
3. Şekil eşleştirme: alan oranından ölçek, ağırlık merkezinden kayma, 0-359° kaba açı taraması; en iyi 8 açı
   aynalamasız benzerlik-ICP (Umeyama) ile incelenir. Simetrik parselde (kare, paralelkenar) eşit iyi oturan açılardan
   kuzeye en yakını seçilir (Google Earth varsayılanı kuzey yukarı). Son olarak bozulması küçükse hafif afin incelik.
4. Hata payı büyükse HİÇBİR ŞEY yazılmaz (eski Esri/Real-ESRGAN karolarıyla devam) — video asla bozulmaz.
5. z19/z20 karoları: görüntü kenarlarında (%8 bant) eski karoya yumuşakça karışır.

Kullanım: python uydu_yerlestir.py parsel.geojson temiz.jpg maske.png karo_klasoru [rapor.json]
          python uydu_yerlestir.py parsel.geojson ham.jpg --sari karo_klasoru [rapor.json]
            (--sari: panelin "Yapay zekâ ile 3B drone görünümü" çıktısı; maske görüntüdeki SARI parsel çerçevesinden
             çıkarılır, çerçeve rötuşla silinir. Eğik açılı görsel parsele oturmaz → hata payı denetimi atlar.)
Çıktı (stdout + rapor): {"kullanildi": bool, "neden": str, "hata_orani": float, ...}
"""
import io, json, math, os, sys, urllib.request
import cv2
import numpy as np

Z = 20
HATA_SINIRI = 0.035      # ortalama sınır uzaklığı / parsel boyu
EN_KOTU_SINIR = 0.12     # en uzak nokta / parsel boyu


def kuresel(lon, lat, z=Z):
    n = 256 * 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def kuresel_ters(x, y, z):
    n = 256 * 2 ** z
    return x / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))


def parsel_halkasi(geo):
    g = geo.get("geometry", geo) if isinstance(geo, dict) else geo
    if g.get("type") == "FeatureCollection": g = g["features"][0]["geometry"]
    if g.get("type") == "Feature": g = g["geometry"]
    hal = g["coordinates"][0][0] if g["type"] == "MultiPolygon" else g["coordinates"][0]
    return np.array([kuresel(p[0], p[1]) for p in hal], np.float64)


def esit_ornekle(p, n=240):
    p = np.vstack([p, p[:1]]) if not np.allclose(p[0], p[-1]) else p
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    t = np.linspace(0, d[-1], n, endpoint=False)
    return np.c_[np.interp(t, d, p[:, 0]), np.interp(t, d, p[:, 1])]


def alan(p):
    x, y = p[:, 0], p[:, 1]
    return abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2


def maske_siniri(maske):
    """Çizgi maskesinden parsel bölgesi ve çizginin ortasından geçen sınır (piksel)."""
    m = (maske > 127).astype(np.uint8)
    kont, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not kont: return None, None
    k = max(kont, key=cv2.contourArea)
    dolu = np.zeros_like(m); cv2.drawContours(dolu, [k], -1, 1, -1)
    if dolu.sum() < 400: return None, None
    cevre = cv2.arcLength(k, True)
    kalin = max(1.0, float((m & dolu).sum()) / max(cevre, 1))             # çizgi kalınlığı tahmini
    r = max(1, int(round(kalin / 2)))
    orta = cv2.erode(dolu, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
    kont2, _ = cv2.findContours(orta, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not kont2: return None, None
    k2 = max(kont2, key=cv2.contourArea)
    return k2[:, 0, :].astype(np.float64), orta


def eslestir(geo_px, sinir_px, boyut, uyum=None):
    """geo (z20 piksel) → görüntü pikseli afin dönüşüm; (A, ortalama hata, en kötü hata, bozulma, açı) döner.
    uyum(A) verilirse (görüntü ile mevcut Esri karolarının benzerliği, büyük = iyi) simetrik parsellerde
    eşit oturan açılar arasından o seçilir; yoksa kuzeye en yakını."""
    h, w = boyut
    cizgi = np.full((h, w), 255, np.uint8)
    cv2.polylines(cizgi, [sinir_px.astype(np.int32)], True, 0, 1)
    uzak, etiket = cv2.distanceTransformWithLabels(cizgi, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    sifir = np.argwhere(cizgi == 0)  # (y, x) — etiket numarası sırasıyla
    yakin = np.zeros((len(sifir) + 1, 2)); yakin[1:] = sifir[:, ::-1]

    # Küresel z20 koordinatları ~1e8 büyüklükte: hesap parsel merkezine göre kaydırılmış koordinatlarda yapılır.
    gm = geo_px.mean(0)
    g = esit_ornekle(geo_px - gm)
    s = math.sqrt(alan(sinir_px) / max(alan(geo_px), 1e-9))
    im_ = sinir_px.mean(0)

    def uygula(M):
        return g @ M[:, :2].T + M[:, 2]

    def puan(M):
        qi = np.clip(np.round(uygula(M)).astype(int), [0, 0], [w - 1, h - 1])
        return float(uzak[qi[:, 1], qi[:, 0]].mean())

    def benzerlik(th):
        c, sn = math.cos(th), math.sin(th)
        return np.c_[s * np.array([[c, -sn], [sn, c]]), im_]

    X = np.c_[g, np.ones(len(g))]

    def en_yakinlar(M):
        qi = np.clip(np.round(uygula(M)).astype(int), [0, 0], [w - 1, h - 1])
        return yakin[etiket[qi[:, 1], qi[:, 0]]]

    def umeyama(P, Q):
        """P→Q benzerlik dönüşümü (dönme + tek ölçek + kayma, aynalama YOK)."""
        mp, mq = P.mean(0), Q.mean(0); Pc, Qc = P - mp, Q - mq
        U_, S, Vt = np.linalg.svd(Qc.T @ Pc / len(P))
        D = np.diag([1, np.sign(np.linalg.det(U_ @ Vt))])
        R = U_ @ D @ Vt
        sc = np.trace(np.diag(S) @ D) / max((Pc ** 2).sum() / len(P), 1e-12)
        return np.c_[sc * R, mq - sc * R @ mp]

    def icp(M, n=30):
        for _ in range(n): M = umeyama(g, en_yakinlar(M))
        return M, puan(M)

    # 1° adımla kaba tarama → yerel en iyi 8 açı → her biri benzerlik-ICP ile incelenir
    kaba = np.array([puan(benzerlik(math.radians(d))) for d in range(360)])
    yerel = [d for d in range(360) if kaba[d] <= kaba[(d - 1) % 360] and kaba[d] <= kaba[(d + 1) % 360]]
    yerel = sorted(yerel, key=lambda d: kaba[d])[:8]
    sonuclar = [(d,) + icp(benzerlik(math.radians(d))) for d in yerel]
    en_iyi = min(p for _, _, p in sonuclar)
    # Simetrik parsellerde birden çok açı eşit iyi oturur: Google Earth varsayılanı kuzey yukarı → kuzeye en yakını
    esit = [(d, M, p) for d, M, p in sonuclar if p <= en_iyi * 1.3 + 0.5]
    def kuzey_farki(M):
        aci = math.degrees(math.atan2(M[1, 0], M[0, 0])) % 360
        return min(aci, 360 - aci)
    # aynı yöne düşen adaylar tekilleştirilir (ICP farklı başlangıçlardan aynı yere yakınsar)
    tek = []
    for t in sorted(esit, key=lambda t: t[2]):
        a_ = math.degrees(math.atan2(t[1][1, 0], t[1][0, 0])) % 360
        if all(min(abs(a_ - b_), 360 - abs(a_ - b_)) > 10 for b_, _ in tek): tek.append((a_, t))
    if len(tek) > 1 and uyum is not None:
        tam = lambda M_: np.c_[M_[:, :2], M_[:, 2] - M_[:, :2] @ gm]
        puanlar = [(uyum(tam(t[1])), t) for _, t in tek]
        puanlar.sort(key=lambda x: -x[0])
        if puanlar[0][0] - puanlar[1][0] > 0.05:                            # açık ara farkla zemine uyan
            d, M, _ = puanlar[0][1]
        else:
            d, M, _ = min((t for _, t in tek), key=lambda t: kuzey_farki(t[1]))
    else:
        d, M, _ = min((t for _, t in tek), key=lambda t: kuzey_farki(t[1]))
    d = round(math.degrees(math.atan2(M[1, 0], M[0, 0])) % 360) % 360
    # Son incelik: hafif afin (eğik çekim/izdüşüm farkı) — yalnız aynalama yoksa ve bozulma küçükse kabul
    Mb = M
    for _ in range(10):
        Ma = np.linalg.lstsq(X, en_yakinlar(Mb), rcond=None)[0].T
        Mb = Ma
    sv_a = np.linalg.svd(Mb[:, :2], compute_uv=False)
    if np.linalg.det(Mb[:, :2]) > 0 and sv_a[0] / max(sv_a[1], 1e-9) < 1.15 and puan(Mb) < puan(M):
        M = Mb
    qi = np.clip(np.round(uygula(M)).astype(int), [0, 0], [w - 1, h - 1])
    hata = uzak[qi[:, 1], qi[:, 0]]
    A = np.c_[M[:, :2], M[:, 2] - M[:, :2] @ gm]                           # küresel koordinata geri çevir
    # afin bozulma denetimi: iki eksenin ölçeği birbirine yakın olmalı (yukarıdan bakış)
    sv = np.linalg.svd(A[:, :2], compute_uv=False)
    return A, float(hata.mean()), float(hata.max()), float(sv[0] / max(sv[1], 1e-9)), d


def zemin_uyumu_yap(im, klasor, z=19):
    """Görüntüyü z19'da mevcut karolarla (Esri/Real-ESRGAN) karşılaştıran ölçüt: yapı (kenar) korelasyonu, -1..1."""
    gri = cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2)
    h, w = gri.shape
    def uyum(A):
        Ai = cv2.invertAffineTransform(A.astype(np.float64))
        k = 2 ** (Z - z)
        gk = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float64) @ Ai[:, :2].T + Ai[:, 2]
        x0, y0 = int(gk[:, 0].min() / k // 256), int(gk[:, 1].min() / k // 256)
        x1, y1 = int(gk[:, 0].max() / k // 256), int(gk[:, 1].max() / k // 256)
        if (x1 - x0 + 1) * (y1 - y0 + 1) > 120: return 0.0
        mozaik = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32); var = np.zeros_like(mozaik, bool)
        for tx in range(x0, x1 + 1):
            for ty in range(y0, y1 + 1):
                yol = os.path.join(klasor, str(z), str(tx), f"{ty}.jpg")
                t = cv2.imread(yol, cv2.IMREAD_GRAYSCALE) if os.path.exists(yol) else None
                if t is None: continue
                sl = np.s_[(ty - y0) * 256:(ty - y0 + 1) * 256, (tx - x0) * 256:(tx - x0 + 1) * 256]
                mozaik[sl] = cv2.GaussianBlur(t.astype(np.float32), (0, 0), 2); var[sl] = True
        if var.sum() < 5000: return 0.0
        ys, xs = np.mgrid[0:mozaik.shape[0], 0:mozaik.shape[1]].astype(np.float32)
        gx, gy = (x0 * 256 + xs + 0.5) * k, (y0 * 256 + ys + 0.5) * k
        mx = (A[0, 0] * gx + A[0, 1] * gy + A[0, 2]).astype(np.float32)
        my = (A[1, 0] * gx + A[1, 1] * gy + A[1, 2]).astype(np.float32)
        ic = (mx >= 0) & (my >= 0) & (mx < w - 1) & (my < h - 1) & var
        if ic.sum() < 5000: return 0.0
        g2 = cv2.remap(gri, mx, my, cv2.INTER_LINEAR)
        def kenar(a): return np.hypot(cv2.Sobel(a, cv2.CV_32F, 1, 0), cv2.Sobel(a, cv2.CV_32F, 0, 1))
        a_, b_ = kenar(mozaik)[ic], kenar(g2)[ic]
        a_ = (a_ - a_.mean()) / (a_.std() + 1e-6); b_ = (b_ - b_.mean()) / (b_.std() + 1e-6)
        return float((a_ * b_).mean())
    return uyum


def sari_cerceve(im):
    """Yapay zekâ görselindeki parlak sarı parsel çerçevesi → (maske, çerçevesi silinmiş görüntü)."""
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
    # Çerçeve rengi #FFD400 çok parlak ve doygundur (S, V ≈ 255); sarımsı çimen/kum çok daha koyudur (V ≈ 140-170).
    m = cv2.inRange(hsv, (20, 190, 215), (32, 255, 255))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    # Çerçeve: pikselleri kutunun kenar bandında toplanır ve dört kenarı da kaplar (dolu sarı leke değil)
    sayi, etiket, ist, _ = cv2.connectedComponentsWithStats(m, 8)
    en_iyi, en_iyi_puan = 0, 0.0
    for i in range(1, sayi):
        x, y, w, h, a = ist[i]
        if w < 12 or h < 12: continue
        parca = etiket[y:y + h, x:x + w] == i
        t = max(3, int(0.15 * min(w, h)))
        bant = np.zeros_like(parca); bant[:t, :] = True; bant[-t:, :] = True; bant[:, :t] = True; bant[:, -t:] = True
        kenarda = (parca & bant).sum() / float(a)
        kapsama = min(parca[:t, :].any(0).mean(), parca[-t:, :].any(0).mean(), parca[:, :t].any(1).mean(), parca[:, -t:].any(1).mean())
        if kenarda < 0.6 or kapsama < 0.6: continue
        if w * h > en_iyi_puan: en_iyi, en_iyi_puan = i, float(w * h)
    if not en_iyi: return None, None
    maske = np.where(etiket == en_iyi, 255, 0).astype(np.uint8)
    sil = cv2.dilate(maske, np.ones((5, 5), np.uint8))
    temiz = cv2.inpaint(im, sil, 5, cv2.INPAINT_TELEA)
    return maske, temiz


def esri_karo(z, x, y):
    """Net karo yoksa zemin: Esri z18 karosundan büyütülmüş parça."""
    k = 2 ** (z - 18); x18, y18 = x // k, y // k
    url = f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/{y18}/{x18}"
    b = cv2.imdecode(np.frombuffer(urllib.request.urlopen(url, timeout=30).read(), np.uint8), cv2.IMREAD_COLOR)
    b = cv2.resize(b, (256 * k, 256 * k), interpolation=cv2.INTER_CUBIC)
    i, j = x - x18 * k, y - y18 * k
    return b[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256]


def karolari_yaz(im, A, klasor):
    h, w = im.shape[:2]
    Ai = cv2.invertAffineTransform(A.astype(np.float64))                  # görüntü → z20 piksel
    koseler = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float64)
    gk = koseler @ Ai[:, :2].T + Ai[:, 2]
    # kenar yumuşatma: görüntü kenarından içe %8
    pay = max(8, int(0.08 * min(w, h)))
    alfa = np.ones((h, w), np.float32)
    alfa[:pay, :] *= np.linspace(0, 1, pay)[:, None]; alfa[-pay:, :] *= np.linspace(1, 0, pay)[:, None]
    alfa[:, :pay] *= np.linspace(0, 1, pay)[None, :]; alfa[:, -pay:] *= np.linspace(1, 0, pay)[None, :]
    alfa = alfa ** 1.5
    yazilan = 0
    for z in (20, 19):
        k = 2 ** (Z - z)
        x0, y0 = int(gk[:, 0].min() / k // 256), int(gk[:, 1].min() / k // 256)
        x1, y1 = int(gk[:, 0].max() / k // 256), int(gk[:, 1].max() / k // 256)
        if (x1 - x0 + 1) * (y1 - y0 + 1) > 900: raise RuntimeError("görüntü çok geniş alan kaplıyor")
        for tx in range(x0, x1 + 1):
            for ty in range(y0, y1 + 1):
                # karo pikseli (z) → z20 küresel → görüntü pikseli
                xs, ys = np.meshgrid(np.arange(256) + 0.5, np.arange(256) + 0.5)
                gx, gy = (tx * 256 + xs) * k, (ty * 256 + ys) * k
                mx = (A[0, 0] * gx + A[0, 1] * gy + A[0, 2]).astype(np.float32)
                my = (A[1, 0] * gx + A[1, 1] * gy + A[1, 2]).astype(np.float32)
                a = cv2.remap(alfa, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
                if a.max() <= 0.001: continue
                parca = cv2.remap(im, mx, my, cv2.INTER_LANCZOS4 if z == 20 else cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
                yol = os.path.join(klasor, str(z), str(tx), f"{ty}.jpg")
                zemin = cv2.imread(yol) if os.path.exists(yol) else None
                if zemin is None:
                    try: zemin = esri_karo(z, tx, ty)
                    except Exception: zemin = None
                if zemin is None:
                    if a.min() < 0.99: continue          # zemin yok: kenar karosu yazılmaz (alttaki Esri katmanı görünür)
                    zemin = parca
                a3 = a[..., None]
                sonuc = parca.astype(np.float32) * a3 + zemin.astype(np.float32) * (1 - a3)
                os.makedirs(os.path.dirname(yol), exist_ok=True)
                cv2.imwrite(yol, np.clip(sonuc, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])
                yazilan += 1
    return yazilan, gk


def main():
    geo_yol, temiz_yol, maske_yol, klasor = sys.argv[1:5]
    rapor_yol = sys.argv[5] if len(sys.argv) > 5 else None
    rapor = {"kullanildi": False}
    try:
        geo_px = parsel_halkasi(json.load(open(geo_yol)))
        im = cv2.imread(temiz_yol, cv2.IMREAD_COLOR)
        if maske_yol == "--sari":
            if im is None: raise RuntimeError("görüntü okunamadı")
            maske, im = sari_cerceve(im)
            if maske is None: raise RuntimeError("görselde sarı parsel çerçevesi bulunamadı")
        else:
            maske = cv2.imread(maske_yol, cv2.IMREAD_GRAYSCALE)
        if im is None or maske is None: raise RuntimeError("görüntü ya da maske okunamadı")
        if maske.shape[:2] != im.shape[:2]: maske = cv2.resize(maske, (im.shape[1], im.shape[0]), interpolation=cv2.INTER_LINEAR)
        sinir, _ = maske_siniri(maske)
        if sinir is None or len(sinir) < 8: raise RuntimeError("maskede parsel sınırı bulunamadı")
        A, ort, enk, bozulma, aci = eslestir(geo_px, sinir, im.shape[:2], zemin_uyumu_yap(im, klasor))
        boy = math.sqrt(alan(sinir))
        lat0 = kuresel_ters(0, geo_px[:, 1].mean(), Z)[1]
        cm = 100 * 156543.03 / 2 ** Z * math.cos(math.radians(lat0)) / math.sqrt(abs(np.linalg.det(A[:, :2])))
        rapor.update(hata_orani=round(ort / boy, 4), en_kotu_oran=round(enk / boy, 4), bozulma=round(bozulma, 3), aci=aci,
                     piksel_cm=round(cm, 1))
        if ort / boy > HATA_SINIRI or enk / boy > EN_KOTU_SINIR or bozulma > 1.35:
            raise RuntimeError(f"parsel eşleşmedi (hata %{100 * ort / boy:.1f}, en kötü %{100 * enk / boy:.1f}, bozulma {bozulma:.2f})")
        yazilan, gk = karolari_yaz(im, A, klasor)
        # sınırlar: mevcut bilgi.json ile birleşim
        bilgi_yol = os.path.join(klasor, "bilgi.json")
        w_, n_ = kuresel_ters(gk[:, 0].min(), gk[:, 1].min(), Z); e_, s_ = kuresel_ters(gk[:, 0].max(), gk[:, 1].max(), Z)
        b = [w_, s_, e_, n_]
        if os.path.exists(bilgi_yol):
            eski = json.load(open(bilgi_yol))["bounds"]
            b = [min(b[0], eski[0]), min(b[1], eski[1]), max(b[2], eski[2]), max(b[3], eski[3])]
        json.dump({"bounds": b}, open(bilgi_yol, "w"))
        rapor.update(kullanildi=True, karo=yazilan, neden="tamam")
    except Exception as e:
        rapor["neden"] = str(e)
    print(json.dumps(rapor, ensure_ascii=False))
    if rapor_yol: json.dump(rapor, open(rapor_yol, "w"), ensure_ascii=False)


if __name__ == "__main__":
    main()
