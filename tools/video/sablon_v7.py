#!/usr/bin/env python3
"""YAVUZYİĞİT ilan videosu — Şablon v7 (Aralık 2026, Coşkun Bey onayı: "İkisini de ekle").

İki biçim, ilan türüne göre kendiliğinden:
  v7-uydu    arsa + parsel çizimi var: ilk saniyeden Esri uydusundan parsele sürekli yakınlaşma (altın parsel çizgisi),
             sonra fotoğraflar / ruhsat damgası / altyapı kartları / fiyat kartı.
  v7-vitrin  konut (ve parseli olmayan arsa): tam ekran fotoğraf, kısa kesmeler, özellik kartları.
Ortak kurallar (eski v6'da izleyicinin ~5,5 sn'de çıkmasına karşı):
  - fiyat, yer ve m² İLK KAREDEN üst bantta görünür (fiyat sahnesi de ikinci sırada söylenir: kalip_plan kisa=True)
  - fotoğraf tam ekran (küçük kart + bulanık arka plan yok), her kesmede kısa "yumruk" yakınlaşma
  - altyazı: cümlenin tamamı büyük harflerle değil, sayılar rakamla ("394 m²", "3+1", "1.850.000 TL")
  - kapanış: kısa kart (logo, "yoruma EV/ARSA yaz", WhatsApp numarası)
Girdi: plan_isi.py'nin yazdığı is.json (v6 ile aynı). Kullanım: sablon_v7.py --is is.json --cikis video.mp4
Yalnız Pillow + FFmpeg; uydu karoları Esri World Imagery'den (atıf videoya basılır). Ücretli hiçbir servis yok.
"""
import argparse, io, json, math, os, re, subprocess, sys, tempfile, urllib.request
BURADA = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, BURADA)
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

W, H, FPS = 1080, 1920, 30
FONTS = os.path.join(BURADA, "fonts")
LOGO = os.path.join(BURADA, "logo-yavuzyigit.png")
SARI, BEYAZ, KOYU, YESIL, MAVI, KOYU_YESIL = (255, 214, 0), (255, 255, 255), (14, 18, 28), (37, 211, 102), (0, 140, 230), (22, 150, 70)
BOSLUK, KAPANIS_MIN, HIZ = 0.22, 2.3, 1.08
UA = {"User-Agent": "yavuzyigit-video"}
ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
ESRI_ATIF = "Uydu: Esri, Maxar, Earthstar Geographics"


def F(agirlik, boy):
    return ImageFont.truetype(os.path.join(FONTS, f"Montserrat-{agirlik}.ttf"), boy)


def log(*a):
    print("[v7]", *a, file=sys.stderr, flush=True)


def ease(x):
    x = max(0.0, min(1.0, x)); return 1 - (1 - x) ** 3


def pop(x):
    x = max(0.0, min(1.0, x)); c = 1.70158; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2


def sure(yol):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", yol]).strip())


def indir(kaynak, hedef):
    if kaynak and os.path.exists(str(kaynak)): return str(kaynak)
    with urllib.request.urlopen(urllib.request.Request(kaynak, headers=UA), timeout=90) as r, open(hedef, "wb") as f:
        f.write(r.read())
    return hedef


def marka():
    try:
        m = json.load(open(os.path.join(BURADA, "marka.json")))
    except Exception:
        m = {}
    return (os.environ.get("MARKA_TELEFON") or m.get("telefon") or "0532 627 61 94",
            os.environ.get("MARKA_SITE") or m.get("site") or "yavuzyigitgayrimenkul.com")


TEL, WEB = marka()

# ---------------------------------------------------------------- sözü ekran yazısına çevirme (sayılar rakamla)
BIRLER = {"sıfır": 0, "bir": 1, "iki": 2, "üç": 3, "dört": 4, "beş": 5, "altı": 6, "yedi": 7, "sekiz": 8, "dokuz": 9}
ONLAR = {"on": 10, "yirmi": 20, "otuz": 30, "kırk": 40, "elli": 50, "altmış": 60, "yetmiş": 70, "seksen": 80, "doksan": 90}
CARPAN = {"yüz": 100, "bin": 1000, "milyon": 1_000_000}


