#!/usr/bin/env python3
"""YAVUZYİĞİT ilan videosu — Şablon v4 (ücretsiz, tam kalite 1080x1920).

Her kare Python (Pillow) ile çizilir, ffmpeg ile MP4'e dönüştürülür.
Girdi: iş dosyası (JSON) — n8n'deki "Senaryo Hazırla" çıktısı + her sahnenin ses dosyası.

{
  "ilan_id": "...", "link": "https://...",
  "sahneler": [
    {"no":1,"tip":"kanca","soz":"...","ust":"SATILIK ARSA • KOCAALİ","ekran":"...","gorsel":"url|yol","ses":"url|yol"},
    {"tip":"konum","ekran":"Kocaali / Kozluk","alt":"365 m² arsa", ...},
    {"tip":"detay","imar":"Yüzde 40","deniz":"3 km", ...},
    {"tip":"fiyat","ekran":"1.150.000 TL", ...},
    {"tip":"kapanis", ...}
  ]
}
Kullanım: sablon_v4.py --is is.json --cikis video.mp4 [--muzik muzik.mp3]
"""
import argparse, json, math, os, re, subprocess, sys, tempfile, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageEnhance, ImageOps

W, H, FPS = 1080, 1920, 30
BURADA = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BURADA)
FONT_DIR = os.path.join(BURADA, "fonts")
KIRMIZI = (200, 16, 46)
ALTIN = (212, 175, 55)
ALTIN_ACIK = (245, 222, 150)
KOYU = (11, 15, 25)
BEYAZ = (255, 255, 255)
YESIL = (37, 211, 102)
# marka bilgileri koda gömülü değil: marka.json (ya da MARKA_TELEFON / MARKA_SITE ortam değişkenleri)
def _marka():
    import json as _j
    try: m = _j.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "marka.json"), encoding="utf-8"))
    except Exception: m = {}
    return os.environ.get("MARKA_TELEFON") or m.get("telefon") or "0532 627 61 94", os.environ.get("MARKA_SITE") or m.get("site") or "yavuzyigitgayrimenkul.com"
TEL, WEB = _marka()
GECIS = 0.35       # sahne geçişi (sn)
PAY = 0.25         # sesler arası nefes payı (sn)
UA = {"User-Agent": "Mozilla/5.0 (yavuzyigit-video)"}

_fc = {}
def font(agirlik, boy):
    k = (agirlik, boy)
    if k not in _fc:
        yol = os.path.join(FONT_DIR, f"Montserrat-{agirlik}.ttf")
        if not os.path.exists(yol):
            yol = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        _fc[k] = ImageFont.truetype(yol, boy)
    return _fc[k]

def buyuk(s):
    return str(s).replace("i", "İ").replace("ı", "I").upper()

# ---------- yardımcılar ----------
def indir(kaynak, hedef):
    if os.path.exists(str(kaynak)):
        return kaynak
    req = urllib.request.Request(kaynak, headers=UA)
    with urllib.request.urlopen(req, timeout=90) as r, open(hedef, "wb") as f:
        f.write(r.read())
    return hedef

def sure(yol):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                          "-of", "csv=p=0", yol]).strip())

def konusma_araligi(yol):
    """Sesin başındaki ve sonundaki sessizliği bulur → (başlangıç, bitiş)."""
    d = sure(yol)
    out = subprocess.run(["ffmpeg", "-i", yol, "-af", "silencedetect=n=-38dB:d=0.12", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    bas, son = 0.0, d
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", out)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", out)]
    if starts and starts[0] < 0.05 and ends:
        bas = ends[0]
    if starts and starts[-1] > d * 0.6 and (len(ends) < len(starts) or ends[-1] >= d - 0.05):
        son = starts[-1]
    return bas, max(son, bas + 0.5)

def kolay(t):            # ease-out cubic
    t = max(0.0, min(1.0, t)); return 1 - (1 - t) ** 3

def kolay_geri(t):       # back-out (hafif zıplama)
    t = max(0.0, min(1.0, t)); c = 1.70158
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2

def yuvarlak(d, xy, r, fill):
    d.rounded_rectangle(xy, r, fill=fill)

