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
    while t < sure and len(out) < en_fazla:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, kare = cap.read()
        if not ok: break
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


def saniye_puanlari(kareler, bant):
    """Her örnek için netlik (Laplacian varyansı) ve kamera hareketi (optik akış büyüklüğü)."""
    y0, y1 = bant; out = []; onceki = None
    for t, k in kareler:
        g = cv2.cvtColor(k[y0:y1], cv2.COLOR_BGR2GRAY)
        g = cv2.resize(g, (320, max(32, int(320 * g.shape[0] / g.shape[1]))))
        netlik = float(cv2.Laplacian(g, cv2.CV_64F).var())
        akis = 0.0
        if onceki is not None and onceki.shape == g.shape:
            f = cv2.calcOpticalFlowFarneback(onceki, g, None, 0.5, 2, 15, 2, 5, 1.1, 0)
            akis = float(np.linalg.norm(f, axis=2).mean())
        out.append({"sn": round(t, 1), "netlik": round(netlik, 1), "hareket": round(akis, 2)})
        onceki = g
    return out


def yonetmen_kareleri(kareler, bant, adim=1.0, genislik=512):
    """Yönetmen'e gidecek kareler: yalnız temiz banttan, saniyede bir, küçük JPEG (data URL)."""
    y0, y1 = bant; out = []; son = -99
    for t, k in kareler:
        if t - son < adim - 1e-6: continue
        son = t
        p = k[y0:y1]
        p = cv2.resize(p, (genislik, int(genislik * p.shape[0] / p.shape[1])))
        ok, b = cv2.imencode(".jpg", p, [cv2.IMWRITE_JPEG_QUALITY, 72])
        out.append({"sn": round(t, 1), "data": "data:image/jpeg;base64," + base64.b64encode(b.tobytes()).decode()})
    return out[:30]


def analiz(yol):
    kareler, sure, fps = _kareler(yol)
    if not kareler: return None, []
    h, w = kareler[0][1].shape[:2]
    bant = bant_bul(kareler)
    bilgi = {"sure": round(sure, 2), "genislik": w, "yukseklik": h, "bant": list(bant),
             "bant_en_boy": round(w / max(1, bant[1] - bant[0]), 2),
             "hazir_kurgu": bant != (0, h), "puanlar": saniye_puanlari(kareler, bant)}
    return bilgi, yonetmen_kareleri(kareler, bant)


if __name__ == "__main__":
    yol, cikis = sys.argv[1], sys.argv[2]
    os.makedirs(cikis, exist_ok=True)
    bilgi, kareler = analiz(yol)
    json.dump(bilgi, open(os.path.join(cikis, "drone_bilgi.json"), "w"), ensure_ascii=False)
    json.dump(kareler, open(os.path.join(cikis, "kareler.json"), "w"))
    print(json.dumps({k: v for k, v in (bilgi or {}).items() if k != "puanlar"}, ensure_ascii=False), len(kareler), "kare")
