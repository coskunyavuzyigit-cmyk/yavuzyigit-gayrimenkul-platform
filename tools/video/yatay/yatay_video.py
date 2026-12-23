#!/usr/bin/env python3
"""Günlük yatay YouTube videosu (16:9, ~2 dk) — Kasım 2026.

Her çalışmada sitedeki ilanlardan henüz yatay videosu olmayan birini seçer ve şunu üretir:
  • giriş kapağı (il/ilçe, mahalle, m², fiyat büyük ve renkli), drone/ilan fotoğrafları üzerinde
    yavaş yakınlaşma/kaydırma + canlı renk, her sahnede marka renkli bilgi kartı, telefonlu kapanış
  • seslendirme (ses_nova → sitenin /api/public/seslendir kapısı): ilanın özellikleri + o ilçenin
    turizm/yatırım potansiyeli (bolgeler.json — kaynaklı, sabit bilgi bankası; uydurma bilgi yok)
  • YouTube kapağı (1280×720) ve meta (başlık, açıklama + bölümler, etiketler, hashtag'ler, linkler)

Çıktılar R2'ye gider (sitenin gunluk-yukle kapısı, GitHub OIDC):
  gunluk-video/arsiv/yatay-<sid>.mp4   video
  gunluk-video/arsiv/yatay-<sid>.jpg   YouTube kapağı
  ilan-medya/ilan-gorselleri/gorsel-yatay-<sid>.jpg   meta JSON (kapı yalnız bu adı kabul ettiği için .jpg adıyla)
  ilan-medya/ilan-gorselleri/gorsel-yatay-son.jpg     son üretilen videonun meta JSON'u (YouTube görevi bunu okur)
ilan_videolari tablosuna KAYIT YAZILMAZ: yatay video sitedeki Reels onay akışına ve Instagram kuyruğuna girmez.
YouTube'a yükleme/yayın Claude'un günlük zamanlanmış görevinde (vidIQ, R2 adresinden çeker).

Kullanım:
  python yatay_video.py [--ilan ID] [--klasor DIZIN] [--yukle] [--yerel ilan.json --sessiz]
"""
import argparse, json, math, os, random, re, subprocess, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

BURADA = os.path.dirname(os.path.abspath(__file__))
VIDEO_DIR = os.path.dirname(BURADA)
sys.path.insert(0, VIDEO_DIR)

SITE = "https://yavuzyigitgayrimenkul.com"
MEDYA = SITE + "/api/public/medya/"
TELEFON = "0532 627 61 94"
TELEFON_SOZ = "sıfır beş yüz otuz iki, altı yüz yirmi yedi, altmış bir, doksan dört"
WHATSAPP = "https://wa.me/905326276194"
W, H, FPS, X = 1920, 1080, 30, 0.6
NAVY, GOLD, WHITE, RED = (11, 37, 69), (242, 183, 5), (255, 255, 255), (214, 40, 40)
FONT = os.path.join(VIDEO_DIR, "fonts")
UA = {"User-Agent": "yavuzyigit-video"}


def log(*a):
    print(time.strftime("%H:%M:%S"), "[yatay]", *a, file=sys.stderr, flush=True)


def run(cmd):
    r = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if r.returncode:
        raise RuntimeError("komut hata: " + " ".join(cmd[:6]) + "\n" + r.stderr[-1500:])


# ---------------------------------------------------------------- metin yardımcıları
def trlower(s):
    return str(s or "").replace("I", "ı").replace("İ", "i").lower().strip()


def trtitle(s):
    return " ".join(w[:1].replace("i", "İ").replace("ı", "I").upper() + w[1:] for w in trlower(s).split())


BIR = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"]
ON = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"]


def _uc(n):
    y, o, b = n // 100, (n // 10) % 10, n % 10
    s = ("yüz" if y == 1 else (BIR[y] + " yüz" if y else ""))
    return " ".join(x for x in [s, ON[o], BIR[b]] if x)


def sayi_soz(n):
    """Türkçe sayı okunuşu: 2200000 -> 'iki milyon iki yüz bin'."""
    n = int(round(float(n)))
    if n == 0:
        return "sıfır"
    parca = []
    for deger, ad in ((10 ** 9, "milyar"), (10 ** 6, "milyon"), (1000, "bin")):
        k = n // deger
        if k:
            parca.append("bin" if (ad == "bin" and k == 1) else f"{_uc(k)} {ad}")
            n %= deger
    if n:
        parca.append(_uc(n))
    return " ".join(parca)


def oda_soz(o):
    m = re.fullmatch(r"\s*(\d+)\s*\+\s*(\d+)\s*", str(o or ""))
    return f"{sayi_soz(m.group(1))} artı {sayi_soz(m.group(2))}" if m else str(o)


def oran_soz(o):
    """'0.40' -> 'sıfır virgül kırk'; 'Yüzde 40' gibi metinler olduğu gibi."""
    m = re.fullmatch(r"\s*(\d+)[.,](\d+)\s*", str(o or ""))
    return f"{sayi_soz(m.group(1))} virgül {sayi_soz(m.group(2))}" if m else str(o).lower()


def tl(n):
    return f"{int(round(float(n))):,}".replace(",", ".") + " TL"


def km_duzelt(s):
    s = re.sub(r"\bkm\b", "kilometre", str(s or "").strip(), flags=re.I)
    s = re.sub(r"(\d+)[.,](\d+)", lambda m: f"{sayi_soz(m.group(1))} buçuk" if m.group(2) == "5" else f"{sayi_soz(m.group(1))} virgül {sayi_soz(m.group(2))}", s)
    return re.sub(r"\d+", lambda m: sayi_soz(m.group(0)), s)