def kat(taban, ust, x=0, y=0, alfa=1.0):
    """RGBA katmanı tabanın üstüne alfa ile koyar."""
    if alfa <= 0: return
    if alfa < 1:
        a = ust.getchannel("A").point(lambda v: int(v * alfa))
        ust = ust.copy(); ust.putalpha(a)
    taban.alpha_composite(ust, (int(x), int(y)))

def satir_bol(d, metin, f, maxw):
    kel, satirlar, cur = metin.split(), [], ""
    for k in kel:
        t = (cur + " " + k).strip()
        if d.textlength(t, font=f) <= maxw: cur = t
        else:
            if cur: satirlar.append(cur)
            cur = k
    if cur: satirlar.append(cur)
    return satirlar

# ---------- fotoğraf hazırlığı ----------
def foto_hazirla(yol, koyu=False, afis=False):
    im = ImageOps.exif_transpose(Image.open(yol)).convert("RGB")
    # canlılık: gerçek doygunluk + hafif kontrast + netlik
    im = ImageEnhance.Color(im).enhance(1.32)
    im = ImageEnhance.Contrast(im).enhance(1.10)
    im = ImageEnhance.Brightness(im).enhance(1.03)
    im = im.filter(ImageFilter.UnsharpMask(radius=2, percent=60, threshold=3))
    # 1.22x büyüklükte kapla (Ken Burns payı)
    bw, bh = int(W * 1.22), int(H * 1.22)
    if afis and not koyu:
        # tek görsel ilan afişiyse: afiş kesilmeden üst bölümde, arkada bulanık hali
        zemin = ImageOps.fit(im, (bw, bh), Image.LANCZOS).filter(ImageFilter.GaussianBlur(30))
        zemin = Image.blend(zemin, Image.new("RGB", zemin.size, KOYU), 0.35)
        kutu_w, kutu_h = int(bw * 0.84), int(bh * 0.50)
        on = ImageOps.contain(im, (kutu_w, kutu_h), Image.LANCZOS)
        zemin.paste(on, ((bw - on.width) // 2, int(bh * 0.17)))
        return zemin
    im = ImageOps.fit(im, (bw, bh), Image.LANCZOS)
    if koyu:
        im = im.filter(ImageFilter.GaussianBlur(18))
        im = Image.blend(im, Image.new("RGB", im.size, (70, 6, 18)), 0.62)
    return im

def ken_burns(im, t, sure_, yon):
    """yon: 0 yakınlaş, 1 uzaklaş, 2 sağa kay, 3 sola kay"""
    bw, bh = im.size
    p = kolay(t / max(sure_, 0.01)) * 0.85 + (t / max(sure_, 0.01)) * 0.15
    if yon == 0:   z = 1.0 + 0.16 * p; cx, cy = 0.5, 0.48
    elif yon == 1: z = 1.16 - 0.16 * p; cx, cy = 0.5, 0.52
    elif yon == 2: z = 1.06; cx, cy = 0.38 + 0.24 * p, 0.5
    else:          z = 1.06; cx, cy = 0.62 - 0.24 * p, 0.5
    gw, gh = bw / z / 1.0, bh / z / 1.0
    gw, gh = min(gw, bw), min(gh, bh)
    # çerçeve 9:16 korunur
    oran = W / H
    if gw / gh > oran: gw = gh * oran
    else: gh = gw / oran
    x0 = max(0, min(bw - gw, cx * bw - gw / 2)); y0 = max(0, min(bh - gh, cy * bh - gh / 2))
    return im.resize((W, H), Image.BILINEAR, box=(x0, y0, x0 + gw, y0 + gh))

# ---------- sabit katmanlar ----------
def gradyan(yuk, alt=True, a_max=235, renk=KOYU):
    g = Image.new("RGBA", (W, yuk), (0, 0, 0, 0)); d = ImageDraw.Draw(g)
    for y in range(yuk):
        r = y / yuk if alt else 1 - y / yuk
        a = int(a_max * (r ** 1.6))
        d.line([(0, y), (W, y)], fill=renk + (a,))
    return g

def vinyet():
    v = Image.new("L", (W // 4, H // 4), 0); d = ImageDraw.Draw(v)
    d.ellipse([-W // 8, -H // 10, W // 4 + W // 8, H // 4 + H // 10], fill=255)
    v = v.filter(ImageFilter.GaussianBlur(40)).resize((W, H))
    m = Image.new("RGBA", (W, H), (0, 0, 0, 0)); m.putalpha(v.point(lambda x: int((255 - x) * 0.55)))
    return m

def marka_plakasi():
    f1, f2 = font("Black", 40), font("SemiBold", 22)
    im = Image.new("RGBA", (560, 120), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    w1 = d.textlength("YAVUZYİĞİT", font=f1)
    tw = max(w1, d.textlength("G A Y R İ M E N K U L", font=f2)) + 70
    yuvarlak(d, [0, 0, tw, 112], 22, (11, 15, 25, 150))
    d.rectangle([18, 22, 24, 90], fill=KIRMIZI + (255,))
    d.text((40, 14), "YAVUZYİĞİT", font=f1, fill=ALTIN + (255,))
    d.text((42, 66), "G A Y R İ M E N K U L", font=f2, fill=BEYAZ + (235,))
    return im.crop((0, 0, int(tw) + 2, 114))

# ---------- metin parçaları ----------
def etiket(metin, zemin, renk=BEYAZ, boy=38, agirlik="ExtraBold", px=30, py=14, r=14):
    f = font(agirlik, boy)
    tmp = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    bb = tmp.textbbox((0, 0), metin, font=f)
    w, h = bb[2] - bb[0] + px * 2, bb[3] - bb[1] + py * 2
    im = Image.new("RGBA", (int(w), int(h)), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    yuvarlak(d, [0, 0, w - 1, h - 1], r, zemin + (255,) if len(zemin) == 3 else zemin)
    d.text((px - bb[0], py - bb[1]), metin, font=f, fill=renk + (255,))
    return im

def baslik_kelimeleri(metin, boy, maxw, renk=BEYAZ, agirlik="Black"):
    """Başlığı kelime kelime yerleşimiyle döndürür: [(kelime, x, y, w)], toplam yükseklik"""
    f = font(agirlik, boy); d = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    satirlar = satir_bol(d, metin, f, maxw)
    sonuc, y = [], 0
    for s in satirlar:
        x = 0
        for k in s.split():
            w = d.textlength(k, font=f)
            sonuc.append((k, x, y, w)); x += w + d.textlength(" ", font=f)
        y += int(boy * 1.08)
    return sonuc, y, f

def golgeli_metin(d, xy, metin, f, renk, golge=8, kalinlik=0):
    x, y = xy
    d.text((x + 3, y + 5), metin, font=f, fill=(0, 0, 0, 150))
    if kalinlik:
        d.text((x, y), metin, font=f, fill=renk, stroke_width=kalinlik, stroke_fill=(0, 0, 0, 200))
    else:
        d.text((x, y), metin, font=f, fill=renk)

# ---------- altyazı zamanlaması ----------
_BIR = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"]
_ON = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"]
def _uc(n):
    y, o, b = n // 100, (n % 100) // 10, n % 10
    p = (["yüz"] if y == 1 else [_BIR[y] + " yüz"] if y else []) + ([_ON[o]] if o else []) + ([_BIR[b]] if b else [])
    return " ".join(p)
def sayi_soz(n):
    n = int(n)
    if n == 0: return "sıfır"
    p = []
    for bol, ad in ((10**9, "milyar"), (10**6, "milyon"), (1000, "bin")):
        q, n = divmod(n, bol)
        if q: p.append("bin" if (ad == "bin" and q == 1) else _uc(q) + " " + ad)
    if n: p.append(_uc(n))
    return " ".join(p)
def okunus(kelime):
    """Ekrandaki kelimenin söylenişi (zamanlama ağırlığı için)."""
    rakam = re.sub(r"[^\d]", "", kelime)
    if not rakam:
        return kelime.replace("m²", "metrekare")
    on_sifir = len(rakam) - len(rakam.lstrip("0"))
    return ("sıfır " * on_sifir + (sayi_soz(rakam) if rakam.lstrip("0") else "")).strip()

def kelime_zamanlari(soz, bas, son):
    kel = soz.replace("—", " ").split()
    agirlik = [len(re.sub(r"[^\wçğıöşüÇĞİÖŞÜ ]", "", okunus(k))) + 2.2 * len(okunus(k).split()) + (3 if re.search(r"[.!?,:]$", k) else 0) for k in kel]
    top = sum(agirlik) or 1; t = bas; z = []
    for k, a in zip(kel, agirlik):
        dt = (son - bas) * a / top; z.append((k, t, t + dt)); t += dt
    return z

def altyazi_parcalari(z, maks_harf=18):
    parcalar, cur = [], []
    for k in z:
        metin = " ".join(x[0] for x in cur + [k])
        if cur and (len(metin) > maks_harf or re.search(r"[.!?,:]$", cur[-1][0])):
            parcalar.append(cur); cur = [k]
        else:
            cur.append(k)
    if cur: parcalar.append(cur)
    return parcalar

def altyazi_ciz(taban, parcalar, t, yer=0.40):
    for p in parcalar:
        if p[0][1] - 0.05 <= t < p[-1][2] + 0.12:
            break
    else:
        return
    f = font("Black", 76)
    hedef, taban = taban, Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(taban)
    kel = [x[0] for x in p]
    ws = [d.textlength(k, font=f) for k in kel]; bosluk = d.textlength(" ", font=f)
    top = sum(ws) + bosluk * (len(kel) - 1)
    yer = yer * H
    giris = kolay_geri((t - p[0][1] + 0.05) / 0.18)
    olcek = 0.86 + 0.14 * giris
    x = (W - top) / 2; y = yer
    for k, w, (_, a, b) in zip(kel, ws, p):
        aktif = a <= t < b + 0.05
        renk = ALTIN_ACIK + (255,) if aktif else BEYAZ + (255,)
        if aktif:
            pad = 10
            yuvarlak(d, [x - pad, y - 4, x + w + pad, y + 92], 16, KIRMIZI + (235,))
            renk = BEYAZ + (255,)
        d.text((x, y + (1 - olcek) * 40), k, font=f, fill=renk, stroke_width=5, stroke_fill=(0, 0, 0, 230))
        x += w + bosluk
    hedef.alpha_composite(taban)

# ---------- sahne çizimleri ----------
def bilgi_karti(sahne, t, fiyat_metni):
    """Alt bilgi kartı (RGBA, W x ~) ve dikey konumu döndürür."""
    tip = sahne["tip"]
    kart = Image.new("RGBA", (W, 760), (0, 0, 0, 0)); d = ImageDraw.Draw(kart)
    x0, y = 64, 0
    ilerle = kolay((t - 0.08) / 0.45)
    if tip == "kanca":
        e = etiket(sahne.get("ust", "SATILIK"), KIRMIZI, boy=34)
        kat(kart, e, x0, y, ilerle); y += e.height + 26
        kel, yuk, f = baslik_kelimeleri(sahne.get("ekran", ""), 104, W - 140)
        for i, (k, kx, ky, kw) in enumerate(kel):
            p = kolay_geri((t - 0.15 - i * 0.09) / 0.35)
            if p <= 0: continue
            golgeli_metin(d, (x0 + kx, y + ky + (1 - p) * 60), k, f, BEYAZ + (int(255 * min(1, p * 1.4)),))
        y += yuk + 24
        if fiyat_metni:
            e = etiket(fiyat_metni, BEYAZ, KIRMIZI, boy=52, agirlik="Black", px=34, py=16)
            p = kolay_geri((t - 0.75) / 0.4)
            if p > 0:
                e2 = e.resize((max(1, int(e.width * (0.6 + 0.4 * p))), max(1, int(e.height * (0.6 + 0.4 * p)))))
                kat(kart, e2, x0, y + (e.height - e2.height) / 2, min(1, p))
            y += e.height
    elif tip == "konum":
        e = etiket("KONUM", KIRMIZI, boy=32); kat(kart, e, x0, y, ilerle); y += e.height + 22
        # konum iğnesi
        pin = Image.new("RGBA", (80, 100), (0, 0, 0, 0)); pd = ImageDraw.Draw(pin)
        pd.ellipse([8, 4, 72, 68], fill=ALTIN + (255,)); pd.polygon([(14, 50), (66, 50), (40, 96)], fill=ALTIN + (255,))
        pd.ellipse([28, 24, 52, 48], fill=KOYU + (255,))
        p = kolay_geri((t - 0.1) / 0.4)
        if p > 0: kat(kart, pin, x0, y + 8 + (1 - p) * -40, min(1, p))
        kel, yuk, f = baslik_kelimeleri(sahne.get("ekran", ""), 92, W - 240)
        for i, (k, kx, ky, kw) in enumerate(kel):
            p = kolay((t - 0.2 - i * 0.08) / 0.35)
            if p <= 0: continue
            golgeli_metin(d, (x0 + 104 + kx + (1 - p) * 50, y + ky), k, f, BEYAZ + (int(255 * p),))
        y += max(yuk, 100) + 26
        if sahne.get("alt"):
            e = etiket(sahne["alt"], ALTIN, KOYU, boy=50, agirlik="Black", px=30, py=14)
            p = kolay_geri((t - 0.6) / 0.4)
            if p > 0: kat(kart, e, x0 + (1 - p) * -80, y, min(1, p))
            y += e.height
    elif tip == "detay":
        satirlar = []
        if sahne.get("imar"): satirlar.append(("İMAR", sahne["imar"], KIRMIZI))
        if sahne.get("deniz"): satirlar.append(("DENİZE", sahne["deniz"], (20, 120, 200)))
        for i, (bas, deger, renk) in enumerate(satirlar):
            p = kolay((t - 0.1 - i * 0.35) / 0.4)
            if p <= 0: y += 150; continue
            kartcik = Image.new("RGBA", (W - 128, 132), (0, 0, 0, 0)); kd = ImageDraw.Draw(kartcik)
            yuvarlak(kd, [0, 0, W - 129, 131], 26, (255, 255, 255, 235))
            yuvarlak(kd, [18, 18, 214, 113], 18, renk + (255,))
            fb = font("Black", 34); bw = kd.textlength(bas, font=fb)
            kd.text((116 - bw / 2, 44), bas, font=fb, fill=BEYAZ + (255,))
            boy = 58
            while boy > 30 and kd.textlength(deger, font=font("Black", boy)) > W - 128 - 246 - 30:
                boy -= 2
            fd = font("Black", boy)
            kd.text((246, 66 - boy * 0.62), deger, font=fd, fill=KOYU + (255,))
            kat(kart, kartcik, x0 + (1 - p) * 120, y, p)
            y += 152
    elif tip == "fiyat":
        e = etiket("SATIŞ FİYATI", ALTIN, KOYU, boy=32); kat(kart, e, x0, y, ilerle); y += e.height + 18
        hedef = int(re.sub(r"\D", "", sahne.get("ekran", "0")) or 0)
        p = kolay((t - 0.15) / 0.9)
        adim = 10000 if hedef >= 100000 else 1
        deger = int(hedef * p) // adim * adim if p < 1 else hedef
        metin = f"{deger:,}".replace(",", ".")
        f = font("Black", 150); d.text((x0 + 4, y + 8), metin, font=f, fill=(0, 0, 0, 160))
        d.text((x0, y), metin, font=f, fill=BEYAZ + (255,))
        tw = d.textlength(metin, font=f)
        d.text((x0 + tw + 18, y + 72), "TL", font=font("Black", 70), fill=ALTIN + (255,))
        y += 190
        if p >= 1:
            pp = kolay_geri((t - 1.1) / 0.35)
            d.rounded_rectangle([x0, y, x0 + int(420 * min(1, pp)), y + 12], 6, fill=KIRMIZI + (255,))
        y += 30
    return kart, y

def kapanis_ciz(hedef, t):
    taban = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    _kapanis(taban, t)
    hedef.alpha_composite(taban)

def _kapanis(taban, t):
    d = ImageDraw.Draw(taban)
    cy = 560
    p = kolay_geri((t - 0.05) / 0.5)
    e = etiket("YAVUZYİĞİT GAYRİMENKUL", ALTIN, KOYU, boy=36, agirlik="Black", px=34, py=16)
    if p > 0: kat(taban, e, (W - e.width) / 2, cy - (1 - p) * 40, min(1, p))
    cy += e.height + 60
    for i, satir in enumerate(["Yoruma", "ARSA yaz"]):
        p = kolay_geri((t - 0.3 - i * 0.15) / 0.4)
        if p <= 0: continue
        f = font("Black", 150 if i else 120)
        w = d.textlength(satir, font=f)
        renk = (ALTIN_ACIK if i else BEYAZ) + (int(255 * min(1, p)),)
        d.text(((W - w) / 2 + 4, cy + 6 + (1 - p) * 50), satir, font=f, fill=(0, 0, 0, 140))
        d.text(((W - w) / 2, cy + (1 - p) * 50), satir, font=f, fill=renk)
        cy += 160 if i else 140
    cy += 20
    alt = "Detayları özel mesajla gönderelim"
    f = font("Bold", 46); w = d.textlength(alt, font=f)
    p = kolay((t - 0.8) / 0.4)
    if p > 0: d.text(((W - w) / 2, cy), alt, font=f, fill=BEYAZ + (int(230 * p),))
    cy += 110
    # WhatsApp düğmesi (nabız)
    p = kolay_geri((t - 1.0) / 0.45)
    if p > 0:
        nabiz = 1 + 0.035 * math.sin(max(0, t - 1.4) * 2 * math.pi * 1.1)
        bw, bh = int(820 * nabiz), int(150 * nabiz)
        dugme = Image.new("RGBA", (bw, bh), (0, 0, 0, 0)); dd = ImageDraw.Draw(dugme)
        yuvarlak(dd, [0, 0, bw - 1, bh - 1], bh // 2, YESIL + (255,))
        cx, cyy = bh // 2 + 6, bh // 2
        dd.ellipse([cx - 44, cyy - 44, cx + 44, cyy + 44], fill=BEYAZ + (255,))
        dd.line([(cx - 18, cyy - 18), (cx - 18, cyy + 8), (cx + 6, cyy + 18), (cx + 20, cyy + 18)], fill=YESIL + (255,), width=12, joint="curve")
        ft = font("Black", int(66 * nabiz)); tw = dd.textlength(TEL, font=ft)
        dd.text((cx + 70 + (bw - cx - 70 - tw) / 2 - 10, cyy - 40 * nabiz), TEL, font=ft, fill=BEYAZ + (255,))
        kat(taban, dugme, (W - bw) / 2, cy, min(1, p))
    cy += 200
    p = kolay((t - 1.3) / 0.4)
    if p > 0:
        f = font("Bold", 40); w = d.textlength(WEB, font=f)
        d.text(((W - w) / 2, cy), WEB, font=f, fill=ALTIN + (int(255 * p),))

def ilerleme_ciz(hedef, sahne_sureleri, t):
    taban = Image.new("RGBA", (W, 60), (0, 0, 0, 0))
    _ilerleme(taban, sahne_sureleri, t)
    hedef.alpha_composite(taban)

def _ilerleme(taban, sahne_sureleri, t):
    d = ImageDraw.Draw(taban)
    n = len(sahne_sureleri); bosluk = 10; x = 40; tw = W - 80
    sw = (tw - bosluk * (n - 1)) / n; bas = 0
    for s in sahne_sureleri:
        oran = max(0, min(1, (t - bas) / s))
        d.rounded_rectangle([x, 26, x + sw, 34], 4, fill=(255, 255, 255, 90))
        if oran > 0: d.rounded_rectangle([x, 26, x + sw * oran, 34], 4, fill=BEYAZ + (255,))
        x += sw + bosluk; bas += s

def parsel_getir(ilan_id):
    """Sitenin kayıtlı tapu parsel sınırı (TKGM) — yoksa None."""
    if not ilan_id: return None
    url = ("https://jtguowhsagoihxdqqshf.supabase.co/rest/v1/listing_parcels?select=geojson&status=eq.ok&listing_id=eq."
           + urllib.parse.quote(ilan_id))
    req = urllib.request.Request(url, headers={"apikey": "sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0", **UA})
    rows = json.load(urllib.request.urlopen(req, timeout=30))
    return rows[0]["geojson"] if rows else None

# ---------- ana ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--is", dest="is_", required=True)
    ap.add_argument("--cikis", required=True)
    ap.add_argument("--muzik", default=os.path.join(BURADA, "muzik.mp3"))
    ap.add_argument("--hizli", action="store_true", help="hızlı önizleme (daha düşük kalite)")
    ap.add_argument("--ucussuz", action="store_true", help="3D parsel uçuşunu kapat")
    a = ap.parse_args()
    job = json.load(open(a.is_, encoding="utf-8"))
    tmp = tempfile.mkdtemp(prefix="v4_")
    sahneler = job["sahneler"]
    fiyat_metni = next((s.get("ekran") for s in sahneler if s["tip"] == "fiyat"), "")

    # malzemeler
    foto_onbellek = {}
    for i, s in enumerate(sahneler):
        s["_ses"] = indir(s["ses"], os.path.join(tmp, f"s{i}.mp3"))
        if s["gorsel"] not in foto_onbellek:
            foto_onbellek[s["gorsel"]] = indir(s["gorsel"], os.path.join(tmp, f"f{i}.jpg"))
        s["_foto"] = foto_onbellek[s["gorsel"]]
        d = sure(s["_ses"])
        s["_sure"] = d + PAY
        b, e = konusma_araligi(s["_ses"])
        s["_kelime"] = altyazi_parcalari(kelime_zamanlari(s.get("altyazi") or s["soz"], b, e))
        s["_im"] = foto_hazirla(s["_foto"], koyu=(s["tip"] == "kapanis"), afis=bool(job.get("afis")))
    # geçişler sahneleri GECIS kadar üst üste bindirir; ses de aynı ofsetle yerleşir
    baslar, t = [], 0.0
    for i, s in enumerate(sahneler):
        baslar.append(t); t += s["_sure"] - (GECIS if i < len(sahneler) - 1 else 0)
    toplam = t
    sureler = [s["_sure"] - (GECIS if i < len(sahneler) - 1 else 0) for i, s in enumerate(sahneler)]

    # ses: sahne sesleri zamanında + varsa müzik (sesin altında kısık, konuşmada daha da kısılır)
    ses_cikis = os.path.join(tmp, "ses.m4a")
    girdiler, filtre = [], []
    for i, s in enumerate(sahneler):
        girdiler += ["-i", s["_ses"]]
        ms = int(baslar[i] * 1000)
        filtre.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms}[a{i}]")
    karisim = "".join(f"[a{i}]" for i in range(len(sahneler)))
    filtre.append(f"{karisim}amix=inputs={len(sahneler)}:normalize=0,apad,atrim=0:{toplam:.2f}[ses]")
    son = "[ses]"
    if a.muzik and os.path.exists(a.muzik):
        mi = len(sahneler); girdiler += ["-stream_loop", "-1", "-i", a.muzik]
        filtre.append(f"[{mi}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.16,atrim=0:{toplam:.2f},"
                      f"afade=t=out:st={max(0, toplam - 1.5):.2f}:d=1.5[m]")
        filtre.append("[ses]asplit=2[sx][sk];[m][sk]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[md];"
                      "[sx][md]amix=inputs=2:normalize=0[son]")
        son = "[son]"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *girdiler, "-filter_complex", ";".join(filtre),
                    "-map", son, "-c:a", "aac", "-b:a", "192k", ses_cikis], check=True)

    # sabit katmanlar
    alt_g = gradyan(1100, True, 240); ust_g = gradyan(420, False, 190); vin = vinyet(); marka = marka_plakasi()

    # 3D parsel uçuşu: tapu parseli varsa ilk iki sahne (kanca + konum) uydu görüntüsünden
    ucus, ucus_kareleri = None, {}
    if len(sahneler) >= 2 and sahneler[0]["tip"] == "kanca" and sahneler[1]["tip"] == "konum" and not a.ucussuz:
        try:
            gj = job.get("parsel") or parsel_getir(job.get("ilan_id", ""))
            if gj:
                import harita3d
                ucus = harita3d.ParselUcusu(gj, sahneler[1].get("alt", "").split(" ")[0] + " m²" if sahneler[1].get("alt") else "")
                print("3D parsel uçuşu: açık")
        except Exception as e:
            print("3D parsel uçuşu atlandı:", e); ucus = None
    ucus_suresi = (baslar[1] + sahneler[1]["_sure"]) if ucus else 0

    def ucus_karesi(g):
        k = int(round(g * FPS))
        if k not in ucus_kareleri:
            ucus_kareleri.clear()
            ucus_kareleri[k] = ucus.kare(k / FPS, ucus_suresi, ucus_orani=0.92)
        return ucus_kareleri[k].copy()

    def sahne_karesi(i, yerel_t):
        s = sahneler[i]
        yon = [0, 2, 1, 3, 0][i % 5]
        if ucus and i in (0, 1):
            kare = ucus_karesi(baslar[i] + yerel_t)
        else:
            kare = ken_burns(s["_im"], yerel_t, s["_sure"], yon).convert("RGBA")
        if s["tip"] == "kapanis":
            kare.alpha_composite(vin)
            kapanis_ciz(kare, yerel_t)
            if yerel_t > 2.2:      # büyük yazılar oturduktan sonra konuşma altyazısı en altta
                altyazi_ciz(kare, s["_kelime"], yerel_t, yer=0.86)
            return kare
        kare.alpha_composite(vin)
        kare.alpha_composite(alt_g, (0, H - alt_g.height))
        kare.alpha_composite(ust_g, (0, 0))
        kart, kyuk = bilgi_karti(s, yerel_t, fiyat_metni if s["tip"] == "kanca" else "")
        kare.alpha_composite(kart, (0, int(H - 150 - kyuk)))
        if ucus and i in (0, 1): yer = 0.60          # uydu sahnesinde parselin altında
        elif job.get("afis"): yer = 0.105
        else: yer = 0.40
        altyazi_ciz(kare, s["_kelime"], yerel_t, yer=yer)
        return kare

    n_kare = int(math.ceil(toplam * FPS))
    video_cikis = os.path.join(tmp, "video.mp4")
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                           "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-c:v", "libx264", "-preset", "veryfast" if a.hizli else "medium",
                           "-crf", "23" if a.hizli else "19", "-pix_fmt", "yuv420p", video_cikis],
                          stdin=subprocess.PIPE)
    for k in range(n_kare):
        t = k / FPS
        i = max(j for j in range(len(sahneler)) if baslar[j] <= t + 1e-6)
        kare = sahne_karesi(i, t - baslar[i])
        # geçiş: sonraki sahne sağdan iterek gelir
        if i + 1 < len(sahneler) and t >= baslar[i + 1] - 1e-6:
            pass
        sonraki = i + 1 if i + 1 < len(sahneler) else None
        if i > 0 and t - baslar[i] < GECIS and not (ucus and i == 1):
            # önceki sahne sola kayarak çıkar, bu sahne sağdan girer
            p = kolay((t - baslar[i]) / GECIS)
            onceki = sahne_karesi(i - 1, t - baslar[i - 1])
            tuval = Image.new("RGBA", (W, H), KOYU + (255,))
            tuval.alpha_composite(onceki, (int(-W * 0.35 * p), 0))
            golge = Image.new("RGBA", (W, H), (0, 0, 0, int(120 * p)))
            tuval.alpha_composite(golge)
            tuval.alpha_composite(kare, (int(W * (1 - p)), 0))
            kare = tuval
        kare.alpha_composite(marka, (40, 60))
        ilerleme_ciz(kare, sureler, t)
        ff.stdin.write(kare.convert("RGB").tobytes())
    ff.stdin.close(); ff.wait()
    if ff.returncode: sys.exit("ffmpeg video hatası")

    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", video_cikis, "-i", ses_cikis, "-c:v", "copy",
                    "-c:a", "copy", "-shortest", "-movflags", "+faststart", a.cikis], check=True)
    print(json.dumps({"tamam": True, "cikis": a.cikis, "sure_sn": round(toplam, 1)}))

if __name__ == "__main__":
    main()
