"""3B açılışın yakın planı: parsel çevresindeki karolar yapay zekâ ile netleştirilir (aynı açı, aynı yerleşim).

karolar.py'nin ürettiği z19 karoları (Real-ESRGAN) birleştirilir, n8n "Video Açılışı Yapay Zekâ Yakın Plan"
akışına gönderilir (OpenAI gpt-image, sahibin hesabı; video hattında anahtar yok), dönen görüntü aynı piksellere
geri yazılır (z19 + z20, kenarlarda yumuşak geçiş). Görüntünün haritadaki yeri karolardan bilindiği için hizalama
gerekmez.

Güvenlik: yapay zekâ yerleşimi oynattıysa (yol/ev kenarları orijinalle örtüşmüyorsa) sonuç REDDEDİLİR ve karolara
dokunulmaz; n8n yanıt vermezse de öyle. Video hiçbir durumda bozulmaz.

Kullanım: python yz_yakin.py karo_klasoru [rapor.json]
Ortam: YZ_YAKIN_URL (varsayılan n8n webhook), YZ_YAKIN_ESIK (yapı benzerliği eşiği, varsayılan 0.45),
       YZ_YAKIN_RENK_ESIK (kaba renk farkı sınırı ΔE, varsayılan 14; renkler ayrıca orijinale kilitlenir),
       YZ_YAKIN_ONIZLEME (klasör verilirse önce/sonra görüntüleri oraya yazılır; deneme için)
"""
import base64, json, math, os, sys, urllib.request
import cv2
import numpy as np

URL = os.environ.get("YZ_YAKIN_URL", "https://yavuzyigit.app.n8n.cloud/webhook/video-yakin-yz-m4t8q2")
ESIK = float(os.environ.get("YZ_YAKIN_ESIK", "0.45"))
RENK_ESIK = float(os.environ.get("YZ_YAKIN_RENK_ESIK", "14"))   # kaba renk farkı (ΔE) üstü: içerik değişmiş sayılır
Z = 19


def karo(lon, lat, z):
    n = 2 ** z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def kenar(a):
    g = cv2.GaussianBlur(cv2.cvtColor(a, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2)
    return np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))