def _sayi_oku(kelimeler, i):
    """kelimeler[i:]'den bir Türkçe sayı okur -> (değer, okunan kelime sayısı) ya da (None, 0)."""
    toplam, grup, j, okundu = 0, 0, i, False
    while j < len(kelimeler):
        k = kelimeler[j].replace("İ", "i").replace("I", "ı").lower().strip(",.;:")
        if k in BIRLER: grup += BIRLER[k]
        elif k in ONLAR: grup += ONLAR[k]
        elif k == "yüz": grup = (grup or 1) * 100
        elif k in ("bin", "milyon"):
            toplam += (grup or 1) * CARPAN[k]; grup = 0
        else: break
        okundu = True; j += 1
        if kelimeler[j - 1][-1:] in ",.;:": break
    if not okundu: return None, 0
    return toplam + grup, j - i


def _bicim(n):
    return f"{n:,}".replace(",", ".")


def ekran_yazisi(soz):
    """'Fiyatı bir milyon sekiz yüz elli bin lira.' -> 'Fiyatı 1.850.000 TL'; 'Üç artı bir' -> '3+1'."""
    k = (soz or "").split(); cikti = []; i = 0
    while i < len(k):
        n, a = _sayi_oku(k, i)
        if n is None or (n == 1 and a == 1 and i + 1 < len(k) and k[i + 1].lower().strip(",.") not in ("artı", "metrekare", "kilometre", "metre", "lira", "buçuk")):
            cikti.append(k[i]); i += 1; continue           # tek başına "bir" çoğunlukla sayı değildir ("bir ev")
        son = k[i + a - 1][-1:] if k[i + a - 1][-1:] in ",.;:" else ""
        sonraki = k[i + a].lower().strip(",.;:") if i + a < len(k) else ""
        if sonraki == "artı":
            m, b = _sayi_oku(k, i + a + 1)
            if m is not None:
                s2 = k[i + a + b][-1:] if k[i + a + b][-1:] in ",.;:" else ""
                cikti.append(f"{n}+{m}{s2}"); i += a + 1 + b; continue
        birim = {"metrekare": "m²", "kilometre": "km", "metre": "m", "lira": "TL", "liradır": "TL"}.get(sonraki)
        if birim:
            nok = k[i + a][-1:] if k[i + a][-1:] in ",;:" else ""
            cikti.append(f"{_bicim(n)} {birim}{nok}"); i += a + 1; continue
        cikti.append(_bicim(n) + son); i += a
    return " ".join(cikti).rstrip(".").replace(" m²lik", " m²'lik")


# ---------------------------------------------------------------- çizim yardımcıları
def golge_metin(kat, xy, metin, f, renk, anchor="mm", golge=150, kalinlik=0):
    g = Image.new("RGBA", kat.size, (0, 0, 0, 0)); d = ImageDraw.Draw(g)
    d.text((xy[0] + 3, xy[1] + 6), metin, font=f, fill=(0, 0, 0, golge), anchor=anchor)
    kat.alpha_composite(g.filter(ImageFilter.GaussianBlur(7)))
    ImageDraw.Draw(kat).text(xy, metin, font=f, fill=renk, anchor=anchor, stroke_width=kalinlik, stroke_fill=(0, 0, 0))


def tr_buyuk(s):
    return str(s or "").strip().replace("i", "İ").replace("ı", "I").upper()


