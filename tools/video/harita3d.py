#!/usr/bin/env python3
"""Uydu görüntüsü üzerinde 3D parsel uçuşu (drone hissi).

Tapu parsel sınırı (GeoJSON, TKGM) + Esri uydu karoları → kamera yukarıdan
başlar, eğilerek parsele alçalır; parsel altın kenarlı yeşil bir blok olarak
yükselir, üstünde m² yazar. Her kare Pillow ile çizilir.

Kullanım (modül):  ucus = ParselUcusu(geojson, "365 m²"); kare = ucus.kare(t, sure)
Deneme:            harita3d.py --ilan <ilan_id> --cikis deneme.mp4 [--sure 7]
"""
import io, json, math, os, subprocess, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

W, H, FPS = 1080, 1920, 30
ZOOM = 18
KARO = 256
SATIR = 13                      # 13x13 karo = 3328 px (~1.5 km)
UA = {"User-Agent": "Mozilla/5.0 (yavuzyigit-video)"}
TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
BURADA = os.path.dirname(os.path.abspath(__file__))
ALTIN = (212, 175, 55)
ALTIN_ACIK = (255, 226, 130)
YESIL = (46, 170, 80)

def font(boy, agirlik="Black"):
    yol = os.path.join(BURADA, "fonts", f"Montserrat-{agirlik}.ttf")
    return ImageFont.truetype(yol if os.path.exists(yol) else "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", boy)

def _kolay(t):
    t = max(0.0, min(1.0, t)); return t * t * (3 - 2 * t)          # smoothstep

def _kolay_geri(t):
    t = max(0.0, min(1.0, t)); c = 1.70158
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2

def lonlat_px(lon, lat, z=ZOOM):
    """Dünya piksel koordinatı (Web Mercator)."""
    n = KARO * 2 ** z
    x = (lon + 180) / 360 * n
    s = math.sin(math.radians(lat))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
    return x, y

def halka(geojson):
    g = geojson.get("geometry", geojson) if isinstance(geojson, dict) else geojson
    if g["type"] == "Polygon": r = g["coordinates"][0]
    elif g["type"] == "MultiPolygon": r = g["coordinates"][0][0]
    else: raise ValueError("parsel poligon değil")
    if r[0] == r[-1]: r = r[:-1]
    return r

def _karo_indir(xy):
    x, y = xy
    url = TILE_URL.format(z=ZOOM, x=x, y=y)
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return xy, Image.open(io.BytesIO(r.read())).convert("RGB")
        except Exception:
            pass
    return xy, Image.new("RGB", (KARO, KARO), (40, 60, 40))

