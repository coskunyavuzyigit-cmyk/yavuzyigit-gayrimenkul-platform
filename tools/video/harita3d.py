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
SARI = (255, 232, 0)
YESIL_ACIK = (90, 220, 90)
BETON = (196, 196, 188)

def font(boy, agirlik="Black"):
    yol = os.path.join(BURADA, "fonts", f"Montserrat-{agirlik}.ttf")
    return ImageFont.truetype(yol if os.path.exists(yol) else "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", boy)

def _kolay(t):
    t = max(0.0, min(1.0, t)); return t * t * (3 - 2 * t)          # smoothstep

def _kolay_geri(t):
    t = max(0.0, min(1.0, t)); c = 1.70158
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2

def canli_filtre(im):
    """Örnek videodaki gibi canlı, parlak 'HDR' görünüm: doygunluk, parlaklık, yerel kontrast."""
    im = ImageEnhance.Color(im).enhance(1.45)
    im = ImageEnhance.Brightness(im).enhance(1.07)
    im = ImageEnhance.Contrast(im).enhance(1.06)
    im = im.filter(ImageFilter.UnsharpMask(radius=24, percent=28, threshold=0))   # netlik (clarity)
    return im.filter(ImageFilter.UnsharpMask(radius=2, percent=80, threshold=2))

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
        self.mozaik = canli_filtre(mozaik)
        self.cx, self.cy = cx - self.ox, cy - self.oy        # parsel merkezi (mozaik px)
        self.halka = [(p[0] - self.ox, p[1] - self.oy) for p in pts]
        lat = sum(p[1] for p in r) / len(r)
        m_px = 156543.03 * math.cos(math.radians(lat)) / 2 ** ZOOM   # metre / piksel
        self.hz = yukseklik_m / m_px
        cap = max(math.dist(a, b) for a in self.halka for b in self.halka)
        self.cap = max(cap, 20)                               # parsel çapı (px)

    # --- kamera ---
    def _kamera(self, p, orbit_t=0.0):
        """p: 0..1 uçuş ilerlemesi; orbit_t: uçuştan sonra geçen süre (sn) → yavaş tur"""
        k = _kolay(p)
        uzak, yakin = self.cap * 14 + 900, self.cap * 3.4 + 130
        mesafe = uzak * (yakin / uzak) ** k                   # logaritmik alçalma
        egim = math.radians(8 + 44 * k)                      # 8° → 52° (dikeyden)
        yon = math.radians(-18 + 34 * k + 5.0 * orbit_t)     # uçuştan sonra saniyede 5° döner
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
            qx, qy, qz = X, Y + mesafe * se, z - mesafe * ce
            xc = qx
            yc = qy * ce + qz * se
            zc = qy * se - qz * ce
            return (W / 2 + F * xc / zc, H * 0.42 - F * yc / zc, zc)
        return proj

    @staticmethod
    def _katsayi(ekran, kaynak):
        A, b = [], []
        for (u, v), (x, y) in zip(ekran, kaynak):
            A.append([u, v, 1, 0, 0, 0, -x * u, -x * v]); b.append(x)
            A.append([0, 0, 0, u, v, 1, -y * u, -y * v]); b.append(y)
        return np.linalg.solve(np.array(A, float), np.array(b, float)).tolist()

    def _zemin(self, proj):
        s = self.cap * 10 + 1400
        yer = [(self.cx - s, self.cy - s), (self.cx + s, self.cy - s), (self.cx + s, self.cy + s), (self.cx - s, self.cy + s)]
        return self._katsayi([proj(x, y)[:2] for x, y in yer], yer)

    def ekran_konumu(self, t, sure, ucus_orani=0.92):
        """Parsel merkezinin ekrandaki yeri (açıklama yazılarını yerleştirmek için)."""
        p = min(1.0, t / max(0.1, sure * ucus_orani)); ot = max(0.0, t - sure * ucus_orani)
        proj = self._projektor(*self._kamera(p, ot))
        return proj(self.cx, self.cy)[:2]

    def kare(self, t, sure, ucus_orani=0.92):
        p = min(1.0, t / max(0.1, sure * ucus_orani))
        orbit_t = max(0.0, t - sure * ucus_orani)
        proj = self._projektor(*self._kamera(p, orbit_t))
        zemin = self.mozaik.transform((W, H), Image.PERSPECTIVE, self._zemin(proj), Image.BICUBIC,
                                      fillcolor=(30, 45, 30)).convert("RGBA")
        # ufka doğru hafif pus
        pus = Image.new("L", (1, H)); pd = pus.load()
        for y in range(H): pd[0, y] = int(max(0, 1 - y / (H * 0.5)) ** 2 * 90)
        zemin.alpha_composite(Image.merge("RGBA", (Image.new("L", (W, H), 225), Image.new("L", (W, H), 235),
                                                   Image.new("L", (W, H), 250), pus.resize((W, H)))))
        n = len(self.halka)
        # zaman çizelgesi: çizgi çizilir → dolgu → duvarlar yükselir → m² yazısı
        cizgi = _kolay((p - 0.30) / 0.28)
        dolgu = _kolay((p - 0.58) / 0.12)
        yuk = self.hz * _kolay((p - 0.70) / 0.20)
        yazi_p = _kolay((p - 0.86) / 0.14)
        alt = [proj(x, y, 0) for x, y in self.halka]
        ust = [proj(x, y, yuk) for x, y in self.halka]
        kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
        if yuk > 0.5:
            yuzler = sorted(((alt[i][2] + alt[(i + 1) % n][2]) / 2, i) for i in range(n))
            for _, i in reversed(yuzler):                     # uzaktan yakına
                j = (i + 1) % n
                dx, dy = alt[j][0] - alt[i][0], alt[j][1] - alt[i][1]
                isik = 0.62 + 0.38 * abs(dx) / (abs(dx) + abs(dy) + 1e-6)
                renk = tuple(int(c * isik) for c in BETON) + (235,)
                d.polygon([alt[i][:2], alt[j][:2], ust[j][:2], ust[i][:2]], fill=renk)
        if dolgu > 0:
            d.polygon([q[:2] for q in ust], fill=YESIL_ACIK + (int(120 * dolgu),))
        if cizgi > 0:
            nokta = [q[:2] for q in ust] + [ust[0][:2]]
            uz = [math.dist(nokta[i], nokta[i + 1]) for i in range(n)]
            hedef = sum(uz) * cizgi; yol = [nokta[0]]
            for i in range(n):
                if hedef <= 0: break
                if uz[i] <= hedef: yol.append(nokta[i + 1]); hedef -= uz[i]
                else:
                    r = hedef / uz[i]; yol.append((nokta[i][0] + (nokta[i + 1][0] - nokta[i][0]) * r,
                                                   nokta[i][1] + (nokta[i + 1][1] - nokta[i][1]) * r)); hedef = 0
            if len(yol) >= 2:
                nabiz = 1 + 0.25 * math.sin(orbit_t * 4) if orbit_t > 0 else 1
                parilti = Image.new("RGBA", (W, H), (0, 0, 0, 0)); pd2 = ImageDraw.Draw(parilti)
                pd2.line(yol, fill=SARI + (255,), width=int(18 * nabiz), joint="curve")
                parilti = parilti.filter(ImageFilter.GaussianBlur(9))
                kat.alpha_composite(parilti)
                if dolgu > 0: kat.alpha_composite(parilti)
                d.line(yol, fill=SARI + (255,), width=6, joint="curve")
        zemin.alpha_composite(kat)
        # m² yazısı arazinin üstüne yatık basılır (perspektifli)
        if self.etiket and yazi_p > 0.01:
            f = font(150, "BlackItalic")
            tmp = ImageDraw.Draw(Image.new("RGBA", (1, 1))); bb = tmp.textbbox((0, 0), self.etiket, font=f)
            tw, th = bb[2] - bb[0] + 40, bb[3] - bb[1] + 40
            yim = Image.new("RGBA", (tw, th), (0, 0, 0, 0)); yd = ImageDraw.Draw(yim)
            yd.text((24 - bb[0], 26 - bb[1]), self.etiket, font=f, fill=(0, 0, 0, 120))
            yd.text((20 - bb[0], 20 - bb[1]), self.etiket, font=f, fill=(255, 255, 255, int(255 * yazi_p)))
            gw = self.cap * 0.62; gh = gw * th / tw
            kose = [(self.cx - gw / 2, self.cy - gh / 2), (self.cx + gw / 2, self.cy - gh / 2),
                    (self.cx + gw / 2, self.cy + gh / 2), (self.cx - gw / 2, self.cy + gh / 2)]
            ekran = [proj(x, y, yuk + 0.3)[:2] for x, y in kose]
            kaynak = [(0, 0), (tw, 0), (tw, th), (0, th)]
            try:
                yatik = yim.transform((W, H), Image.PERSPECTIVE, self._katsayi(ekran, kaynak), Image.BICUBIC)
                zemin.alpha_composite(yatik)
            except Exception:
                pass
        ImageDraw.Draw(zemin).text((W - 250, 200), "Uydu: © Esri", font=font(22, "SemiBold"), fill=(255, 255, 255, 200))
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
