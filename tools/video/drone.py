"""İlan videosu / drone görüntüsü hazırlığı (OpenCV + ffmpeg).

Çoğu ilan videosu "hazır kurgu"dur: yatay drone görüntüsü ekranın ortasında bir bant, üstü-altı bulanık ya da siyah,
üzerinde yazılar (fiyat, "SATIŞTA" vb.). Bu modül:
  - temiz görüntü bandını bulur (satır satır netlik + hareket): yazılar bandın dışında kalır ve atılır,
  - Yönetmen'e gönderilecek kareleri yalnız bu banttan çıkarır (saniyede bir, küçük JPEG, base64),
  - her saniye için netlik/hareket puanı verir (en akıcı bölümü seçmeye yardım).
Bant bulunamazsa (gerçek tam ekran drone videosu) bant = tüm kare.

Kullanım:  python drone.py video.mp4 cikis_klasoru   ->  cikis/drone_bilgi.json, cikis/kareler.json
"""
import base64, json, os, subprocess, sys
import cv2
import numpy as np


def _kareler(yol, adim_sn=0.5, en_fazla=120):
    cap = cv2.VideoCapture(yol)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    sure = n / fps if n else 0
    out = []
    t = 0.0
    adim_sn = max(adim_sn, sure / en_fazla) if sure else adim_sn      # uzun videoda bütün süre örneklensin
    while t < sure and len(out) < en_fazla:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, kare = cap.read()
        if not ok: break
        if kare.shape[1] > 960:                                       # 4K karelerle bellek dolmasın
            kare = cv2.resize(kare, (960, int(kare.shape[0] * 960 / kare.shape[1])), interpolation=cv2.INTER_AREA)
        out.append((t, kare))
        t += adim_sn
    cap.release()
    return out, sure, fps


