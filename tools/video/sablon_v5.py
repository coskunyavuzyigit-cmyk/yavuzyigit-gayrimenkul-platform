#!/usr/bin/env python3
"""YAVUZYİĞİT ilan videosu — Şablon v5 ("drone + not" stili, 1080x1920, ücretsiz).

Görünüm: canlı/parlak fotoğraf filtresi, üstte parlayan logo, altta sabit telefon
kutusu, kırmızı konum iğnesi + yer adı, el yazısı notlar (ok, kendini çizen daire),
tapu parseli varsa uydu uçuşu: sarı çizgi kendini çizer → yeşil dolgu → beton duvar
→ arazinin üstüne yatık m² yazısı. Altyazı yok; bilgi ekranda not olarak görünür.

İş dosyası v4 ile aynı (n8n "Senaryo" + sahne sesleri).
Kullanım: sablon_v5.py --is is.json --cikis video.mp4 [--muzik m.mp3] [--hizli]
"""
import argparse, json, math, os, subprocess, sys, tempfile
BURADA = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, BURADA)
from PIL import Image, ImageDraw, ImageFilter, ImageOps
import sablon_v4 as v4
from harita3d import ParselUcusu, canli_filtre

W, H, FPS = v4.W, v4.H, v4.FPS
kolay, kolay_geri, font = v4.kolay, v4.kolay_geri, v4.font
BEYAZ, KIRMIZI, SARI, YESIL_TEL = (255, 255, 255), (226, 32, 40), (255, 232, 0), (37, 211, 102)
GECIS, PAY = 0.30, 0.25
TEL = v4.TEL

def el_yazisi(boy):
    from PIL import ImageFont
    f = ImageFont.truetype(os.path.join(BURADA, "fonts", "Caveat-Bold.ttf"), boy)
    try: f.set_variation_by_name("Bold")
    except Exception: pass
    return f