class Katmanlar:
    def __init__(self, job):
        il = job.get("ilan") or {}
        self.il = il
        self.logo = Image.open(LOGO).convert("RGBA").resize((128, 128), Image.LANCZOS)
        mah = re.sub(r"\s*Mahallesi\s*", "", str(il.get("neighborhood") or "")).strip()
        self.yer = " · ".join(x for x in (tr_buyuk(il.get("region")), tr_buyuk(mah)) if x)
        m2 = int(float(il.get("area_m2") or 0) or 0)
        konut = il.get("category") == "ev" or bool(il.get("alt_tur"))
        if konut:
            oda = str(il.get("room_count") or "").strip()
            tur = {"villa": "Villa", "daire": "Daire"}.get(str(il.get("alt_tur") or "").lower(), "Müstakil Ev")
            # konutta ilanın m²'si yaşam alanıdır (arsa m²'si konut.arsa_m2'de): "m² arsa" yazılmaz
            arsa_m2 = int(float((il.get("konut") or {}).get("arsa_m2") or 0) or 0) if isinstance(il.get("konut"), dict) else 0
            self.alt = " · ".join(x for x in (f"{oda} {tur}".strip(), f"{_bicim(m2)} m²" if m2 else "", f"{_bicim(arsa_m2)} m² arsa" if arsa_m2 else "") if x)
        else:
            ap = " · ".join(x for x in (f"Ada {il['ada']}" if il.get("ada") else "", f"Parsel {il['parsel']}" if il.get("parsel") else "") if x)
            self.alt = " · ".join(x for x in (f"{_bicim(m2)} m² arsa" if m2 else "Satılık arsa", ap) if x)
        fiyat = int(float(il.get("price") or 0) or 0)
        self.fiyat = f"{_bicim(fiyat)} TL" if fiyat else ""
        self.grad = Image.new("L", (1, 560))
        for i in range(560): self.grad.putpixel((0, i), int(185 * (1 - i / 560) ** 1.6))
        self.grad = self.grad.resize((W, 560))

    def ust_bant(self, kat, t):
        a = ease(t / 0.35)
        sifir = Image.new("L", (W, 560), 0)
        kat.alpha_composite(Image.merge("RGBA", (sifir, sifir, sifir, self.grad.point(lambda v: int(v * a)))), (0, 0))
        yo = int((1 - a) * -60)
        kat.alpha_composite(self.logo, (48, 70 + yo))
        f1 = F("Black", 50)
        while ImageDraw.Draw(kat).textlength(self.yer, font=f1) > W - 260 and f1.size > 34: f1 = F("Black", f1.size - 2)
        golge_metin(kat, (196, 104 + yo), self.yer, f1, BEYAZ, "lm")
        golge_metin(kat, (196, 160 + yo), self.alt, F("SemiBold", 38), (235, 235, 235), "lm")
        if self.fiyat:
            fr = F("Black", 64); tw = ImageDraw.Draw(kat).textlength(self.fiyat, font=fr)
            x0, y0 = 48, 232 + yo
            r = Image.new("RGBA", kat.size, (0, 0, 0, 0)); rd = ImageDraw.Draw(r)
            rd.rounded_rectangle([x0 + 4, y0 + 8, x0 + tw + 64, y0 + 104], 26, fill=(0, 0, 0, 90))
            rd.rounded_rectangle([x0, y0, x0 + tw + 60, y0 + 96], 26, fill=SARI + (255,))
            rd.text((x0 + 30, y0 + 48), self.fiyat, font=fr, fill=KOYU, anchor="lm")
            kat.alpha_composite(r)

    @staticmethod
    def altyazi(kat, metin, t):
        a = ease(t / 0.18); f = F("Black", 76); d = ImageDraw.Draw(kat)
        satirlar, s = [], ""
        for k in metin.split():
            dene = (s + " " + k).strip()
            if d.textlength(dene, font=f) > W - 150 and s: satirlar.append(s); s = k
            else: s = dene
        if s: satirlar.append(s)
        if len(satirlar) > 3: f = F("Black", 62)
        y = 1330 - (len(satirlar) - 1) * 46 + int((1 - a) * 40)
        for sat in satirlar:
            x = (W - d.textlength(sat, font=f)) / 2
            for k in sat.split():
                renk = SARI if re.search(r"\d", k) else BEYAZ   # rakam içeren kelime sarı
                golge_metin(kat, (x, y), k, f, renk + (int(255 * a),), "lm", golge=int(200 * a), kalinlik=4)
                x += d.textlength(k + " ", font=f)
            y += 92

    @staticmethod
    def kucuk_not(kat, metin):
        golge_metin(kat, (W - 30, H - 36), metin, F("SemiBold", 26), (240, 240, 240), "rm", golge=200)

    @staticmethod
    def kart(kat, ust, deger, t, renk=SARI):
        p = pop(t / 0.4)
        if p <= 0: return
        f2 = F("Black", 132)
        while ImageDraw.Draw(kat).textlength(deger, font=f2) > 880 and f2.size > 70: f2 = F("Black", f2.size - 6)
        k = Image.new("RGBA", (960, 330), (0, 0, 0, 0)); d = ImageDraw.Draw(k)
        d.rounded_rectangle([0, 0, 959, 329], 44, fill=(10, 14, 22, 220)); d.rounded_rectangle([0, 0, 959, 329], 44, outline=renk, width=6)
        d.text((480, 86), ust, font=F("SemiBold", 46), fill=(220, 220, 220), anchor="mm")
        d.text((480, 210), deger, font=f2, fill=renk, anchor="mm")
        s = max(0.05, p); k = k.resize((int(960 * s), int(330 * s)), Image.BILINEAR)
        kat.alpha_composite(k, (int((W - k.width) / 2), int(830 - k.height / 2)))

    @staticmethod
    def ciplar(kat, ciplar, t):
        n = len(ciplar); kw = min(300, (W - 120 - 30 * (n - 1)) // max(1, n)); kh = 210
        x0 = (W - (n * kw + (n - 1) * 30)) // 2
        for i, (b, alt) in enumerate(ciplar):
            p = pop((t - 0.15 - i * 0.35) / 0.35)
            if p <= 0: continue
            k = Image.new("RGBA", (kw, kh), (0, 0, 0, 0)); d = ImageDraw.Draw(k)
            d.rounded_rectangle([0, 0, kw - 1, kh - 1], 34, fill=(255, 255, 255, 238)); d.rounded_rectangle([0, 0, kw - 1, 22], 11, fill=SARI)
            fb = F("Black", 70)
            while d.textlength(b, font=fb) > kw - 24 and fb.size > 36: fb = F("Black", fb.size - 4)
            d.text((kw / 2, 100), b, font=fb, fill=KOYU, anchor="mm"); d.text((kw / 2, 165), alt, font=F("SemiBold", 34), fill=(90, 90, 90), anchor="mm")
            s = max(0.05, p); k = k.resize((int(kw * s), int(kh * s)), Image.BILINEAR)
            x = x0 + i * (kw + 30); kat.alpha_composite(k, (int(x + (kw - k.width) / 2), int(760 + (kh - k.height) / 2)))

    @staticmethod
    def mesafe(kat, ust, deger, t):
        p = ease((t - 0.1) / 0.35)
        if p <= 0: return
        kw, kh = 760, 250; x = int((W - kw) / 2 - (1 - p) * 500)
        k = Image.new("RGBA", (kw, kh), (0, 0, 0, 0)); d = ImageDraw.Draw(k)
        d.rounded_rectangle([0, 0, kw - 1, kh - 1], 40, fill=(255, 255, 255, 240)); d.rounded_rectangle([0, 0, 30, kh - 1], 15, fill=MAVI)
        d.text((90, 70), ust, font=F("Black", 50), fill=(50, 50, 50), anchor="lm"); d.text((90, 168), deger, font=F("BlackItalic", 104), fill=KOYU, anchor="lm")
        q = ease((t - 0.4) / 1.0); xs = 110 + d.textlength(deger, font=F("BlackItalic", 104)) + 40
        if xs < kw - 80:
            d.line([xs, 168, xs + (kw - 60 - xs) * q, 168], fill=MAVI, width=10); d.ellipse([xs - 10, 158, xs + 10, 178], fill=MAVI)
        kat.alpha_composite(k, (x, 760))

    @staticmethod
    def damga(kat, ust, alt, t):
        p = pop((t - 0.25) / 0.35)
        if p <= 0: return
        k = Image.new("RGBA", (860, 300), (0, 0, 0, 0)); d = ImageDraw.Draw(k)
        d.rounded_rectangle([0, 0, 859, 299], 40, fill=(255, 255, 255, 240)); d.rounded_rectangle([12, 12, 847, 287], 32, outline=KOYU_YESIL, width=8)
        d.ellipse([46, 90, 166, 210], fill=KOYU_YESIL); d.line([(76, 152), (100, 178), (140, 118)], fill=BEYAZ, width=14, joint="curve")
        fu = F("Black", 66)
        while d.textlength(ust, font=fu) > 630 and fu.size > 40: fu = F("Black", fu.size - 4)
        d.text((200, 110), ust, font=fu, fill=KOYU, anchor="lm"); d.text((200, 196), alt, font=F("Black", 86), fill=KOYU_YESIL, anchor="lm")
        s = 0.6 + 0.4 * p; k = k.resize((int(860 * s), int(300 * s)), Image.BILINEAR).rotate(-4 * p, expand=True, resample=Image.BICUBIC)
        kat.alpha_composite(k, (int((W - k.width) / 2), int(840 - k.height / 2)))

    @staticmethod
    def liste(kat, satirlar, t):
        for i, s in enumerate(satirlar[:4]):
            p = ease((t - 0.1 - i * 0.4) / 0.3)
            if p <= 0: continue
            x = int(110 - (1 - p) * 400)
            k = Image.new("RGBA", (860, 120), (0, 0, 0, 0)); d = ImageDraw.Draw(k)
            d.rounded_rectangle([0, 0, 859, 119], 34, fill=(255, 255, 255, int(240 * p)))
            d.ellipse([22, 18, 106, 102], fill=KOYU_YESIL); d.line([(44, 60), (60, 78), (86, 42)], fill=BEYAZ, width=10)
            d.text((136, 60), s, font=F("Black", 56), fill=KOYU, anchor="lm")
            kat.alpha_composite(k, (x, 640 + i * 150))

    def etiket(self, kat, metin, t):
        p = pop(t / 0.35)
        if p <= 0: return
        f = F("BlackItalic", 64); w = int(ImageDraw.Draw(kat).textlength(metin, font=f)) + 80
        k = Image.new("RGBA", (w, 130), (0, 0, 0, 0)); d = ImageDraw.Draw(k)
        d.rounded_rectangle([0, 0, w - 1, 129], 40, fill=(10, 14, 22, 220)); d.rounded_rectangle([0, 0, w - 1, 129], 40, outline=SARI, width=5)
        d.text((w / 2, 66), metin, font=f, fill=SARI, anchor="mm")
        s = max(0.05, p); k = k.resize((int(w * s), int(130 * s)), Image.BILINEAR)
        kat.alpha_composite(k, (int((W - k.width) / 2), int(1030 - k.height / 2)))

    def kapanis(self, t, arka, yorum):
        a = ease(t / 0.3)
        im = ImageEnhance.Brightness(arka.filter(ImageFilter.GaussianBlur(14))).enhance(0.45).convert("RGBA")
        s = 0.85 + 0.15 * pop(t / 0.4)
        lg = Image.open(LOGO).convert("RGBA").resize((int(300 * s), int(300 * s)), Image.LANCZOS)
        im.alpha_composite(lg, (int((W - lg.width) / 2), int(430 - lg.height / 2)))
        golge_metin(im, (W / 2, 720), "Detay ve konum için", F("SemiBold", 54), BEYAZ)
        golge_metin(im, (W / 2, 820), f"yoruma {yorum} yaz", F("Black", 100), SARI)
        n = 1 + 0.04 * math.sin(t * 7); bw, bh = int(820 * n), int(150 * n)
        b = Image.new("RGBA", (bw, bh), (0, 0, 0, 0)); d = ImageDraw.Draw(b)
        d.rounded_rectangle([0, 0, bw - 1, bh - 1], bh // 2, fill=YESIL)
        d.text((bw / 2, bh / 2), f"WhatsApp  {TEL}", font=F("Black", int(58 * n)), fill=BEYAZ, anchor="mm")
        im.alpha_composite(b, (int((W - bw) / 2), int(1010 - bh / 2)))
        golge_metin(im, (W / 2, 1150), WEB, F("SemiBold", 40), (230, 230, 230))
        return im if a >= 1 else Image.blend(arka.convert("RGBA"), im, a)


# ---------------------------------------------------------------- fotoğraf
def foto_yukle(yol):
    im = ImageOps.exif_transpose(Image.open(yol)).convert("RGB")
    im = ImageEnhance.Contrast(ImageEnhance.Color(im).enhance(1.10)).enhance(1.05)
    s = max(H * 1.10 / im.height, W * 1.15 / im.width)
    im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    return im.filter(ImageFilter.UnsharpMask(2, 50, 2)) if s > 1.2 else im


HAREKET = {"yaklas": ("zoom", 0.5), "uzaklas": ("geri", 0.5), "saga_kay": ("sag", 0.5), "sola_kay": ("sol", 0.5),
           "yukari_kalk": ("zoom", 0.5), "asagi_in": ("zoom", 0.5)}


def foto_kare(foto, hareket, p, ts):
    tur, merkez = HAREKET.get(hareket or "", ("sag", 0.5))
    k = 1.0 + 0.08 * (1 - ease(ts / 0.35))                      # kesmede "yumruk"
    z = {"zoom": 1.0 + 0.10 * p, "geri": 1.10 - 0.10 * p}.get(tur, 1.0) * k
    vw, vh = W / z, H / z
    mx, my = max(0.0, foto.width - vw), max(0.0, foto.height - vh)
    x = mx * {"sag": merkez - 0.18 + 0.36 * p, "sol": merkez + 0.18 - 0.36 * p}.get(tur, merkez)
    x = max(0.0, min(mx, x))
    return foto.resize((W, H), Image.BILINEAR, box=(x, my * 0.5, x + vw, my * 0.5 + vh))


# ---------------------------------------------------------------- uydu (Esri karoları, parsel altın çizgi)
def _px(lon, lat, z):
    n = 256 * 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def _mpp(lat, z):
    return 156543.03392 * math.cos(math.radians(lat)) / 2 ** z


def _halka(geo):
    g = geo.get("geometry", geo) if isinstance(geo, dict) else geo
    if g.get("type") == "FeatureCollection": g = g["features"][0]["geometry"]
    if g["type"] == "MultiPolygon": return g["coordinates"][0][0]
    return g["coordinates"][0]


def karo_getir(z, x, y, onbellek):
    yol = os.path.join(onbellek, f"{z}_{x}_{y}.jpg")
    if not os.path.exists(yol):
        with urllib.request.urlopen(urllib.request.Request(ESRI.format(z=z, x=x, y=y), headers=UA), timeout=30) as r:
            veri = r.read()
        open(yol, "wb").write(veri)
    return Image.open(yol).convert("RGB")


class Uydu:
    """Parsel merkezli iki katman (z16 geniş, z18 yakın) mozaik; görünüm genişliğine (metre) göre kare üretir."""
    def __init__(self, geo, onbellek, getir=karo_getir):
        halka = _halka(geo); self.halka = halka
        lo = [p[0] for p in halka]; la = [p[1] for p in halka]
        self.lon, self.lat = (min(lo) + max(lo)) / 2, (min(la) + max(la)) / 2
        x0, y0 = _px(min(lo), max(la), 0); x1, y1 = _px(max(lo), min(la), 0)
        en_m = max((x1 - x0), (y1 - y0) * W / H) * _mpp(self.lat, 0)
        self.son_m = max(70.0, min(300.0, en_m * 2.4))          # parsel ekranın ~%40'ını kaplasın
        self.bas_m = max(900.0, self.son_m * 6)
        os.makedirs(onbellek, exist_ok=True)
        self.katman = []
        for z, en in ((16, self.bas_m * 1.05), (18, min(self.bas_m, 420.0))):
            self.katman.append(self._mozaik(z, en, onbellek, getir))

    def _mozaik(self, z, en_m, onbellek, getir):
        mpp = _mpp(self.lat, z); yw = en_m / mpp / 2; yh = yw * H / W
        cx, cy = _px(self.lon, self.lat, z)
        tx0, ty0, tx1, ty1 = int((cx - yw) // 256), int((cy - yh) // 256), int((cx + yw) // 256), int((cy + yh) // 256)
        im = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                im.paste(getir(z, tx, ty, onbellek), ((tx - tx0) * 256, (ty - ty0) * 256))
        ox, oy = tx0 * 256, ty0 * 256
        im = ImageEnhance.Color(ImageEnhance.Contrast(im).enhance(1.06)).enhance(1.12)
        # parsel altın çizgi (katman çözünürlüğünde; yakın katmanda ince, geniş katmanda kalın)
        d = ImageDraw.Draw(im, "RGBA"); nokt = [(_px(p[0], p[1], z)[0] - ox, _px(p[0], p[1], z)[1] - oy) for p in self.halka]
        d.polygon(nokt, fill=(255, 200, 0, 40))
        d.line(nokt + [nokt[0]], fill=(255, 200, 0, 255), width=3 if z == 18 else 2, joint="curve")
        return {"im": im, "mpp": mpp, "cx": cx - ox, "cy": cy - oy, "en": en_m}

    def kare(self, vw_m):
        def kes(k):
            pw = vw_m / k["mpp"]; ph = pw * H / W
            x0 = max(0, min(k["im"].width - pw, k["cx"] - pw / 2)); y0 = max(0, min(k["im"].height - ph, k["cy"] - ph / 2))
            return k["im"].resize((W, H), Image.BICUBIC, box=(x0, y0, x0 + pw, y0 + ph))
        yakin = self.katman[1]; sinir = yakin["en"]
        if vw_m >= sinir: return kes(self.katman[0])
        g = min(1.0, (sinir - vw_m) / (sinir * 0.3))
        return kes(yakin) if g >= 1 else Image.blend(kes(self.katman[0]), kes(yakin), g)

    def gorunum(self, q):
        return math.exp(math.log(self.bas_m) + (math.log(self.son_m) - math.log(self.bas_m)) * ease(q))


# ---------------------------------------------------------------- sahne türünü sözden çıkar
def ust_katman(s, il):
    soz = (s.get("soz") or "").replace("İ", "i").replace("I", "ı").lower(); tip = s.get("tip")
    if tip == "fiyat": return ("fiyat",)
    if "ruhsat" in soz or re.search(r"proje(si)? hazır", soz):
        ust = "PROJE + RUHSAT" if ("proje" in soz and "ruhsat" in soz) else ("RUHSAT" if "ruhsat" in soz else "PROJE")
        return ("damga", ust, "HAZIR")
    alt = []
    if "asfalt" in soz: alt.append("Asfalt yol")
    elif re.search(r"\byol\b|\byol,", soz) and "cephe" not in soz: alt.append("Yol")
    if "elektri" in soz: alt.append("Elektrik")
    if "şebeke" in soz: alt.append("Şebeke suyu")
    elif re.search(r"\bsu\b|suyu", soz): alt.append("Su")
    if "düz zemin" in soz: alt.append("Düz zemin")
    if len(alt) >= 2: return ("liste", alt)
    if re.search(r"^denize|denize .*(metre|kilometre)", soz) and (il.get("sea_distance") or s.get("deniz")):
        return ("mesafe", "DENİZE", str(s.get("deniz") or il.get("sea_distance")).strip())
    if "artı" in soz:
        k = ekran_yazisi(s.get("soz")); r = re.search(r"\d\+\d", k)
        oda = str(il.get("room_count") or "").strip() or (r.group(0) if r else "")
        ciplar = [(oda, "oda")] if oda else []
        mm = re.findall(r"([\d.]+) m²", k)
        if mm: ciplar.append((f"{mm[0]} m²", "yaşam alanı"))
        if il.get("area_m2") and (not mm or mm[0] != _bicim(int(float(il["area_m2"])))):
            ciplar.append((f"{_bicim(int(float(il['area_m2'])))} m²", "arsa"))
        return ("cip", ciplar[:3])
    return None


def ilk_cumle_sonu(yol, en_az=1.6):
    """İlk uzun duraklamanın (cümle arası) ortası; yoksa None."""
    r = subprocess.run(["ffmpeg", "-i", yol, "-af", "silencedetect=n=-35dB:d=0.22", "-f", "null", "-"], capture_output=True, text=True)
    bas = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r.stderr)]
    son = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    for b, e in zip(bas, son):
        if b >= en_az and e < sure(yol) - 0.5: return (b + e) / 2
    return None


# ---------------------------------------------------------------- ana akış
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--is", dest="is_", required=True); ap.add_argument("--cikis", required=True)
    ap.add_argument("--karo-onbellek", default=os.environ.get("KARO_ONBELLEK", os.path.expanduser("~/.cache/esri_karo")))
    a = ap.parse_args()
    job = json.load(open(a.is_)); il = job.get("ilan") or {}
    sahneler = [s for s in job["sahneler"] if s.get("ses")]
    tmp = tempfile.mkdtemp(prefix="v7_")
    kat = Katmanlar(job)
    konut = il.get("category") == "ev" or bool(il.get("alt_tur")) or il.get("category") == "arsa-ev"

    # sesler: sessizlik kırpılır, %8 hızlandırılır, temizlenir
    import ses_isle
    for i, s in enumerate(sahneler):
        ham = indir(s["ses"], os.path.join(tmp, f"h{i}.mp3"))
        cik = os.path.join(tmp, f"s{i}.wav")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", ham, "-af",
                        "silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.05,areverse,"
                        "silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.08,areverse,"
                        f"atempo={HIZ}" + ses_isle.temiz(), "-ar", "44100", "-ac", "2", cik], check=True)
        if s.get("tip") == "kapanis":       # kapanışta yalnız ilk cümle ("… yoruma ARSA yazın ya da hemen arayın."): kısa kapanış
            kes = ilk_cumle_sonu(cik)
            if kes:
                kisa = os.path.join(tmp, f"s{i}k.wav")
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", cik, "-t", f"{kes:.2f}", "-af", f"afade=t=out:st={max(0, kes - 0.12):.2f}:d=0.12", kisa], check=True)
                cik = kisa
        s["_ses"] = cik; s["_sure"] = sure(cik)

    # görseller
    fotolar = {}
    def foto(u):
        if not u: return None
        if u not in fotolar:
            try: fotolar[u] = foto_yukle(indir(u, os.path.join(tmp, f"f{len(fotolar)}.jpg")))
            except Exception as e:
                log("fotoğraf açılamadı:", u, e); fotolar[u] = None
        return fotolar[u]
    yedek = next((foto(u) for u in [x.get("foto") for x in sahneler] + list(job.get("galeri") or []) if u and foto(u) is not None), None)
    if yedek is None: sys.exit("v7: hiç fotoğraf yok")

    uydu = None
    if job.get("parsel") and any(s.get("tip") == "harita" for s in sahneler):
        try:
            uydu = Uydu(job["parsel"], a.karo_onbellek); log("uydu hazır:", round(uydu.bas_m), "m →", round(uydu.son_m), "m")
        except Exception as e:
            log("uydu karoları alınamadı, fotoğrafla devam:", e)
    bicim = "v7-uydu" if uydu else "v7-vitrin"

    # zaman çizelgesi
    bas, t = [], 0.0
    for s in sahneler:
        s["_uzun"] = s["_sure"] + BOSLUK if s.get("tip") != "kapanis" else max(KAPANIS_MIN, s["_sure"] + 0.4)
        bas.append(t); t += s["_uzun"]
    toplam = t
    girdi, filtre = [], []
    for i, (s, b) in enumerate(zip(sahneler, bas)):
        girdi += ["-i", s["_ses"]]; filtre.append(f"[{i}:a]adelay={int(b * 1000)}|{int(b * 1000)}[a{i}]")
    filtre.append("".join(f"[a{i}]" for i in range(len(sahneler))) + f"amix=inputs={len(sahneler)}:normalize=0,apad,atrim=0:{toplam:.2f}" + (ses_isle.son() or ",loudnorm=I=-14:TP=-1.5") + "[ses]")
    ses_yol = os.path.join(tmp, "ses.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *girdi, "-filter_complex", ";".join(filtre), "-map", "[ses]", "-ar", "44100", ses_yol], check=True)

    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-i", ses_yol, "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
                          "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", a.cikis], stdin=subprocess.PIPE)
    yorum = "EV" if konut else "ARSA"
    kapanis_arka = None
    ust = [ust_katman(s, il) for s in sahneler]
    yazi = [ekran_yazisi(s.get("soz")) for s in sahneler]
    for fi in range(int(toplam * FPS)):
        tt = fi / FPS
        i = max(j for j in range(len(bas)) if bas[j] <= tt); s = sahneler[i]; ts = tt - bas[i]; pr = ts / s["_uzun"]
        if s.get("tip") == "kapanis":
            if kapanis_arka is None: kapanis_arka = foto_kare(foto(job.get("kapak_foto")) or yedek, "yaklas", 0.0, 1.0)
            kare = kat.kapanis(ts, kapanis_arka, yorum)
        else:
            if s.get("tip") == "harita" and uydu:
                kare = uydu.kare(uydu.gorunum(min(1.0, ts / (s["_uzun"] * 0.85)))).convert("RGBA")
                kat.kucuk_not(kare, ESRI_ATIF)
                if ts > s["_uzun"] * 0.78 and (il.get("ada") or il.get("parsel")):
                    kat.etiket(kare, " · ".join(x for x in (f"Ada {il['ada']}" if il.get("ada") else "", f"Parsel {il['parsel']}" if il.get("parsel") else "") if x), ts - s["_uzun"] * 0.78)
            else:
                fo = foto(s.get("foto")) or yedek
                kare = foto_kare(fo, s.get("hareket"), pr, ts).convert("RGBA")
                u = ust[i]
                if u and u[0] == "fiyat" and kat.fiyat: kat.kart(kare, "SATIŞ FİYATI", kat.fiyat, ts)
                elif u and u[0] == "damga": kat.damga(kare, u[1], u[2], ts)
                elif u and u[0] == "liste": kat.liste(kare, u[1], ts)
                elif u and u[0] == "mesafe": kat.mesafe(kare, u[1], u[2], ts)
                elif u and u[0] == "cip": kat.ciplar(kare, u[1], ts)
            kat.ust_bant(kare, tt)
            kat.altyazi(kare, yazi[i], ts)
        p.stdin.write(kare.convert("RGB").tobytes())
    p.stdin.close()
    if p.wait(): sys.exit("v7: ffmpeg başarısız")
    rapor = {"sure_sn": round(toplam, 1), "sablon": bicim, "sahne": len(sahneler)}
    json.dump(rapor, open(os.path.join(os.path.dirname(os.path.abspath(a.cikis)), "video-rapor.json"), "w"), ensure_ascii=False)
    log("bitti", a.cikis, rapor)


if __name__ == "__main__":
    main()
