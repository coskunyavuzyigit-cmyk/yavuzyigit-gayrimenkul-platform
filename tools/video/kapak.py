"""Video kapağı (1080x1920) — HER VİDEO İÇİN SABİT KURAL:
kapakta mutlaka il / ilçe, mahalle, metrekare ve fiyat; büyük, renkli, dikkat çekici.

Kapak hem ayrı resim olarak (Instagram/YouTube kapağı, sitedeki Reels akışı) hem de
videonun ilk anında gösterilir (kapak seçmeyen platformlar ilk kareyi alır).
Kullanım: python kapak.py foto.jpg cikis.jpg --il Sakarya --ilce Kocaali --mahalle Kozluk --m2 500 --fiyat 2150000 [--tur arsa]
"""
import argparse, os, re, sys
from PIL import Image, ImageDraw, ImageFilter, ImageOps, ImageEnhance

BURADA = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, BURADA)
import sablon_v4 as v4

W, H = 1080, 1920
KIRMIZI, SARI, BEYAZ, KOYU, YESIL = (214, 24, 48), (255, 214, 0), (255, 255, 255), (12, 16, 26), (24, 160, 90)
TR_UST = str.maketrans("iıçğöşü", "İIÇĞÖŞÜ")


def buyuk(s):
    return str(s or "").translate(TR_UST).upper()


def para(n):
    try: return f"{int(float(n)):,}".replace(",", ".")
    except Exception: return str(n or "")


def m2_yaz(n):
    try:
        f = float(n); return (f"{int(f):,}" if f == int(f) else f"{f:,.0f}").replace(",", ".")
    except Exception: return str(n or "")


def _sigdir(d, metin, agirlik, en_buyuk, genislik):
    boy = en_buyuk
    while boy > 30:
        f = v4.font(agirlik, boy)
        if d.textlength(metin, font=f) <= genislik: return f
        boy -= 4
    return v4.font(agirlik, boy)