def bant_bul(kareler):
    """Temiz görüntü bandı (y0, y1): satırlarda yüksek netlik ve kareler arası hareket olan en uzun kesintisiz bölge."""
    if not kareler: return None
    h, w = kareler[0][1].shape[:2]
    net = np.zeros(h); hareket = np.zeros(h); onceki = None
    for _, k in kareler:
        g = cv2.cvtColor(k, cv2.COLOR_BGR2GRAY).astype(np.float32)
        lap = np.abs(cv2.Laplacian(g, cv2.CV_32F))
        net += lap.mean(axis=1)
        if onceki is not None: hareket += np.abs(g - onceki).mean(axis=1)
        onceki = g
    net /= len(kareler); hareket /= max(1, len(kareler) - 1)
    puan = cv2.GaussianBlur((net / (net.max() + 1e-6) + hareket / (hareket.max() + 1e-6)).reshape(-1, 1), (1, 31), 0).ravel()
    esik = 0.5 * np.percentile(puan, 90)
    iyi = puan > esik
    # en uzun kesintisiz iyi bölge
    en, bas, y0b, y1b = 0, None, 0, h
    for y in range(h + 1):
        if y < h and iyi[y]:
            if bas is None: bas = y
        elif bas is not None:
            if y - bas > en: en, y0b, y1b = y - bas, bas, y
            bas = None
    if en < h * 0.15: return (0, h)
    pay = int(h * 0.006)                                  # kenardaki yumuşak geçişi at
    y0b, y1b = y0b + pay, y1b - pay
    if (y1b - y0b) > h * 0.85: return (0, h)               # zaten tam ekran görüntü
    return (int(y0b) // 2 * 2, int(y1b) // 2 * 2)


def _ufuk_egim(g):
    """Uzun, yataya yakın çizgilerin uzunluk ağırlıklı açısı (derece). Ufuk/sahil/yol eğikse >0,8°."""
    e = cv2.Canny(cv2.GaussianBlur(g, (3, 3), 0), 60, 160)
    ls = cv2.HoughLinesP(e, 1, np.pi / 360, 40, minLineLength=g.shape[1] // 4, maxLineGap=8)
    if ls is None: return None
    ac, ag = [], []
    for x1, y1, x2, y2 in ls.reshape(-1, 4):
        a = np.degrees(np.arctan2(y2 - y1, x2 - x1))
        if abs(a) <= 12: ac.append(a); ag.append(np.hypot(x2 - x1, y2 - y1))
    return round(float(np.average(ac, weights=ag)), 2) if ac else None


def _hareket_turu(f, w, h):
    """Optik akış alanından drone hareketi: öteleme (dx, dy), ıraksama (ileri/geri), dönme (yörünge/dönüş)."""
    dx, dy = float(f[..., 0].mean()), float(f[..., 1].mean())
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    xs -= w / 2; ys -= h / 2; r = np.sqrt(xs ** 2 + ys ** 2) + 1e-3
    irak = float(((xs * f[..., 0] + ys * f[..., 1]) / r).mean())       # + dışa açılma = ileri uçuş, - içe = geri çekilme
    don = float(((xs * f[..., 1] - ys * f[..., 0]) / r).mean())        # dönme bileşeni
    buyuk = max(abs(dx), abs(dy), abs(irak) * 1.6, abs(don) * 1.6)
    if buyuk < 0.25: tur = "sabit"
    elif abs(irak) * 1.6 == buyuk: tur = "ileri" if irak > 0 else "geri"
    elif abs(don) * 1.6 == buyuk: tur = "donus"
    elif abs(dy) == buyuk: tur = "yukselme" if dy > 0 else "alcalma"     # görüntü aşağı kayıyorsa kamera yükseliyor / yukarı bakıyor
    else: tur = "sola" if dx > 0 else "saga"                              # görüntü sağa kayıyorsa kamera sola gidiyor
    return tur, {"dx": round(dx, 2), "dy": round(dy, 2), "irak": round(irak, 2), "donme": round(don, 2)}


def saniye_puanlari(kareler, bant):
    """Her örnek için netlik, kamera hareketi büyüklüğü ve TÜRÜ (ileri, geri, yukselme, alcalma, saga, sola, donus, sabit),
    sarsıntı, ufuk eğimi, ışık (parlaklık, sıcaklık). Yönetmen bunlara göre bölüm seçer."""
    y0, y1 = bant; out = []; onceki = None; gecmis = []
    for t, k in kareler:
        p = k[y0:y1]
        g = cv2.cvtColor(p, cv2.COLOR_BGR2GRAY)
        g = cv2.resize(g, (320, max(32, int(320 * g.shape[0] / g.shape[1]))))
        netlik = float(cv2.Laplacian(g, cv2.CV_64F).var())
        akis, tur, bil = 0.0, "sabit", {}
        if onceki is not None and onceki.shape == g.shape:
            f = cv2.calcOpticalFlowFarneback(onceki, g, None, 0.5, 3, 21, 3, 5, 1.1, 0)
            akis = float(np.linalg.norm(f, axis=2).mean())
            tur, bil = _hareket_turu(f, g.shape[1], g.shape[0])
            gecmis.append((bil.get("dx", 0), bil.get("dy", 0)))
        son = gecmis[-4:]
        sars = float(np.std([a for a, _ in son]) + np.std([b for _, b in son])) if len(son) >= 3 else 0.0
        kucuk = cv2.resize(p, (64, max(8, int(64 * p.shape[0] / p.shape[1])))).astype(np.float32)
        b_, g_, r_ = kucuk[..., 0].mean(), kucuk[..., 1].mean(), kucuk[..., 2].mean()
        out.append({"sn": round(t, 1), "netlik": round(netlik, 1), "hareket": round(akis, 2), "tur": tur, **bil,
                    "sarsinti": round(sars, 2), "ufuk_egim": _ufuk_egim(g),
                    "parlaklik": round(float((r_ + g_ + b_) / 3), 1), "sicaklik": round(float(r_ - b_), 1)})
        onceki = g
    return out


def bolumler(puanlar, en_az=2.0):
    """Aynı hareket türünün sürdüğü, net ve sarsıntısız ardışık bölümler (Yönetmen'e aday plan listesi).
    Ani yön değişimi bölümü böler; çok bulanık ya da sarsıntılı bölüm puan kaybeder."""
    if not puanlar: return []
    net_ust = max(1.0, float(np.percentile([p["netlik"] for p in puanlar], 90)))
    out, bas = [], 0
    def kapat(i, j):
        xs = puanlar[i:j]
        if not xs: return
        b, e = xs[0]["sn"], xs[-1]["sn"] + 0.5
        if e - b < en_az: return
        net = float(np.mean([x["netlik"] for x in xs])) / net_ust
        sars = float(np.mean([x["sarsinti"] for x in xs]))
        egim = [abs(x["ufuk_egim"]) for x in xs if x.get("ufuk_egim") is not None]
        hiz = float(np.mean([x["hareket"] for x in xs]))
        puan = min(1.0, net) * 6 + (2 if 0.3 < hiz < 5.0 else 0) - min(3.0, sars * 2) - (1.5 if egim and np.median(egim) > 1.5 else 0)
        out.append({"bas": round(b, 1), "bit": round(e, 1), "tur": xs[len(xs) // 2]["tur"], "sure": round(e - b, 1),
                    "netlik": round(net, 2), "sarsinti": round(sars, 2), "hiz": round(hiz, 2),
                    "ufuk_egim": round(float(np.median(egim)), 2) if egim else None,
                    "sicaklik": round(float(np.mean([x["sicaklik"] for x in xs])), 1), "puan": round(puan, 2)})
    adim = max(0.5, puanlar[1]["sn"] - puanlar[0]["sn"]) if len(puanlar) > 1 else 0.5
    pencere, kay = max(2, int(round(5.0 / adim))), max(1, int(round(2.0 / adim)))
    for i in range(1, len(puanlar) + 1):
        if i == len(puanlar) or (puanlar[i]["tur"] != puanlar[bas]["tur"] and puanlar[i]["tur"] != "sabit" and puanlar[bas]["tur"] != "sabit"):
            if i - bas > pencere + 1:          # uzun tek hareket (ör. 50 sn yörünge): 5 sn'lik pencerelere bölünür, en iyileri aday olur
                for j in range(bas, i - pencere + 1, kay): kapat(j, j + pencere)
            else:
                kapat(bas, i)
            bas = i
    secilen = []
    for b_ in sorted(out, key=lambda x: -x["puan"]):          # birbirinin üstüne binen pencerelerden yalnız en iyisi
        if all(b_["bit"] <= x["bas"] + 0.5 or b_["bas"] >= x["bit"] - 0.5 for x in secilen): secilen.append(b_)
    return sorted(secilen[:12], key=lambda x: x["bas"])


def yonetmen_kareleri(kareler, bant, adim=1.0, genislik=512, puanlar=None, en_fazla=30):
    """Yönetmen'e gidecek kareler: yalnız temiz banttan, saniyede bir, küçük JPEG (data URL)."""
    y0, y1 = bant; out = []; son = -99
    for t, k in kareler:
        if t - son < adim - 1e-6: continue
        son = t
        p = k[y0:y1]
        p = cv2.resize(p, (genislik, int(genislik * p.shape[0] / p.shape[1])))
        ok, b = cv2.imencode(".jpg", p, [cv2.IMWRITE_JPEG_QUALITY, 72])
        tur = next((x["tur"] for x in (puanlar or []) if abs(x["sn"] - t) < 0.26), None)
        out.append({"sn": round(t, 1), "tur": tur, "data": "data:image/jpeg;base64," + base64.b64encode(b.tobytes()).decode()})
    if len(out) > en_fazla:                       # uzun videoda kareler eşit aralıkla seyreltilir (tamamı görülsün)
        adim_ = len(out) / en_fazla; out = [out[int(i * adim_)] for i in range(en_fazla)]
    return out


def analiz(yol):
    kareler, sure, fps = _kareler(yol)
    if not kareler: return None, []
    h, w = kareler[0][1].shape[:2]
    bant = bant_bul(kareler)
    cap = cv2.VideoCapture(yol); ow, oh = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or w), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or h); cap.release()
    olc = oh / h                                                       # bant kaynak videonun piksellerinde verilir
    bant_k = (int(bant[0] * olc) // 2 * 2, int(bant[1] * olc) // 2 * 2) if bant != (0, h) else (0, oh)
    bilgi = {"sure": round(sure, 2), "genislik": ow, "yukseklik": oh, "fps": round(fps, 2), "bant": list(bant_k),
             "bant_en_boy": round(ow / max(1, bant_k[1] - bant_k[0]), 2),
             "hazir_kurgu": bant != (0, h), "puanlar": saniye_puanlari(kareler, bant)}
    bilgi["bolumler"] = bolumler(bilgi["puanlar"])
    tur_say = {}
    for p_ in bilgi["puanlar"]: tur_say[p_["tur"]] = tur_say.get(p_["tur"], 0) + 1
    bilgi["hareket_ozeti"] = tur_say
    return bilgi, yonetmen_kareleri(kareler, bant, puanlar=bilgi["puanlar"])


if __name__ == "__main__":
    yol, cikis = sys.argv[1], sys.argv[2]
    os.makedirs(cikis, exist_ok=True)
    bilgi, kareler = analiz(yol)
    json.dump(bilgi, open(os.path.join(cikis, "drone_bilgi.json"), "w"), ensure_ascii=False)
    json.dump(kareler, open(os.path.join(cikis, "kareler.json"), "w"))
    print(json.dumps({k: v for k, v in (bilgi or {}).items() if k != "puanlar"}, ensure_ascii=False), len(kareler), "kare")