def yapi_benzerligi(a, b):
    """İki görüntünün kenar haritası korelasyonu (yerleşim aynı mı?), -1..1. Küçük ölçekte bakılır."""
    s = 384.0 / max(a.shape[:2])
    a = cv2.resize(a, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    b = cv2.resize(b, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_AREA)
    ka, kb = kenar(a).ravel(), kenar(b).ravel()
    ka = (ka - ka.mean()) / (ka.std() + 1e-6); kb = (kb - kb.mean()) / (kb.std() + 1e-6)
    return float((ka * kb).mean())


def kaba_fark(a, b):
    """Büyük ölçekli (bina/tarla/su boyutunda) ortalama renk farkı, Lab ΔE. Yeni ev, asfalt, boyanmış deniz bunu büyütür."""
    s = 128.0 / max(a.shape[:2])
    a = cv2.resize(a, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    b = cv2.resize(b, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_AREA)
    la = cv2.cvtColor(a, cv2.COLOR_BGR2LAB).astype(np.float32); lb = cv2.cvtColor(b, cv2.COLOR_BGR2LAB).astype(np.float32)
    return float(np.sqrt(((la - lb) ** 2).sum(-1)).mean())


def renk_kilidi(orj, yz):
    """Renk ve parlaklık orijinalden, yalnız ince ayrıntı (netlik) yapay zekâdan alınır (frekans ayırma).
    Görüntü onarım programlarındaki "luminance/detail transfer" yöntemi: yapay zekâ rengi kaydırsa da sonuç kaymaz."""
    sig = max(2.0, min(orj.shape[:2]) / 340.0)
    lo = cv2.cvtColor(orj, cv2.COLOR_BGR2LAB).astype(np.float32)
    ly = cv2.cvtColor(yz, cv2.COLOR_BGR2LAB).astype(np.float32)
    duz = lambda x: cv2.GaussianBlur(x, (0, 0), sig)
    out = ly - duz(ly) + duz(lo)                  # ayrıntı: yz, taban renk/ışık: orijinal
    out[..., 1:] = duz(lo)[..., 1:] + 0.35 * (ly[..., 1:] - duz(ly)[..., 1:])   # renk ayrıntısı da kısılır
    return cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)


def main():
    klasor = sys.argv[1]
    rapor_yol = sys.argv[2] if len(sys.argv) > 2 else None
    rapor = {"kullanildi": False}
    try:
        b = json.load(open(os.path.join(klasor, "bilgi.json")))["bounds"]   # [w, s, e, n]
        x0, y0 = karo(b[0] + 1e-9, b[3] - 1e-9, Z); x1, y1 = karo(b[2] - 1e-9, b[1] + 1e-9, Z)
        nx, ny = x1 - x0 + 1, y1 - y0 + 1
        if nx * ny > 144: raise RuntimeError("alan çok geniş")
        moz = np.zeros((ny * 256, nx * 256, 3), np.uint8)
        for tx in range(x0, x1 + 1):
            for ty in range(y0, y1 + 1):
                t = cv2.imread(os.path.join(klasor, str(Z), str(tx), f"{ty}.jpg"))
                if t is None: raise RuntimeError(f"karo eksik z{Z}/{tx}/{ty}")
                moz[(ty - y0) * 256:(ty - y0 + 1) * 256, (tx - x0) * 256:(tx - x0 + 1) * 256] = t
        H, W = moz.shape[:2]
        # OpenAI boyutları: kareye en yakın oran seçilir, mozaik ortasından o orana kırpılır
        oran = W / H
        boyut, (bw, bh) = ("1536x1024", (1536, 1024)) if oran > 1.25 else (("1024x1536", (1024, 1536)) if oran < 0.8 else ("1024x1024", (1024, 1024)))
        hedef = bw / bh
        cw, ch = (W, int(round(W / hedef))) if W / H < hedef else (int(round(H * hedef)), H)
        cw, ch = min(cw, W), min(ch, H)
        ox, oy = (W - cw) // 2, (H - ch) // 2
        kirp = moz[oy:oy + ch, ox:ox + cw]
        giden = cv2.resize(kirp, (bw, bh), interpolation=cv2.INTER_AREA if cw > bw else cv2.INTER_CUBIC)
        ok, jpg = cv2.imencode(".jpg", giden, [cv2.IMWRITE_JPEG_QUALITY, 92])
        govde = json.dumps({"gorsel_b64": base64.b64encode(jpg.tobytes()).decode(), "boyut": boyut}).encode()
        istek = urllib.request.Request(URL, data=govde, headers={"content-type": "application/json"})
        yanit = json.load(urllib.request.urlopen(istek, timeout=300))
        if not yanit.get("ok") or not yanit.get("gorsel_b64"):
            raise RuntimeError("yapay zekâ: " + str(yanit.get("hata") or "yanıt yok"))
        gelen = cv2.imdecode(np.frombuffer(base64.b64decode(yanit["gorsel_b64"]), np.uint8), cv2.IMREAD_COLOR)
        if gelen is None: raise RuntimeError("gelen görüntü okunamadı")
        yz = cv2.resize(gelen, (cw, ch), interpolation=cv2.INTER_LANCZOS4)
        onz = os.environ.get("YZ_YAKIN_ONIZLEME")
        if onz:
            os.makedirs(onz, exist_ok=True)
            cv2.imwrite(os.path.join(onz, "yakin_once.jpg"), kirp, [cv2.IMWRITE_JPEG_QUALITY, 90])
            cv2.imwrite(os.path.join(onz, "yakin_sonra.jpg"), yz, [cv2.IMWRITE_JPEG_QUALITY, 90])
        benzer = yapi_benzerligi(kirp, yz)
        kaba = kaba_fark(kirp, yz)
        rapor.update(boyut=boyut, alan_px=[cw, ch], yapi_benzerligi=round(benzer, 3), kaba_renk_farki=round(kaba, 1))
        if benzer < ESIK:
            raise RuntimeError(f"yerleşim değişmiş (yapı benzerliği {benzer:.2f} < {ESIK})")
        if kaba > RENK_ESIK:
            raise RuntimeError(f"içerik/renk değişmiş (kaba fark {kaba:.1f} > {RENK_ESIK})")
        yz = renk_kilidi(kirp, yz)
        if onz: cv2.imwrite(os.path.join(onz, "yakin_sonra_kilitli.jpg"), yz, [cv2.IMWRITE_JPEG_QUALITY, 90])
        # kenarlarda yumuşak geçiş (%8): yapay zekâ bölgesi eski karolara fark edilmeden bağlansın
        pay = max(16, int(0.08 * min(cw, ch)))
        alfa = np.ones((ch, cw), np.float32)
        r = np.linspace(0, 1, pay, dtype=np.float32)
        alfa[:pay] *= r[:, None]; alfa[-pay:] *= r[::-1][:, None]; alfa[:, :pay] *= r[None]; alfa[:, -pay:] *= r[::-1][None]
        alfa = (alfa ** 1.5)[..., None]
        yeni = np.clip(yz.astype(np.float32) * alfa + kirp.astype(np.float32) * (1 - alfa), 0, 255).astype(np.uint8)
        moz[oy:oy + ch, ox:ox + cw] = yeni
        yazilan = 0
        for tx in range(x0, x1 + 1):                  # z19
            for ty in range(y0, y1 + 1):
                p = moz[(ty - y0) * 256:(ty - y0 + 1) * 256, (tx - x0) * 256:(tx - x0 + 1) * 256]
                cv2.imwrite(os.path.join(klasor, str(Z), str(tx), f"{ty}.jpg"), p, [cv2.IMWRITE_JPEG_QUALITY, 92]); yazilan += 1
        moz2 = cv2.resize(moz, (W * 2, H * 2), interpolation=cv2.INTER_LANCZOS4)   # z20
        for tx in range(x0 * 2, (x1 + 1) * 2):
            for ty in range(y0 * 2, (y1 + 1) * 2):
                d = os.path.join(klasor, str(Z + 1), str(tx)); os.makedirs(d, exist_ok=True)
                p = moz2[(ty - y0 * 2) * 256:(ty - y0 * 2 + 1) * 256, (tx - x0 * 2) * 256:(tx - x0 * 2 + 1) * 256]
                cv2.imwrite(os.path.join(d, f"{ty}.jpg"), p, [cv2.IMWRITE_JPEG_QUALITY, 92]); yazilan += 1
        rapor.update(kullanildi=True, karo=yazilan, neden="tamam")
    except Exception as e:
        rapor["neden"] = str(e)[:300]
    print(json.dumps(rapor, ensure_ascii=False))
    if rapor_yol: json.dump(rapor, open(rapor_yol, "w"), ensure_ascii=False)


if __name__ == "__main__":
    main()