class ParselUcusu:
    def __init__(self, geojson, etiket="", yukseklik_m=7.0):
        self.etiket = etiket
        r = halka(geojson)
        pts = [lonlat_px(lo, la) for lo, la in r]
        cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
        tx0, ty0 = int(cx // KARO) - SATIR // 2, int(cy // KARO) - SATIR // 2
        self.ox, self.oy = tx0 * KARO, ty0 * KARO          # mozaiğin dünya pikseli orijini
        mozaik = Image.new("RGB", (SATIR * KARO, SATIR * KARO))
        isler = [(tx0 + i, ty0 + j) for j in range(SATIR) for i in range(SATIR)]
        with ThreadPoolExecutor(16) as ex:
            for (x, y), im in ex.map(_karo_indir, isler):
                mozaik.paste(im, ((x - tx0) * KARO, (y - ty0) * KARO))
        mozaik = ImageEnhance.Color(mozaik).enhance(1.25)
        mozaik = ImageEnhance.Contrast(mozaik).enhance(1.08)
        self.mozaik = mozaik.filter(ImageFilter.UnsharpMask(radius=2, percent=70, threshold=2))
        self.cx, self.cy = cx - self.ox, cy - self.oy        # parsel merkezi (mozaik px)
        self.halka = [(p[0] - self.ox, p[1] - self.oy) for p in pts]
        lat = sum(p[1] for p in r) / len(r)
        m_px = 156543.03 * math.cos(math.radians(lat)) / 2 ** ZOOM   # metre / piksel
        self.hz = yukseklik_m / m_px
        cap = max(math.dist(a, b) for a in self.halka for b in self.halka)
        self.cap = max(cap, 20)                               # parsel çapı (px)

    # --- kamera ---
    def _kamera(self, p):
        """p: 0..1 uçuş ilerlemesi → (hedef, mesafe, eğim, yön)"""
        k = _kolay(p)
        uzak, yakin = self.cap * 14 + 900, self.cap * 3.2 + 120
        mesafe = uzak * (yakin / uzak) ** k                   # logaritmik alçalma
        egim = math.radians(8 + 44 * k)                      # 8° → 52° (dikeyden)
        yon = math.radians(-18 + 34 * k)
        return (self.cx, self.cy), mesafe, egim, yon

    def _projektor(self, hedef, mesafe, egim, yon):
        fov = math.radians(46)
        F = (H / 2) / math.tan(fov / 2)
        cs, sn = math.cos(yon), math.sin(yon)
        ce, se = math.cos(egim), math.sin(egim)
        tx, ty = hedef
        def proj(x, y, z=0.0):
            X, Y = x - tx, -(y - ty)                          # doğu, kuzey
            X, Y = X * cs - Y * sn, X * sn + Y * cs           # yön dönüşü
            # kamera: hedefin güneyinde, yukarıda; hedefe bakıyor
            qx, qy, qz = X, Y + mesafe * se, z - mesafe * ce
            xc = qx
            yc = qy * ce + qz * se
            zc = qy * se - qz * ce
            return (W / 2 + F * xc / zc, H * 0.40 - F * yc / zc, zc)
        return proj

    def _zemin(self, proj):
        """Ekran → mozaik perspektif katsayıları (PIL PERSPECTIVE)."""
        s = self.cap * 10 + 1400
        yer = [(self.cx - s, self.cy - s), (self.cx + s, self.cy - s), (self.cx + s, self.cy + s), (self.cx - s, self.cy + s)]
        ekran = [proj(x, y)[:2] for x, y in yer]
        A, b = [], []
        for (u, v), (x, y) in zip(ekran, yer):
            A.append([u, v, 1, 0, 0, 0, -x * u, -x * v]); b.append(x)
            A.append([0, 0, 0, u, v, 1, -y * u, -y * v]); b.append(y)
        return np.linalg.solve(np.array(A, float), np.array(b, float)).tolist()

    def kare(self, t, sure, ucus_orani=0.78):
        p = min(1.0, t / max(0.1, sure * ucus_orani))
        hedef, mesafe, egim, yon = self._kamera(p)
        proj = self._projektor(hedef, mesafe, egim, yon)
        zemin = self.mozaik.transform((W, H), Image.PERSPECTIVE, self._zemin(proj), Image.BICUBIC,
                                      fillcolor=(30, 45, 30)).convert("RGBA")
        # ufka doğru hafif pus (derinlik)
        pus = Image.new("L", (1, H)); pd = pus.load()
        for y in range(H): pd[0, y] = int(max(0, 1 - y / (H * 0.55)) ** 2 * 110)
        zemin.alpha_composite(Image.merge("RGBA", (Image.new("L", (W, H), 210), Image.new("L", (W, H), 225),
                                                   Image.new("L", (W, H), 240), pus.resize((W, H)))))
        # parsel bloğu
        yuk = self.hz * _kolay((p - 0.45) / 0.35)
        alt = [proj(x, y, 0) for x, y in self.halka]
        ust = [proj(x, y, yuk) for x, y in self.halka]
        kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
        gorunur = min(1.0, max(0.0, (p - 0.30) / 0.2))
        if gorunur > 0:
            n = len(self.halka)
            yuzler = []
            for i in range(n):
                j = (i + 1) % n
                derinlik = (alt[i][2] + alt[j][2]) / 2
                yuzler.append((derinlik, i, j))
            for _, i, j in sorted(yuzler, reverse=True):     # uzaktan yakına çiz
                dx, dy = alt[j][0] - alt[i][0], alt[j][1] - alt[i][1]
                isik = 0.55 + 0.45 * abs(dx) / (abs(dx) + abs(dy) + 1e-6)
                renk = tuple(int(c * isik) for c in ALTIN) + (int(200 * gorunur),)
                d.polygon([alt[i][:2], alt[j][:2], ust[j][:2], ust[i][:2]], fill=renk)
            d.polygon([q[:2] for q in ust], fill=YESIL + (int(150 * gorunur),))
            # parlayan kenar
            parilti = Image.new("RGBA", (W, H), (0, 0, 0, 0)); pd2 = ImageDraw.Draw(parilti)
            pd2.line([q[:2] for q in ust] + [ust[0][:2]], fill=ALTIN_ACIK + (int(255 * gorunur),), width=16, joint="curve")
            parilti = parilti.filter(ImageFilter.GaussianBlur(10))
            kat.alpha_composite(parilti); kat.alpha_composite(parilti)
            d.line([q[:2] for q in ust] + [ust[0][:2]], fill=ALTIN_ACIK + (int(255 * gorunur),), width=5, joint="curve")
        zemin.alpha_composite(kat)
        ImageDraw.Draw(zemin).text((W - 250, 150), "Uydu: © Esri", font=font(22, "SemiBold"), fill=(255, 255, 255, 200))
        # m² etiketi
        if self.etiket:
            e = _kolay_geri((p - 0.72) / 0.22)
            if e > 0.01:
                mx = sum(q[0] for q in ust) / len(ust); my = sum(q[1] for q in ust) / len(ust)
                f = font(int(86 * (0.6 + 0.4 * e)))
                yazi = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d2 = ImageDraw.Draw(yazi)
                w = d2.textlength(self.etiket, font=f)
                d2.text((mx - w / 2 + 4, my - 60 + 5), self.etiket, font=f, fill=(0, 0, 0, int(170 * min(1, e))))
                d2.text((mx - w / 2, my - 60), self.etiket, font=f, fill=(255, 255, 255, int(255 * min(1, e))),
                        stroke_width=3, stroke_fill=(30, 60, 30, int(200 * min(1, e))))
                zemin.alpha_composite(yazi)
        return zemin

def _ilan_parseli(ilan_id):
    supa = "https://jtguowhsagoihxdqqshf.supabase.co/rest/v1"
    key = "sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0"
    req = urllib.request.Request(f"{supa}/listing_parcels?select=geojson&status=eq.ok&listing_id=eq.{ilan_id}",
                                 headers={"apikey": key, **UA})
    rows = json.load(urllib.request.urlopen(req, timeout=30))
    return rows[0]["geojson"] if rows else None

if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(); ap.add_argument("--ilan", required=True); ap.add_argument("--cikis", required=True)
    ap.add_argument("--sure", type=float, default=7.0); ap.add_argument("--etiket", default="")
    a = ap.parse_args()
    gj = _ilan_parseli(a.ilan)
    if not gj: sys.exit("parsel yok")
    u = ParselUcusu(gj, a.etiket)
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                           "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", a.cikis],
                          stdin=subprocess.PIPE)
    for k in range(int(a.sure * FPS)):
        ff.stdin.write(u.kare(k / FPS, a.sure).convert("RGB").tobytes())
    ff.stdin.close(); ff.wait()
    print("tamam", a.cikis)