def ilk_buyuk(s):
    s = trlower(s)
    return (s[:1].replace("i", "İ").upper() + s[1:]) if s else s


def km_kisa(s):
    s = str(s or "").strip()
    return re.sub(r"\s*kilometre\b", " km", s, flags=re.I)


def kaynak_cumle(s, sinir=90):
    s = re.sub(r"\s+", " ", str(s or "")).strip().rstrip(".")
    return s[:sinir]


# ---------------------------------------------------------------- site / R2
def oidc():
    from ses_nova import _oidc
    return _oidc()


def ilan_cek(ilan_id):
    req = urllib.request.Request(SITE + "/api/public/yonetmen", method="POST",
                                 data=json.dumps({"islem": "ilan", "ilan_id": ilan_id}).encode(),
                                 headers={"Authorization": "Bearer " + oidc(), "Content-Type": "application/json", **UA})
    rows = json.load(urllib.request.urlopen(req, timeout=60))
    return rows[0] if rows else None


def sid_of(ilan_id):
    return re.sub(r"[^a-z0-9]+", "-", str(ilan_id).lower()).strip("-")[:48]


def var_mi(url):
    try:
        req = urllib.request.Request(url, method="HEAD", headers=UA)
        return urllib.request.urlopen(req, timeout=20).status == 200
    except Exception:
        return False


def bolge_bul(bolgeler, row):
    ilce = trlower(row.get("region") or row.get("district") or "")
    return bolgeler.get(ilce)


def fotolar(row):
    im = row.get("images") or []
    if isinstance(im, str):
        try:
            im = json.loads(im)
        except Exception:
            im = []
    return [u for u in im if isinstance(u, str) and u.lower().split("?")[0].rsplit(".", 1)[-1] in ("jpg", "jpeg", "png", "webp")]


def ilan_sec(bolgeler):
    """Yatay videosu olmayan, bölgesi bilgi bankasında olan, en az 4 fotoğraflı ilk ilan (en yeni güncellenen önce)."""
    atla = set(json.load(open(os.path.join(BURADA, "yapilanlar.json"))).get("ilanlar", []))
    liste = json.load(urllib.request.urlopen(urllib.request.Request(SITE + "/api/public/listings", headers=UA), timeout=60))["listings"]
    liste.sort(key=lambda r: r.get("updated_at") or "", reverse=True)
    for r in liste:
        if r["id"] in atla or r.get("offer_type") not in (None, "satilik") or not r.get("price") or not r.get("area_m2"):
            continue
        if trlower(r.get("district")) not in bolgeler:
            continue
        if var_mi(f"{MEDYA}gunluk-video/arsiv/yatay-{sid_of(r['id'])}.mp4"):
            continue
        tam = ilan_cek(r["id"])
        if tam and len(fotolar(tam)) >= 4:
            tam.setdefault("region", r.get("district")); tam.setdefault("slug", r.get("slug"))
            return tam
        log("atlandı (az fotoğraf):", r["id"])
    return None


# ---------------------------------------------------------------- senaryo
def tur_adi(row):
    c = trlower(row.get("category") or row.get("property_type") or "arsa")
    return {"ev": "ev", "konut": "ev", "villa": "villa", "daire": "daire", "arsa-ev": "arsa içinde ev"}.get(c, "arsa")