# ---------- görsel parçalar ----------
def foto_hazirla(yol, koyu=False, afis=False):
    im = ImageOps.exif_transpose(Image.open(yol)).convert("RGB")
    bw, bh = int(W * 1.22), int(H * 1.22)
    if afis and not koyu:
        zemin = ImageOps.fit(im, (bw, bh), Image.LANCZOS).filter(ImageFilter.GaussianBlur(30))
        on = ImageOps.contain(canli_filtre(im), (int(bw * 0.86), int(bh * 0.52)), Image.LANCZOS)
        zemin.paste(on, ((bw - on.width) // 2, int(bh * 0.20)))
        return zemin
    im = canli_filtre(ImageOps.fit(im, (bw, bh), Image.LANCZOS))
    if koyu:
        im = Image.blend(im.filter(ImageFilter.GaussianBlur(14)), Image.new("RGB", im.size, (8, 14, 26)), 0.55)
    return im

def logo_rozeti(boyut=300):
    yol = os.path.join(BURADA, "logo-yavuzyigit.png")
    if not os.path.exists(yol): return None
    lg = Image.open(yol).convert("RGBA").crop((38, 38, 474, 450)).resize((boyut, int(boyut * 412 / 436)), Image.LANCZOS)
    m = Image.new("L", lg.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, lg.width - 1, lg.height - 1], 34, fill=255)
    lg.putalpha(m)
    pad = 90
    roz = Image.new("RGBA", (lg.width + pad * 2, lg.height + pad * 2), (0, 0, 0, 0))
    hale = Image.new("L", roz.size, 0)
    ImageDraw.Draw(hale).ellipse([pad * 0.4, pad * 0.4, roz.width - pad * 0.4, roz.height - pad * 0.4], fill=170)
    hale = hale.filter(ImageFilter.GaussianBlur(40))
    roz.alpha_composite(Image.merge("RGBA", (Image.new("L", roz.size, 255),) * 3 + (hale,)))
    golge = Image.new("RGBA", roz.size, (0, 0, 0, 0)); ImageDraw.Draw(golge).rounded_rectangle(
        [pad + 6, pad + 12, pad + lg.width + 6, pad + lg.height + 12], 34, fill=(0, 0, 0, 120))
    roz.alpha_composite(golge.filter(ImageFilter.GaussianBlur(10)))
    roz.alpha_composite(lg, (pad, pad))
    return roz

def telefon_kutusu(olcek=1.0):
    bw, bh = int(720 * olcek), int(124 * olcek)
    im = Image.new("RGBA", (bw + 30, bh + 30), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    gl = Image.new("RGBA", im.size, (0, 0, 0, 0)); ImageDraw.Draw(gl).rounded_rectangle([12, 18, bw + 12, bh + 18], bh // 2, fill=(0, 0, 0, 110))
    im.alpha_composite(gl.filter(ImageFilter.GaussianBlur(8)))
    d.rounded_rectangle([6, 6, bw + 6, bh + 6], bh // 2, fill=(255, 255, 255, 250), outline=YESIL_TEL + (255,), width=int(5 * olcek))
    r = bh // 2 - 6; cx, cy = 6 + bh // 2, 6 + bh // 2
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=YESIL_TEL + (255,))
    # ahize
    s = r / 40
    d.line([(cx - 14 * s, cy - 16 * s), (cx - 16 * s, cy + 4 * s), (cx - 2 * s, cy + 18 * s), (cx + 16 * s, cy + 18 * s)],
           fill=BEYAZ + (255,), width=int(12 * s), joint="curve")
    f = font("BlackItalic", int(60 * olcek)); tw = d.textlength(TEL, font=f)
    d.text((cx + r + 20 + (bw - (cx + r + 20) - tw) / 2, cy - 38 * olcek), TEL, font=f, fill=(15, 15, 15, 255))
    return im

def konum_igne(t):
    """Kırmızı damla iğne (düşüp zıplayarak gelir)."""
    p = kolay_geri(t / 0.5)
    im = Image.new("RGBA", (140, 190), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    gl = Image.new("RGBA", im.size, (0, 0, 0, 0)); ImageDraw.Draw(gl).ellipse([40, 166, 100, 184], fill=(0, 0, 0, 120))
    im.alpha_composite(gl.filter(ImageFilter.GaussianBlur(4)))
    d.ellipse([18, 8, 122, 112], fill=KIRMIZI + (255,))
    d.polygon([(26, 84), (114, 84), (70, 172)], fill=KIRMIZI + (255,))
    d.ellipse([48, 38, 92, 82], fill=BEYAZ + (255,))
    return im, (1 - p) * -180

def yazi_katmani(satirlar, f, renk=BEYAZ, aralik=1.12, golge=True):
    tmp = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    ws = [tmp.textlength(s, font=f) for s in satirlar]; lh = int(f.size * aralik)
    im = Image.new("RGBA", (int(max(ws)) + 30, lh * len(satirlar) + 30), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for i, s in enumerate(satirlar):
        if golge:
            d.text((8, 10 + i * lh), s, font=f, fill=(0, 0, 0, 150))
        d.text((4, 4 + i * lh), s, font=f, fill=renk + (255,))
    if golge:
        g = im.filter(ImageFilter.GaussianBlur(3)); g.alpha_composite(im); im = g
    return im

def silerek(im, p):
    """Soldan sağa yazılıyormuş gibi açığa çıkar."""
    if p >= 1: return im
    if p <= 0: return None
    m = Image.new("L", im.size, 0); ImageDraw.Draw(m).rectangle([0, 0, int(im.width * p), im.height], fill=255)
    a = Image.composite(im.getchannel("A"), Image.new("L", im.size, 0), m)
    out = im.copy(); out.putalpha(a); return out

def el_cizgisi(d, noktalar, p, renk, kalinlik=8):
    n = max(2, int(len(noktalar) * min(1, p)))
    if p > 0: d.line(noktalar[:n], fill=renk, width=kalinlik, joint="curve")

def elips_noktalari(cx, cy, rx, ry, tur=1.12, egik=-0.08):
    pts = []
    for i in range(80):
        a = -math.pi * 0.62 + 2 * math.pi * tur * i / 79
        r = 1 + 0.06 * math.sin(i * 0.4)
        x, y = rx * r * math.cos(a), ry * r * math.sin(a)
        pts.append((cx + x * math.cos(egik) - y * math.sin(egik), cy + x * math.sin(egik) + y * math.cos(egik) + i * 0.15))
    return pts

def ok_noktalari(x0, y0, x1, y1, kavis=0.35):
    mx, my = (x0 + x1) / 2 - (y1 - y0) * kavis, (y0 + y1) / 2 + (x1 - x0) * kavis
    pts = [((1 - t) ** 2 * x0 + 2 * (1 - t) * t * mx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * my + t * t * y1)
           for t in [i / 30 for i in range(31)]]
    return pts

def ok_ucu(d, pts, renk, k=8):
    (ax, ay), (bx, by) = pts[-4], pts[-1]
    a = math.atan2(by - ay, bx - ax)
    for s in (2.5, -2.5):
        d.line([(bx, by), (bx - 34 * math.cos(a + s * 0.25), by - 34 * math.sin(a + s * 0.25))], fill=renk, width=k)

# ---------- sahne notları ----------
def notlar(kare, s, t, odak, fiyat_ekran):
    """odak: ilgi noktasının ekran konumu (parsel ya da ekran ortası)."""
    katman = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(katman)
    tip = s["tip"]; fx, fy = odak
    if tip == "kanca":
        ig, dy = konum_igne(t - 0.2)
        if t > 0.2:
            px, py = int(min(max(fx - 70, 60), W - 520)), int(min(max(fy - 330, 300), H - 900))
            katman.alpha_composite(ig, (px, int(py + dy)))
            p = kolay((t - 0.6) / 0.35)
            if p > 0:
                d.line([(px + 150, py + 10), (px + 150, py + 10 + 150 * p)], fill=BEYAZ + (230,), width=4)
            yer = (s.get("ust") or "").split("•")[-1].strip().title() if not s.get("_yer") else s["_yer"]
            satirlar = [x for x in (s.get("_yer_satir") or [yer]) if x]
            yk = yazi_katmani(satirlar, font("ExtraBold", 56))
            yk = silerek(yk, kolay((t - 0.75) / 0.6))
            if yk: katman.alpha_composite(yk, (px + 170, py + 12))
    elif tip == "konum":
        if not s.get("_ucuslu"):
            m2 = (s.get("alt") or "").split(" ")[0] + " m²"
            yk = yazi_katmani([m2], font("BlackItalic", 150))
            p = kolay_geri((t - 0.2) / 0.45)
            if p > 0:
                k = yk.resize((max(1, int(yk.width * (0.7 + 0.3 * p))), max(1, int(yk.height * (0.7 + 0.3 * p)))))
                katman.alpha_composite(k, (int((W - k.width) / 2), int(H * 0.40 - k.height / 2)))
                el_cizgisi(d, ok_noktalari(W / 2 - 300, H * 0.40 + 95, W / 2 + 300, H * 0.40 + 85, 0.04), (t - 0.6) / 0.5, SARI + (255,), 10)
    elif tip == "detay":
        y = int(min(max(fy - 520, 330), 600))
        if s.get("imar"):
            imar = s["imar"].replace("Yüzde ", "%").replace("yüzde ", "%")
            yk = yazi_katmani(["İmar " + imar], el_yazisi(118))
            p = kolay((t - 0.15) / 0.6); yk2 = silerek(yk, p)
            x = int((W - yk.width) / 2)
            if yk2: katman.alpha_composite(yk2, (x, y))
            el_cizgisi(d, elips_noktalari(W / 2, y + yk.height / 2 + 6, yk.width / 2 + 50, yk.height / 2 + 26), (t - 0.75) / 0.7, BEYAZ + (245,), 7)
            y += yk.height + 70
        if s.get("deniz"):
            yk = yazi_katmani(["Denize " + s["deniz"]], el_yazisi(104))
            bas = 1.3 if s.get("imar") else 0.15
            p = kolay((t - bas) / 0.6); yk2 = silerek(yk, p)
            x = 90
            if yk2: katman.alpha_composite(yk2, (x, y))
            ok = ok_noktalari(x + yk.width * 0.55, y + yk.height + 10, x + yk.width * 0.30, y + yk.height + 150, -0.45)
            pp = (t - bas - 0.6) / 0.45
            el_cizgisi(d, ok, pp, BEYAZ + (245,), 7)
            if pp >= 1: ok_ucu(d, ok, BEYAZ + (245,), 7)
    elif tip == "fiyat":
        yk = yazi_katmani(["Satış fiyatı"], el_yazisi(96))
        p = kolay((t - 0.1) / 0.5); yk2 = silerek(yk, p)
        y = int(H * 0.30)
        if yk2: katman.alpha_composite(yk2, (90, y))
        fy_ = y + yk.height - 10
        hedef = int("".join(ch for ch in (s.get("ekran") or "0") if ch.isdigit()) or 0)
        pp = kolay((t - 0.35) / 0.9)
        # fiyat sayaçla artmaz (ara karede yanlış fiyat görünmesin): doğru fiyat soldan sağa silinerek açılır
        metin = f"{hedef:,}".replace(",", ".") + " TL"
        pk = yazi_katmani([metin], font("BlackItalic", 132)); pk2 = silerek(pk, pp)
        if pk2: katman.alpha_composite(pk2, (80, fy_))
        el_cizgisi(d, ok_noktalari(96, fy_ + pk.height + 4, 96 + pk.width - 40, fy_ + pk.height - 6, 0.03), (t - 1.3) / 0.5, SARI + (255,), 12)
    kare.alpha_composite(katman)

def kapanis(kare, t, logo, kelime="ARSA", ust="Detaylar için yoruma", buyuk=None):
    """Kapanış ekranı. Reklam sürümünde ust="Hemen", buyuk="WhatsApp'tan yaz" (yoruma ARSA yerine)."""
    katman = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(katman)
    p = kolay_geri((t - 0.05) / 0.55)
    if logo is not None and p > 0:
        lg = logo.resize((max(1, int(logo.width * 1.45 * (0.7 + 0.3 * p))), max(1, int(logo.height * 1.45 * (0.7 + 0.3 * p)))))
        katman.alpha_composite(lg, (int((W - lg.width) / 2), int(360 - (lg.height - logo.height * 1.45) / 2)))
    y = 360 + int((logo.height if logo is not None else 300) * 1.45) - 40
    yk = yazi_katmani([ust], el_yazisi(104)); yk2 = silerek(yk, kolay((t - 0.6) / 0.6))
    if yk2: katman.alpha_composite(yk2, (int((W - yk.width) / 2), y))
    y += yk.height - 10
    p2 = kolay_geri((t - 1.15) / 0.4)
    if p2 > 0:
        ak = yazi_katmani([buyuk or f"{kelime} yaz"], font("BlackItalic", 150), renk=SARI)
        if ak.width > W - 80:                      # uzun yazı ("WhatsApp'tan yaz") ekrana sığsın
            ak = ak.resize((W - 80, max(1, int(ak.height * (W - 80) / ak.width))))
        k = ak.resize((max(1, int(ak.width * (0.6 + 0.4 * p2))), max(1, int(ak.height * (0.6 + 0.4 * p2)))))
        katman.alpha_composite(k, (int((W - k.width) / 2), y + int((ak.height - k.height) / 2)))
    y += 200
    yk = yazi_katmani([v4.WEB], font("Bold", 42)); yk2 = silerek(yk, kolay((t - 1.6) / 0.5))
    if yk2: katman.alpha_composite(yk2, (int((W - yk.width) / 2), y))
    kare.alpha_composite(katman)

# ---------- ana ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--is", dest="is_", required=True); ap.add_argument("--cikis", required=True)
    ap.add_argument("--muzik", default=os.path.join(BURADA, "muzik.mp3"))
    ap.add_argument("--hizli", action="store_true"); ap.add_argument("--ucussuz", action="store_true")
    a = ap.parse_args()
    job = json.load(open(a.is_, encoding="utf-8"))
    tmp = tempfile.mkdtemp(prefix="v5_")
    sahneler = job["sahneler"]
    fiyat_ekran = next((s.get("ekran") for s in sahneler if s["tip"] == "fiyat"), "")
    onb = {}
    for i, s in enumerate(sahneler):
        s["_ses"] = v4.indir(s["ses"], os.path.join(tmp, f"s{i}.mp3"))
        if s["gorsel"] not in onb: onb[s["gorsel"]] = v4.indir(s["gorsel"], os.path.join(tmp, f"f{i}.jpg"))
        s["_foto"] = onb[s["gorsel"]]
        s["_sure"] = v4.sure(s["_ses"]) + PAY
        s["_im"] = foto_hazirla(s["_foto"], koyu=False, afis=bool(job.get("afis")))
    # kapanış için fotoğraf galerisi (ilan fotoğrafları sırayla geçer)
    galeri_yollari = []
    for j, u in enumerate((job.get("galeri") or [x["gorsel"] for x in sahneler])[:6]):
        try:
            yol = onb.get(u) or v4.indir(u, os.path.join(tmp, f"g{j}.jpg")); onb[u] = yol
            if yol not in galeri_yollari: galeri_yollari.append(yol)
        except Exception as e:
            print("galeri fotoğrafı atlandı:", e)
    galeri = [foto_hazirla(y, afis=bool(job.get("afis"))) for y in galeri_yollari] or [sahneler[-1]["_im"]]
    karartma = Image.new("RGBA", (W, H), (6, 12, 24, 120))
    # güvenlik: ses metne göre çok kısaysa (yarım okunmuş) video üretme
    sorunlu = []
    for s in sahneler:
        kelime = len(s["soz"].split())
        b, e = v4.konusma_araligi(s["_ses"])
        beklenen = kelime * 0.30          # Türkçe normal konuşma ≈ 3,3 kelime/sn
        if kelime >= 4 and (e - b) < beklenen * 0.55:
            sorunlu.append(f"sahne {s.get('no')}: {e - b:.1f} sn konuşma, {kelime} kelime için en az {beklenen * 0.55:.1f} sn bekleniyordu")
    if sorunlu and not os.environ.get("SES_KONTROLU_KAPALI"):
        print("SES EKSİK, video üretilmedi:\n  " + "\n  ".join(sorunlu))
        sys.exit(3)
    # yer adı (kanca notu için)
    konum = next((s for s in sahneler if s["tip"] == "konum"), None)
    if konum and konum.get("ekran"):
        parca = [x.strip() for x in konum["ekran"].split("/")]
        sahneler[0]["_yer_satir"] = parca[:1] + ([parca[1]] if len(parca) > 1 else [])
    baslar, t = [], 0.0
    for i, s in enumerate(sahneler):
        baslar.append(t); t += s["_sure"] - (GECIS if i < len(sahneler) - 1 else 0)
    toplam = t

    # 3D uçuş: kanca + konum (+ detay sahnesinde yavaş tur)
    ucus = None
    if len(sahneler) >= 2 and sahneler[0]["tip"] == "kanca" and sahneler[1]["tip"] == "konum" and not a.ucussuz:
        try:
            gj = job.get("parsel") or v4.parsel_getir(job.get("ilan_id", ""))
            if gj:
                ucus = ParselUcusu(gj, (sahneler[1].get("alt") or "").split(" ")[0] + " m²")
                print("3D parsel uçuşu: açık")
        except Exception as e:
            print("3D uçuş atlandı:", e)
    havadan = set()
    if ucus:
        havadan = {0, 1}
        if len(sahneler) > 2 and sahneler[2]["tip"] == "detay": havadan.add(2)
        sahneler[1]["_ucuslu"] = True
    # harita açılışı sabit 4 sn: alçalış + sarı sınır + duvarlar + m² 4. saniyede tamamlanır, sonra parsel etrafında tur
    HARITA_SN = 4.0
    ucus_suresi = (HARITA_SN / 0.92) if ucus else 0
    onb_kare = {}
    def hava(g):
        k = int(round(g * FPS))
        if k not in onb_kare:
            onb_kare.clear(); onb_kare[k] = (ucus.kare(k / FPS, ucus_suresi), ucus.ekran_konumu(k / FPS, ucus_suresi))
        im, poz = onb_kare[k]
        return im.copy(), poz

    # ses (v4 ile aynı karışım)
    ses_cikis = os.path.join(tmp, "ses.m4a"); girdi, filtre = [], []
    for i, s in enumerate(sahneler):
        girdi += ["-i", s["_ses"]]; ms = int(baslar[i] * 1000)
        filtre.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms}[a{i}]")
    filtre.append("".join(f"[a{i}]" for i in range(len(sahneler))) + f"amix=inputs={len(sahneler)}:normalize=0,apad,atrim=0:{toplam:.2f}[ses]")
    son = "[ses]"
    if a.muzik and os.path.exists(a.muzik):
        mi = len(sahneler); girdi += ["-stream_loop", "-1", "-i", a.muzik]
        filtre.append(f"[{mi}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.16,atrim=0:{toplam:.2f},afade=t=out:st={max(0, toplam - 1.5):.2f}:d=1.5[m]")
        filtre.append("[ses]asplit=2[sx][sk];[m][sk]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[md];[sx][md]amix=inputs=2:normalize=0[son]")
        son = "[son]"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *girdi, "-filter_complex", ";".join(filtre), "-map", son,
                    "-c:a", "aac", "-b:a", "192k", ses_cikis], check=True)

    logo = logo_rozeti(300); tel = telefon_kutusu(); vin = v4.vinyet()
    ust_g = v4.gradyan(380, False, 120)

    def sahne_karesi(i, yt):
        s = sahneler[i]
        if i in havadan:
            kare, odak = hava(baslar[i] + yt)
        else:
            kare = v4.ken_burns(s["_im"], yt, s["_sure"], [0, 2, 1, 3, 0][i % 5]).convert("RGBA")
            odak = (W / 2, H * 0.55)
        if s["tip"] == "kapanis":
            adim = 2.6
            n = int(yt // adim); f = (yt % adim) / adim
            a_ = v4.ken_burns(galeri[n % len(galeri)], (yt % adim) + adim * 0.1, adim * 1.2, n % 4).convert("RGBA")
            if f > 0.85 and len(galeri) > 1:
                b_ = v4.ken_burns(galeri[(n + 1) % len(galeri)], 0.0, adim * 1.2, (n + 1) % 4).convert("RGBA")
                a_ = Image.blend(a_, b_, (f - 0.85) / 0.15)
            kare = a_
            kare.alpha_composite(karartma); kare.alpha_composite(vin); kapanis(kare, yt, logo); return kare
        kare.alpha_composite(ust_g)
        notlar(kare, s, yt, odak, fiyat_ekran)
        return kare

    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                           "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast" if a.hizli else "medium",
                           "-crf", "23" if a.hizli else "19", "-pix_fmt", "yuv420p", os.path.join(tmp, "video.mp4")],
                          stdin=subprocess.PIPE)
    son_sahne = len(sahneler) - 1
    for k in range(int(math.ceil(toplam * FPS))):
        t = k / FPS
        i = max(j for j in range(len(sahneler)) if baslar[j] <= t + 1e-6)
        kare = sahne_karesi(i, t - baslar[i])
        if i > 0 and t - baslar[i] < GECIS and not (i in havadan and i - 1 in havadan):
            p = kolay((t - baslar[i]) / GECIS)
            onceki = sahne_karesi(i - 1, t - baslar[i - 1])
            kare = Image.blend(onceki.convert("RGB"), kare.convert("RGB"), p).convert("RGBA")
        # sabit logo (kapanışta büyük logo var) ve telefon kutusu
        if i != son_sahne and logo is not None:
            kare.alpha_composite(logo, (int((W - logo.width) / 2), -30))
        tp = kolay_geri((t - 0.4) / 0.5)
        if tp > 0:
            nabiz = 1 + (0.03 * math.sin((t - baslar[son_sahne]) * 6.5) if i == son_sahne else 0)
            tk = tel if nabiz == 1 else telefon_kutusu(nabiz)
            kare.alpha_composite(tk, (int((W - tk.width) / 2), int(H - 290 + (1 - tp) * 260)))
        ff.stdin.write(kare.convert("RGB").tobytes())
    ff.stdin.close(); ff.wait()
    if ff.returncode: sys.exit("ffmpeg video hatası")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", os.path.join(tmp, "video.mp4"), "-i", ses_cikis,
                    "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", a.cikis], check=True)
    print(json.dumps({"tamam": True, "cikis": a.cikis, "sure_sn": round(toplam, 1), "sablon": "v5"}))

if __name__ == "__main__":
    main()