def _hap(kat, merkez_y, metin, f, zemin, yazi, pad_x=46, pad_y=22, egim=-2):
    """Renkli, gölgeli, hafif eğik etiket ('hap')."""
    d = ImageDraw.Draw(kat)
    tw = d.textlength(metin, font=f); th = f.size
    w_, h_ = int(tw + 2 * pad_x), int(th * 1.18 + 2 * pad_y)
    hap = Image.new("RGBA", (w_ + 40, h_ + 40), (0, 0, 0, 0)); hd = ImageDraw.Draw(hap)
    golge = Image.new("RGBA", hap.size, (0, 0, 0, 0))
    ImageDraw.Draw(golge).rounded_rectangle([24, 28, 20 + w_, 24 + h_], h_ // 3, fill=(0, 0, 0, 150))
    hap.alpha_composite(golge.filter(ImageFilter.GaussianBlur(10)))
    hd.rounded_rectangle([20, 20, 20 + w_, 20 + h_], h_ // 3, fill=zemin + (255,))
    hd.text((20 + pad_x, 20 + pad_y + int(th * 0.02)), metin, font=f, fill=yazi + (255,))
    hap = hap.rotate(egim, resample=Image.BICUBIC, expand=True)
    kat.alpha_composite(hap, ((W - hap.width) // 2, int(merkez_y - hap.height / 2)))
    return hap.height


KONUT_AD = {"daire": "daire", "villa": "villa", "mustakil_ev": "müstakil ev", "ev": "ev"}
TR_ALT = str.maketrans("İIÇĞÖŞÜ", "iıçğöşü")
# "ev seçeneği", "ev yapılabilir" gibi henüz olmayan ev sayılmaz (Kozluk 500 m² + 82 m² ev seçeneği)
_EV_DEGIL = re.compile(r"\b(ev|vill?a)\s+(seçene|yapıl|projes|projel|yapma|yapımı|izni|ruhsat|imar|arsa|parsel|alan)\w*")
_EV_VAR = re.compile(r"\b(ev|evi|evli|evler|katlı ev|müstakil ev)\b")
_VILLA_VAR = re.compile(r"\bvill?a\b")


def etiket_yaz(tur, baslik="", ozet=""):
    """Kapağın üst etiketi ilanın türünden gelir (sabit "SATILIK ARSA" değil).
    Kural (Coşkun, 26 Aralık 2026): arsa olarak girilmiş ama üstünde ev/villa olan ilan "SATILIK EV" / "SATILIK VİLLA" yazar
    (Kızılcık 8.500 m²: arsada iki katlı ev ve ahır)."""
    if tur in KONUT_AD: return "SATILIK " + buyuk(KONUT_AD[tur])
    if tur == "arsa-ev": return "SATILIK ARSA + EV"
    if tur and tur != "arsa": return "SATILIK " + buyuk(tur)
    metin = f"{baslik or ''} {ozet or ''}".translate(TR_ALT).lower()
    metin = _EV_DEGIL.sub(" ", metin)
    if _VILLA_VAR.search(metin): return "SATILIK VİLLA"
    if _EV_VAR.search(metin): return "SATILIK EV"
    return "SATILIK ARSA"


def kapak_yap(foto, il, ilce, mahalle, m2, fiyat, tur="arsa", logo=None, oda=None, rozetler=(), site=None, baslik="", ozet=""):
    """foto: PIL.Image ya da yol. Döner: RGB 1080x1920.
    Konut (tur = daire | villa | mustakil_ev): m² yerine "3+1 · 160 m²", mahallenin altında en fazla 2 yeşil rozet
    (ör. "ÖZEL HAVUZ", "DENİZE 300 M")."""
    im = foto if isinstance(foto, Image.Image) else Image.open(foto)
    im = ImageOps.exif_transpose(im).convert("RGB")
    zemin = ImageOps.fit(im, (W, H), Image.LANCZOS)
    zemin = ImageEnhance.Color(zemin).enhance(1.2)
    kare = zemin.convert("RGBA")
    # okunurluk: üstten ve alttan koyu geçiş, ortada hafif karartma
    kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
    for y in range(H):
        a = 0
        if y < 760: a = int(185 * (1 - y / 760) ** 1.2) + 40
        elif y > 1120: a = int(205 * ((y - 1120) / 800) ** 1.1) + 40
        else: a = 40
        d.line([(0, y), (W, y)], fill=(6, 10, 20, min(235, a)))
    kare.alpha_composite(kat)
    kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)

    # 1) üst etiket: SATILIK ARSA (kırmızı)
    etiket = etiket_yaz(tur, baslik, ozet)
    y = 250
    y += _hap(kat, y, etiket, v4.font("Black", 58), KIRMIZI, BEYAZ, 40, 16, -2) // 2 + 30
    # 2) il / ilçe (beyaz)
    ust = " / ".join(x for x in (buyuk(il), buyuk(ilce)) if x)
    f = _sigdir(d, ust, "ExtraBold", 72, W - 120)
    d.text((W // 2 + 3, y + 5), ust, font=f, fill=(0, 0, 0, 170), anchor="mt")
    d.text((W // 2, y), ust, font=f, fill=BEYAZ + (255,), anchor="mt")
    y += f.size + 10
    # 3) mahalle (çok büyük, sarı)
    mh = buyuk(str(mahalle or "").replace("Mahallesi", "").strip())
    f = _sigdir(d, mh, "BlackItalic", 190, W - 90)
    d.text((W // 2 + 6, y + 9), mh, font=f, fill=(0, 0, 0, 190), anchor="mt")
    d.text((W // 2, y), mh, font=f, fill=SARI + (255,), anchor="mt", stroke_width=4, stroke_fill=(0, 0, 0, 200))
    y += f.size + 30
    # konut rozetleri (yeşil, küçük): havuz, denize uzaklık, eşyalı, sıfır ...
    for r in [x for x in (rozetler or []) if x][:2]:
        y += _hap(kat, y + 40, buyuk(r), v4.font("Black", 50), YESIL, BEYAZ, 34, 12, 1) * 0.8
    # 4) metrekare (beyaz hap, koyu yazı; konutta oda sayısıyla) ve 5) fiyat (sarı hap) — altta
    m2_metin = f"{oda} · {m2_yaz(m2)} m²" if oda else f"{m2_yaz(m2)} m²"
    _hap(kat, 1330, m2_metin, _sigdir(d, m2_metin, "BlackItalic", 150, W - 200), BEYAZ, KOYU, 56, 18, 2)
    _hap(kat, 1560, f"{para(fiyat)} TL", _sigdir(d, f"{para(fiyat)} TL", "BlackItalic", 140, W - 200), SARI, KOYU, 56, 20, -2)
    kare.alpha_composite(kat)
    if logo is not None:
        kare.alpha_composite(logo, ((W - logo.width) // 2, -30 - 10))
    else:
        try:
            import sablon_v5 as v5
            lg = v5.logo_rozeti(170)
            if lg is not None: kare.alpha_composite(lg, ((W - lg.width) // 2, -60))
        except Exception:
            pass
    d = ImageDraw.Draw(kare)
    d.text((W // 2, H - 120), site or v4.WEB, font=v4.font("Bold", 40), fill=(255, 255, 255, 230), anchor="mm")
    return kare.convert("RGB")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("foto"); ap.add_argument("cikis")
    for k in ("il", "ilce", "mahalle", "m2", "fiyat"): ap.add_argument("--" + k, required=True)
    ap.add_argument("--tur", default="arsa"); ap.add_argument("--baslik", default=""); ap.add_argument("--ozet", default="")
    a = ap.parse_args()
    kapak_yap(a.foto, a.il, a.ilce, a.mahalle, a.m2, a.fiyat, a.tur, baslik=a.baslik, ozet=a.ozet).save(a.cikis, quality=92)