def senaryo(row, bolge):
    il = trtitle(row.get("city") or "Sakarya")
    ilce = bolge["ad"]
    mah = trtitle(row.get("neighborhood") or "")
    m2 = int(round(float(row["area_m2"])))
    fiyat = float(row["price"])
    tur = tur_adi(row)
    imar = kaynak_cumle(row.get("imar_status"))
    tapu = kaynak_cumle(row.get("tapu_status"))
    ruhsat = kaynak_cumle(row.get("building_permission"))
    emsal = ""
    if ruhsat and not re.search(r"ruhsat", ruhsat, re.I):
        # bu alana çoğu ilanda emsal/yapılaşma oranı yazılıyor (ör. "0.40", "Yüzde 40"): ruhsat diye okunmasın
        emsal, ruhsat = ruhsat, ""
    ev_arsa = tur_adi(row) != "arsa" and "arsa" in trlower(row.get("title"))
    altyapi = kaynak_cumle(row.get("infrastructure"))
    deniz = kaynak_cumle(row.get("sea_distance"), 30)
    oda = kaynak_cumle(row.get("room_count"), 12)
    konum = f"{ilce} • {mah}" if mah else ilce
    S = []  # {tip, soz, baslik, alt, bolum}

    kanca = (f"Ruhsatı hazır, hemen inşaata başlayabileceğiniz bir {tur} arıyorsanız, doğru yerdesiniz."
             if ruhsat and tur == "arsa" else
             f"{ilce} {mah} Mahallesi'nde satılık bir {tur} arıyorsanız, bu fırsatı kaçırmayın." if mah else
             f"{ilce} ilçesinde satılık bir {tur} arıyorsanız, bu fırsatı kaçırmayın.")   # "bölgesinde" denmez (Coşkun Bey, 23 Ara 2026)
    S.append({"tip": "giris", "soz": kanca, "bolum": f"Satılık {tur}: konum ve metrekare"})
    S.append({"tip": "foto", "soz": f"{il} {ilce}{', ' + mah + ' Mahallesi' + chr(39) + 'nde' if mah else ' ilçesinde'}, {sayi_soz(m2)} metrekare {'arsa içinde ' if ev_arsa else ''}satılık {tur}.",
              "baslik": konum, "alt": f"{il}, {mah + ' Mahallesi' if mah else ilce}"})
    alt_m2 = f"{oda} • " if oda and tur != "arsa" else ""
    S.append({"tip": "foto", "soz": (f"{oda_soz(oda).capitalize()} oda düzeniyle ferah bir yaşam alanı sunuyor." if oda and tur != "arsa"
                                    else "Geniş ve kullanışlı bir parsel; hayalinizdeki yapıya hazır."),
              "baslik": f"{m2:,} m² {'Arsa + ' + trtitle(tur) if ev_arsa else trtitle(tur) if tur != 'arsa içinde ev' else 'Arsa + Ev'}".replace(",", "."),
              "alt": alt_m2 + f"{il} {ilce}"})
    if deniz:
        S.append({"tip": "foto", "soz": f"Denize sadece {km_duzelt(deniz)} uzaklıkta. Yaz aylarında sahile dakikalar içinde ulaşırsınız.",
                  "baslik": f"Denize {km_kisa(deniz)}", "alt": "Sahile dakikalar içinde"})
    for k, b in enumerate(bolge["sahneler"]):
        S.append({"tip": "foto", "soz": b["soz"], "baslik": b["baslik"], "alt": b["alt"],
                  **({"bolum": f"Neden {ilce}? Turizm ve yatırım potansiyeli"} if k == 0 else {})})
    ilk = True
    def ekle(d):
        nonlocal ilk
        if ilk:
            d["bolum"] = "İmar, ruhsat ve tapu"; ilk = False
        S.append(d)
    if imar or emsal:
        es = (f", emsal {oran_soz(emsal)}" if emsal else "")
        ekle({"tip": "foto", "soz": f"İmar durumu: {imar or 'imarlı'}{es}.", "baslik": "İmar: " + (imar or "İmarlı")[:28],
              "alt": (f"Emsal {emsal.replace('.', ',')}" if emsal else "İmar bilgisi")})
    if ruhsat:
        ekle({"tip": "foto", "soz": f"İnşaat ruhsatı da hazır: {ruhsat}. Yani ruhsat için beklemeden hemen başlayabilirsiniz.",
              "baslik": "Ruhsat Hazır", "alt": ruhsat[:44]})
    if tapu:
        ekle({"tip": "foto", "soz": f"Tapu niteliği: {trlower(tapu)}.", "baslik": "Tapu: " + ilk_buyuk(tapu)[:24], "alt": "Tapu niteliği"})
    if altyapi:
        hazir = trlower(altyapi) in ("var", "mevcut", "hazır", "tam")
        ekle({"tip": "foto", "soz": "Altyapısı hazır, altyapı derdi yok." if hazir else f"Altyapı: {altyapi}.",
              "baslik": "Altyapı Hazır" if hazir else "Altyapı", "alt": "Altyapı mevcut" if hazir else altyapi[:44]})
    m2f = fiyat / m2 if m2 else 0
    fsoz = f"Fiyatı {sayi_soz(fiyat)} lira."
    if tur == "arsa" and m2f:
        fsoz += f" Metrekaresi yaklaşık {sayi_soz(round(m2f, -2))} liraya geliyor."
    S.append({"tip": "foto", "soz": fsoz, "baslik": tl(fiyat), "alt": (f"m² fiyatı yaklaşık {tl(m2f)}" if tur == "arsa" else f"{m2} m² • {ilce}"),
              "bolum": "Fiyat ve iletişim"})
    S.append({"tip": "kapanis", "soz": f"Yerinde görmek için hemen randevu alın. Yavuzyiğit Gayrimenkul: {TELEFON_SOZ}."})
    for i, s in enumerate(S):
        s["no"] = i + 1
    return S, {"il": il, "ilce": ilce, "mah": mah, "m2": m2, "fiyat": fiyat, "tur": tur, "imar": imar, "tapu": tapu, "emsal": emsal, "ev_arsa": ev_arsa,
               "ruhsat": ruhsat, "altyapi": altyapi, "deniz": deniz, "oda": oda}


# ---------------------------------------------------------------- görsel
def font(boyut, agir="ExtraBold"):
    from PIL import ImageFont
    return ImageFont.truetype(os.path.join(FONT, f"Montserrat-{agir}.ttf"), boyut)


def foto_hazirla(yol):
    """16:9'a getirir (dikey/dar fotoğrafta bulanık dolgu), canlı renk; 2x büyük kaydeder (yumuşak hareket için)."""
    from PIL import Image, ImageEnhance, ImageFilter
    im = Image.open(yol).convert("RGB")
    im = ImageEnhance.Color(im).enhance(1.22); im = ImageEnhance.Contrast(im).enhance(1.06); im = ImageEnhance.Brightness(im).enhance(1.04)
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); import renk
    im = renk.pil(im)                                       # marka tonu + beyaz dengesi (dikey videolarla aynı görünüm)
    w, h = im.size; hedef = 16 / 9
    if w / h < hedef * 0.92:
        arka = im.resize((W * 2, int(W * 2 * h / w))).crop((0, 0, W * 2, H * 2)).filter(ImageFilter.GaussianBlur(40))
        arka = ImageEnhance.Brightness(arka).enhance(0.6)
        on = im.resize((int(H * 2 * w / h), H * 2), Image.LANCZOS)
        arka.paste(on, ((W * 2 - on.width) // 2, 0)); return arka
    if w / h > hedef:
        nw = int(h * hedef); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w / hedef); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    return im.resize((W * 2, H * 2), Image.LANCZOS)


def kart(baslik, alt=None):
    from PIL import Image, ImageDraw, ImageFilter
    c = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    ft, fs = font(76), font(38, "SemiBold")
    tw = d.textlength(baslik, font=ft); sw = d.textlength(alt, font=fs) if alt else 0
    bw = int(max(tw, sw)) + 110; bh = 150 + (60 if alt else 0)
    x, y = 80, H - bh - 90
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ImageDraw.Draw(sh).rounded_rectangle((x + 8, y + 10, x + bw + 8, y + bh + 10), 22, fill=(0, 0, 0, 120))
    c = Image.alpha_composite(c, sh.filter(ImageFilter.GaussianBlur(12))); d = ImageDraw.Draw(c)
    d.rounded_rectangle((x, y, x + bw, y + bh), 22, fill=NAVY + (235,))
    d.rectangle((x, y + 20, x + 14, y + bh - 20), fill=GOLD)
    d.text((x + 50, y + 26), baslik, font=ft, fill=GOLD)
    if alt:
        d.text((x + 52, y + 136), alt, font=fs, fill=WHITE)
    t = "YAVUZYİĞİT GAYRİMENKUL"; fb = font(28, "Bold"); tw2 = d.textlength(t, font=fb)
    d.rounded_rectangle((W - tw2 - 110, 50, W - 50, 112), 14, fill=NAVY + (210,))
    d.text((W - tw2 - 80, 63), t, font=fb, fill=WHITE)
    return c


def ortala(d, y, s, f, renk):
    d.text(((W - d.textlength(s, font=f)) / 2, y), s, font=f, fill=renk)


def baslik_kare(arka, bilgi, tur):
    from PIL import Image, ImageDraw, ImageFilter
    base = arka.resize((W, H)).filter(ImageFilter.GaussianBlur(3 if tur == "giris" else 14)).convert("RGBA")
    im = Image.alpha_composite(base, Image.new("RGBA", (W, H), NAVY + (150 if tur == "giris" else 200,))); d = ImageDraw.Draw(im)
    if tur == "giris":
        etiket = "SATILIK " + trtitle(bilgi["tur"]).upper().replace("İÇİNDE", "+")
        fe = font(50); ew = d.textlength(etiket, font=fe)
        d.rounded_rectangle((W / 2 - ew / 2 - 40, 150, W / 2 + ew / 2 + 40, 232), 40, fill=RED)
        ortala(d, 160, etiket, fe, WHITE)
        ortala(d, 280, " • ".join(x for x in [bilgi["il"], bilgi["ilce"], bilgi["mah"]] if x), font(66), WHITE)
        ortala(d, 400, f"{bilgi['m2']:,} m²".replace(",", "."), font(190, "Black"), GOLD)
        ortala(d, 670, tl(bilgi["fiyat"]), font(130, "Black"), WHITE)
        alt = "  •  ".join(x for x in ["Ruhsat Hazır" if bilgi["ruhsat"] else "", f"Denize {km_kisa(bilgi['deniz'])}" if bilgi["deniz"] else "", "İmarlı" if bilgi["imar"] else ""] if x)
        if alt:
            ortala(d, 880, alt, font(46, "SemiBold"), WHITE)
    else:
        ortala(d, 170, "YAVUZYİĞİT GAYRİMENKUL", font(84), GOLD)
        ortala(d, 300, "Yerinde görmek için randevu alın", font(54, "SemiBold"), WHITE)
        d.rounded_rectangle((W / 2 - 480, 430, W / 2 + 480, 610), 30, fill=GOLD)
        ortala(d, 448, TELEFON, font(120, "Black"), NAVY)
        ortala(d, 680, "WhatsApp'tan yazın, hemen dönelim", font(48, "SemiBold"), WHITE)
        ortala(d, 800, "yavuzyigitgayrimenkul.com", font(56, "Bold"), WHITE)
        ortala(d, 900, "Yeni Mahalle, Karasu / Sakarya", font(38, "SemiBold"), (210, 220, 235))
    return im.convert("RGB")


def youtube_kapak(foto2x, bilgi, hedef):
    from PIL import Image, ImageDraw
    im = foto2x.resize((1280, 720)).convert("RGBA")
    ov = Image.new("RGBA", (1280, 720), (0, 0, 0, 0)); ImageDraw.Draw(ov).polygon([(0, 0), (700, 0), (560, 720), (0, 720)], fill=NAVY + (225,))
    im = Image.alpha_composite(im, ov); d = ImageDraw.Draw(im)
    etiket = "SATILIK " + ("ARSA" if bilgi["tur"] == "arsa" else trtitle(bilgi["tur"]).upper())
    fe = font(40); ew = d.textlength(etiket, font=fe)
    d.rounded_rectangle((40, 40, 40 + ew + 44, 105), 20, fill=RED); d.text((62, 50), etiket, font=fe, fill=WHITE)
    d.text((40, 130), bilgi["ilce"].upper().replace("I", "I"), font=font(62, "Black"), fill=WHITE)
    if bilgi["mah"]:
        d.text((40, 205), bilgi["mah"] + " Mahallesi", font=font(38, "Bold"), fill=WHITE)
    d.text((36, 262), f"{bilgi['m2']:,} m²".replace(",", "."), font=font(140, "Black"), fill=GOLD)
    d.text((40, 450), tl(bilgi["fiyat"]), font=font(72, "Black"), fill=WHITE)
    alt = "Ruhsat Hazır" if bilgi["ruhsat"] else (f"Denize {km_kisa(bilgi['deniz'])}" if bilgi["deniz"] else "")
    if alt:
        fa = font(44); aw = d.textlength(alt, font=fa)
        d.rounded_rectangle((40, 575, 40 + aw + 44, 655), 18, fill=GOLD); d.text((62, 588), alt, font=fa, fill=NAVY)
    im.convert("RGB").save(hedef, quality=90)


# ---------------------------------------------------------------- render
def sure(yol):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", yol]).decode().strip())


def foto_seg(k, bp, cp, mv, dur, out):
    n = int(dur * FPS)
    z, x, y = {"zin": ("1+0.12*on/%d" % n, "iw/2-(iw/zoom/2)", "ih/2-(ih/zoom/2)"),
               "zout": ("1.12-0.12*on/%d" % n, "iw/2-(iw/zoom/2)", "ih/2-(ih/zoom/2)"),
               "pr": ("1.12", "(iw-iw/zoom)*on/%d" % n, "ih/2-(ih/zoom/2)"),
               "pl": ("1.12", "(iw-iw/zoom)*(1-on/%d)" % n, "ih/2-(ih/zoom/2)")}[mv]
    fc = (f"[0:v]zoompan=z='{z}':x='{x}':y='{y}':d={n}:s={W}x{H}:fps={FPS},setsar=1[bg];"
          f"[1:v]format=rgba,fade=t=in:st=0.8:d=0.5:alpha=1,fade=t=out:st={max(1.4, dur - 1.0):.2f}:d=0.5:alpha=1[ov];"
          f"[bg][ov]overlay=0:0:shortest=1,format=yuv420p[v]")
    run(["ffmpeg", "-y", "-loop", "1", "-i", bp, "-loop", "1", "-t", f"{dur:.3f}", "-i", cp, "-filter_complex", fc,
         "-map", "[v]", "-t", f"{dur:.3f}", "-r", str(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", out])


def kare_seg(p, dur, out):
    n = int(dur * FPS)
    run(["ffmpeg", "-y", "-loop", "1", "-i", p, "-vf",
         f"scale={W*2}:{H*2},zoompan=z='1+0.04*on/{n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={n}:s={W}x{H}:fps={FPS},setsar=1,format=yuv420p",
         "-t", f"{dur:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", out])


def muzik(toplam, hedef):
    """Telifsiz, sakin akor zemini (sentez) — müzik dosyasına ve lisansa gerek yok."""
    import numpy as np
    from scipy.io import wavfile
    sr = 44100; t = np.arange(int(sr * toplam)) / sr
    akor = [[220.0, 277.18, 329.63], [196.0, 246.94, 293.66], [174.61, 220.0, 261.63], [196.0, 246.94, 329.63]]
    m = np.zeros_like(t); cl = 4.0
    for k in range(int(toplam / cl) + 2):
        ch = akor[k % 4]; s0 = k * cl
        msk = (t >= s0) & (t < s0 + cl + 1.5); tt = t[msk] - s0; idx = np.where(msk)[0]
        env = np.minimum(1, tt / 1.2) * np.exp(-np.maximum(0, tt - cl) * 2.5)
        for fr in ch:
            m[msk] += env * (np.sin(2 * np.pi * fr * tt) + 0.3 * np.sin(4 * np.pi * fr * tt)) * 0.18
        for j, fr in enumerate(ch + [ch[1] * 2]):
            ma = tt >= j; ta = tt[ma] - j
            m[idx[ma]] += np.sin(4 * np.pi * fr * ta) * np.exp(-ta * 3) * 0.10
    m += np.sin(2 * np.pi * 55 * t) * 0.05
    m *= np.minimum(1, t / 2) * np.minimum(1, (toplam - t) / 3)
    m = m / np.max(np.abs(m)) * 0.55
    wavfile.write(hedef, sr, (np.stack([m, m], 1) * 32767).astype(np.int16))


def sessiz_ses(sahneler, klasor):
    """Yerel deneme: gerçek ses yerine kelime sayısına göre sessiz dosya."""
    os.makedirs(os.path.join(klasor, "ses"), exist_ok=True); out = {}
    for s in sahneler:
        d = max(2.5, len(s["soz"].split()) * 0.42)
        p = f"ses/{s['no']}.mp3"
        run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", f"{d:.2f}", "-c:a", "libmp3lame", os.path.join(klasor, p)])
        out[s["no"]] = p
    return out


def sesleri_bul(sahneler, klasor):
    """Önce Manus ses arşivi (tools/video/ses_arsiv, anahtar = ses_manus.anahtar(cümle)); arşivde olmayan cümle
    OpenAI sesiyle (ses_nova) üretilir. O da olmazsa eksik cümleler eksik_sesler.json'a yazılır ve iş durur:
    Coşkun Bey Manus'ta seslendirtir, yatay/ses_bol.py ile arşive eklenir, iş yeniden çalışır."""
    import shutil
    from ses_manus import anahtar, ARSIV
    os.makedirs(os.path.join(klasor, "ses"), exist_ok=True)
    sesler, eksik = {}, []
    for s in sahneler:
        a = os.path.join(ARSIV, anahtar(s["soz"]) + ".mp3")
        if os.path.exists(a) and os.path.getsize(a) > 1000:
            p = f"ses/{s['no']}.mp3"; shutil.copyfile(a, os.path.join(klasor, p)); sesler[s["no"]] = p
        else:
            eksik.append(s)
    log(f"ses arşivinden {len(sesler)} cümle, eksik {len(eksik)}")
    if eksik:   # arsive_uydur sonrası olmamalı; otomatik ses (nova/Edge) YOK
        raise SystemExit(f"{len(eksik)} cümle arşivde yok: " + " | ".join(s["soz"] for s in eksik))
    return sesler


def arsive_uydur(sahneler, row):
    """SES YALNIZ MANUS ARŞİVİNDEN (Coşkun Bey'in kuralı; otomatik ses yok). Arşivde sesi olmayan sahnenin sözü,
    aynı konuyu söyleyen kayıtlı kalıp cümleyle değiştirilir (m², deniz, imar, ruhsat, tapu, altyapı, fiyat);
    karşılığı yoksa sahne çıkarılır. Kart yazıları (başlık/alt) ilan verisinden olduğu gibi kalır.
    Döner: (sahneler, söylenemeyen_cümleler) — söylenemeyenler panele bildirilir (Manus listesi)."""
    import cumle_bankasi as cb, kalip_plan
    arsivde = cb.arsivde
    havuz = []
    for c in cb.ilan_cumleleri(row):
        if arsivde(c): havuz.append(c)
        else: havuz += [x for x in cb.arsiv_karsiligi(c, row) if x not in havuz]
    kancalar = [c for c in cb.kanca_cumleleri(row) if arsivde(c)]
    konular = [("lira", r"^Fiyatı|^Satış fiyatı"), ("metrekare", r"metrekare"), ("deniz", r"^Denize|Denize uzaklığı"),
               ("imar", r"imar"), ("ruhsat", r"ruhsat"), ("tapu", r"tapu"), ("altyap", r"elektrik|su mevcut|Altyapı")]
    kullanilan, out, eksik = set(), [], []
    for s in sahneler:
        if arsivde(s["soz"]):
            out.append(s); kullanilan.add(s["soz"]); continue
        yeni = None
        if s["tip"] == "giris":
            yeni = next((c for c in kancalar + havuz if c not in kullanilan), None)
        elif s["tip"] == "kapanis":
            evli = bool(row.get("alt_tur")) or row.get("category") in ("ev", "arsa-ev")
            yeni = kalip_plan.KAPANIS_EV if evli else kalip_plan.KAPANIS_ARSA
            if not arsivde(yeni): yeni = None
        else:
            metin = (s["soz"] + " " + str(s.get("baslik") or "")).lower()
            for anahtar, desen in konular:
                if anahtar in metin or (anahtar == "metrekare" and "m²" in metin):
                    yeni = next((c for c in havuz if c not in kullanilan and re.search(desen, c, re.I)), None)
                    break
        eksik.append(s["soz"])
        if yeni:
            s = dict(s, soz=yeni); out.append(s); kullanilan.add(yeni)
            log(f"arşivdeki kayıtla: {yeni}")
        else:
            log(f"arşivde sesi yok, sahne çıkarıldı: {s['soz'][:70]}")
    for i, s in enumerate(out): s["no"] = i + 1
    return out, eksik


def uret(row, bolge, klasor, sessiz=False):
    os.makedirs(klasor, exist_ok=True); seg = os.path.join(klasor, "seg"); os.makedirs(seg, exist_ok=True)
    sahneler, bilgi = senaryo(row, bolge)
    if not sessiz:
        sahneler, eksik = arsive_uydur(sahneler, row)
        json.dump(eksik, open(os.path.join(klasor, "eksik_sesler.json"), "w"), ensure_ascii=False, indent=1)
        if len([s for s in sahneler if s["tip"] == "foto"]) < 3 or not any(s["tip"] == "kapanis" for s in sahneler):
            raise SystemExit(f"Arşivdeki kayıtlarla yeterli sahne kurulamadı ({len(sahneler)} sahne); eksik cümleler panele bildirildi.")
    json.dump(sahneler, open(os.path.join(klasor, "senaryo.json"), "w"), ensure_ascii=False, indent=1)
    # fotoğraflar
    urls = fotolar(row)[:10]; yollar = []
    for i, u in enumerate(urls):
        p = os.path.join(klasor, f"f{i}.jpg")
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60) as r, open(p, "wb") as f:
                f.write(r.read())
            yollar.append(p)
        except Exception as e:
            log("fotoğraf inmedi", u, e)
    if len(yollar) < 3:
        raise SystemExit("yeterli fotoğraf yok")
    hazir = [foto_hazirla(p) for p in yollar]
    # sesler
    if sessiz:
        sesler = sessiz_ses(sahneler, klasor)
    else:
        sesler = sesleri_bul(sahneler, klasor)
    sureler = [sure(os.path.join(klasor, sesler[s["no"]])) for s in sahneler]
    durs = [max(4.0, a + 0.9) for a in sureler]
    durs[-1] = max(durs[-1], sureler[-1] + 2.5)
    S = [0.0]
    for d in durs[:-1]:
        S.append(S[-1] + d - X)
    toplam = S[-1] + durs[-1]
    # segmentler
    hareket = ["zin", "pr", "zout", "pl"]; rnd = random.Random(row.get("id", "x"))
    isler = []
    with ThreadPoolExecutor(4) as ex:
        fi = 0
        for k, s in enumerate(sahneler):
            out = os.path.join(seg, f"s{k:02d}.mp4")
            if s["tip"] in ("giris", "kapanis"):
                kp = os.path.join(seg, f"k{k}.png")
                bk = baslik_kare(hazir[0 if s["tip"] == "giris" else min(1, len(hazir) - 1)], bilgi, s["tip"])
                if s["tip"] == "kapanis":                    # kapanışta ilanın QR kodu (sağ alt)
                    sys.path.insert(0, VIDEO_DIR); import son_isler
                    qk = son_isler.qr_karti(son_isler.ilan_linki(row.get("id")), 260)
                    if qk is not None:
                        bk = bk.convert("RGBA"); bk.alpha_composite(qk, (bk.width - qk.width - 70, bk.height - qk.height - 70)); bk = bk.convert("RGB")
                bk.save(kp)
                isler.append(ex.submit(kare_seg, kp, durs[k], out))
            else:
                foto = hazir[fi % len(hazir)]; fi += 1
                bp = os.path.join(seg, f"b{k}.jpg"); foto.save(bp, quality=93)
                cp = os.path.join(seg, f"c{k}.png"); kart(s["baslik"], s.get("alt")).save(cp)
                isler.append(ex.submit(foto_seg, k, bp, cp, hareket[k % 4], durs[k], out))
        [j.result() for j in isler]
    tr = ["fade", "smoothleft", "fade", "smoothright", "circleopen", "fade", "slideleft", "smoothleft", "fade", "smoothright"]
    girdi, fc, son = [], "", "[0:v]"
    for k in range(len(sahneler)):
        girdi += ["-i", os.path.join(seg, f"s{k:02d}.mp4")]
    for k in range(1, len(sahneler)):
        fc += f"{son}[{k}:v]xfade=transition={tr[(k - 1) % len(tr)]}:duration={X}:offset={S[k]:.3f}[x{k}];"; son = f"[x{k}]"
    n = len(sahneler)
    for k, s in enumerate(sahneler):
        girdi += ["-i", os.path.join(klasor, sesler[s["no"]])]
    muzik(toplam, os.path.join(seg, "muzik.wav")); girdi += ["-i", os.path.join(seg, "muzik.wav")]
    sys.path.insert(0, VIDEO_DIR); import ses_isle
    sesler_fc = "".join(f"[{n + k}:a]aresample=44100{ses_isle.temiz()},adelay={int((S[k] + 0.35) * 1000)}|{int((S[k] + 0.35) * 1000)}[a{k}];" for k in range(n))
    fc += sesler_fc + "".join(f"[a{k}]" for k in range(n)) + f"amix=inputs={n}:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[vo];"
    fc += f"[{2 * n}:a]volume=0.22[mu];[vo][mu]amix=inputs=2:duration=longest:normalize=0,atrim=0:{toplam:.2f}[a]"
    video = os.path.join(klasor, "video.mp4")
    # KELİME KELİME ALTYAZI (dikey videolarla aynı: o an söylenen kelime sarı)
    try:
        sys.path.insert(0, VIDEO_DIR); import altyazi
        grp = altyazi.gruplar([(os.path.join(klasor, sesler[s["no"]]), S[k] + 0.35, sureler[k], s.get("soz") or "") for k, s in enumerate(sahneler)])
        if grp:
            ass = altyazi.ass_yaz(grp, os.path.join(seg, "altyazi.ass"), W, H, y_oran=0.955, boy=int(H * 0.05))
            import son_isler                              # YouTube'a ayrı yüklenecek altyazı dosyası (arama görünürlüğü)
            son_isler.srt_yaz(grp, os.path.join(klasor, "altyazi.srt"))
            fc += f";{son}{altyazi.ass_filtre(ass)}[vs]"; son = "[vs]"
    except Exception as e:
        print("altyazı atlandı:", e)
    run(["ffmpeg", "-y", *girdi, "-filter_complex", fc, "-map", son, "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast",
         "-crf", "22", "-maxrate", "6M", "-bufsize", "12M", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
         "-t", f"{toplam:.2f}", "-movflags", "+faststart", video])
    youtube_kapak(hazir[min(1, len(hazir) - 1)], bilgi, os.path.join(klasor, "kapak.jpg"))
    meta = meta_yap(row, bolge, bilgi, sahneler, S, toplam)
    json.dump(meta, open(os.path.join(klasor, "meta.json"), "w"), ensure_ascii=False, indent=1)
    log(f"video hazır: {toplam:.1f} sn, {os.path.getsize(video) / 1e6:.1f} MB, {n} sahne")
    return video, meta


# ---------------------------------------------------------------- YouTube meta
def zaman(s):
    s = int(s); return f"{s // 60}:{s % 60:02d}"


def meta_yap(row, bolge, b, sahneler, S, toplam):
    link = f"{SITE}/ilanlar/{row.get('slug')}" if row.get("slug") else SITE
    tur_b = "Arsa" if b["tur"] == "arsa" else trtitle(b["tur"])
    m2s = f"{b['m2']:,}".replace(",", ".")
    vurgu = "Proje Ruhsatı Hazır" if b["ruhsat"] else ("İmarlı" if b["imar"] else "")
    deniz = f"Denize {km_kisa(b['deniz'])}" if b["deniz"] else ""
    parca = [x for x in [vurgu, deniz] if x]
    baslik = f"{b['ilce']} {b['mah']} {m2s} m² Satılık {tur_b}".replace("  ", " ")
    if parca:
        baslik += " | " + ", ".join(parca)
    baslik += f" | {tl(b['fiyat'])}"
    if len(baslik) > 100:
        baslik = f"{b['ilce']} {b['mah']} {m2s} m² Satılık {tur_b} | {tl(b['fiyat'])}".replace("  ", " ")[:100]
    bolumler, son = [], -99
    for k, s in enumerate(sahneler):
        if s.get("bolum"):
            t = 0 if k == 0 else S[k]
            if t - son >= 10 or k == 0:
                bolumler.append(f"{zaman(t)} {s['bolum']}"); son = t
    if len(bolumler) < 3:
        bolumler = []
    ozellik = [f"✅ {m2s} m²{' ' + b['oda'] if b['oda'] and b['tur'] != 'arsa' else ''}"]
    if b["imar"] or b["emsal"]: ozellik.append(f"✅ İmar: {b['imar'] or 'İmarlı'}" + (f" (emsal {b['emsal'].replace('.', ',')})" if b["emsal"] else ""))
    if b["ruhsat"]: ozellik.append(f"✅ İnşaat ruhsatı hazır ({b['ruhsat']})")
    if b["tapu"]: ozellik.append(f"✅ Tapu: {ilk_buyuk(b['tapu'])}")
    if b["altyapi"]: ozellik.append("✅ Altyapı hazır" if trlower(b["altyapi"]) in ("var", "mevcut", "hazır", "tam") else f"✅ Altyapı: {b['altyapi']}")
    if b["deniz"]: ozellik.append(f"✅ Denize {km_kisa(b['deniz'])}")
    fiyat_satir = f"💰 {tl(b['fiyat'])}" + (f" (m² ≈ {tl(b['fiyat'] / b['m2'])})" if b["tur"] == "arsa" else "")
    ilce_tag = re.sub(r"\W", "", b["ilce"]); tur_tag = "Arsa" if b["tur"] == "arsa" else "Ev"
    hashtag = [f"#{ilce_tag}{tur_tag}", f"#Satılık{tur_tag}", "#SakaryaEmlak", f"#{ilce_tag}", "#Karadeniz",
               f"#{tur_tag}Yatırımı", "#YavuzyiğitGayrimenkul"] + (["#ProjeRuhsatlı"] if b["ruhsat"] else []) + (["#DenizeYakın"] if b["deniz"] else [])
    aciklama = "\n".join([
        f"🏡 {b['il']} {b['ilce']}{' ' + b['mah'] if b['mah'] else ''}: {m2s} m² satılık {b['tur']}, {tl(b['fiyat'])}.",
        "", f"📲 Hemen bilgi alın (WhatsApp): {WHATSAPP}", f"🔗 İlan detayı, fotoğraflar ve harita: {link}", "",
        *ozellik, fiyat_satir, "", f"🌊 Neden {b['ilce']}? {bolge['aciklama']}", "",
        *(["⏱️ Bölümler", *bolumler, ""] if bolumler else []),
        "💬 Yazlık mı, yatırım mı? Siz olsanız ne yapardınız? Yorumlara yazın!",
        "👍 Beğenmeyi ve 🔔 yeni ilanlar için abone olmayı unutmayın.", "",
        "📍 YAVUZYİĞİT Gayrimenkul – Yeni Mahalle, Karasu / Sakarya", f"☎️ {TELEFON} (09:00–18:00)", "", " ".join(hashtag)])
    etiket = [f"{trlower(b['ilce'])} satılık {trlower(tur_b)}", f"{trlower(b['ilce'])} {trlower(b['mah'])}".strip(),
              f"sakarya satılık {trlower(tur_b)}", f"{trlower(b['ilce'])} emlak", f"satılık {trlower(tur_b)}", "sakarya emlak",
              "karadeniz yazlık", f"{trlower(tur_b)} yatırımı", "yavuzyiğit gayrimenkul"]
    if b["deniz"]: etiket.append(f"denize yakın {trlower(tur_b)}")
    if b["ruhsat"]: etiket.append(f"ruhsatlı {trlower(tur_b)}")
    if b["imar"]: etiket.append(f"imarlı {trlower(tur_b)}")
    return {"ilan_id": row.get("id"), "sid": sid_of(row.get("id")), "baslik": baslik, "aciklama": aciklama,
            "etiketler": list(dict.fromkeys(e for e in etiket if e)), "ilan_link": link, "sure_sn": round(toplam, 1),
            "video_url": f"{MEDYA}gunluk-video/arsiv/yatay-{sid_of(row.get('id'))}.mp4",
            "kapak_url": f"{MEDYA}gunluk-video/arsiv/yatay-{sid_of(row.get('id'))}.jpg",
            "uretim": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}


# ---------------------------------------------------------------- yükleme
def yukle(dosya_param, yol, is_id=""):
    url = f"{SITE}/api/public/gunluk-yukle?dosya={dosya_param}" + (f"&is={is_id}" if is_id else "")
    veri = open(yol, "rb").read()
    for d in range(5):
        try:
            req = urllib.request.Request(url, data=veri, method="POST", headers={"Authorization": "Bearer " + oidc(), **UA,
                                         "Content-Type": "application/octet-stream", "Content-Length": str(len(veri))})
            urllib.request.urlopen(req, timeout=300).read(); log("yüklendi", dosya_param, is_id); return
        except Exception as e:
            log("yükleme hata", dosya_param, d + 1, e); time.sleep(15 * (d + 1))
    raise SystemExit(f"{dosya_param} yüklenemedi")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ilan"); ap.add_argument("--klasor", default=os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "yatay"))
    ap.add_argument("--yukle", action="store_true"); ap.add_argument("--yerel"); ap.add_argument("--sessiz", action="store_true")
    a = ap.parse_args()
    bolgeler = {k: v for k, v in json.load(open(os.path.join(BURADA, "bolgeler.json"))).items() if not k.startswith("_")}
    if a.yerel:
        row = json.load(open(a.yerel))
    elif a.ilan:
        row = ilan_cek(a.ilan)
    else:
        row = ilan_sec(bolgeler)
    if not row:
        log("yatay videosu yapılacak yeni ilan yok"); return
    bolge = bolge_bul(bolgeler, row)
    if not bolge:
        raise SystemExit(f"bölge bilgi bankasında yok: {row.get('region')}")
    log("ilan:", row.get("id"), row.get("title"))
    video, meta = uret(row, bolge, a.klasor, sessiz=a.sessiz)
    if a.yukle:
        sid = meta["sid"]; mp = os.path.join(a.klasor, "meta_yukle.json")
        m = dict(meta); m["_dolgu"] = " " * max(0, 1100 - len(json.dumps(meta, ensure_ascii=False).encode()))
        json.dump(m, open(mp, "w"), ensure_ascii=False)
        yukle("arsiv-video", video, f"yatay-{sid}")
        yukle("arsiv-kapak", os.path.join(a.klasor, "kapak.jpg"), f"yatay-{sid}")
        if os.path.exists(os.path.join(a.klasor, "altyazi.srt")):          # YouTube'a ayrı yüklenecek altyazı
            try: yukle("arsiv-altyazi", os.path.join(a.klasor, "altyazi.srt"), f"yatay-{sid}")
            except BaseException as e: log("altyazı yüklenemedi:", e)
        yukle(f"gorsel-yatay-{sid}.jpg", mp)
        yukle("gorsel-yatay-son.jpg", mp)
        print(json.dumps({"ilan": row.get("id"), "video": meta["video_url"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
