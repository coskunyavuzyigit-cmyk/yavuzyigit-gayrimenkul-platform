#!/usr/bin/env python3
"""YAVUZYİĞİT ilan videosu — Şablon v6 ("Yapay Zekâ Yönetmen" planıyla, 1080x1920).

Akış (her ilan için aynı):
  1. Plan (Yönetmen, tools/video/yonetmen): sahneler, fotoğraf seçimi ve iyileştirme işlemleri, drone bölümü
  2. Sesler (Manus, sahne başına bir mp3) -> sahne süreleri sesten hesaplanır (tam senkron)
  3. Harita açılışı: MapLibre + Esri uydu (Real-ESRGAN netleştirilmiş yakın karolar) + AWS yükselti,
     kırmızı parsel sınırı (harita/render.mjs). Panelden "uydudan drone fotoğrafı" eklendiyse (is.json "uydu_yakin")
     yakın plan karoları o görüntüyle değiştirilir: TKGM parseliyle hizalanır, eşleşmezse atlanır
     (harita/uydu_yerlestir.py); kullanıldığında kaynak yazısına "Google Earth" eklenir. Yapay zekâ görseli
     (yz-drone, "ham") da aynı yolla, sarı parsel çerçevesinden hizalanır; kaynak yazısında "temsili" denir.
  4. Fotoğraflar: foto.py ile ölçüm + önerilen iyileştirmeler (orijinallere dokunulmaz)
  5. Drone: plandaki temiz video bölümü
  6. Birleştirme: FFmpeg + Pillow (v5 görsel dili: logo, telefon kutusu, el yazısı notlar, kapanış)

İş dosyası (is.json):
 {"ilan_id", "ilan": {...ilan alanları...}, "parsel": geojson, "galeri": [foto url],
  "drone": {"video": url, "baslangic_sn": x, "bitis_sn": y} | null,
  "sahneler": [{"tip": "harita|drone|foto|bilgi|fiyat|kapanis", "soz", "ses": url,
                "foto": url, "islemler": [...], "yer", "m2", "not", "imar", "deniz", "fiyat"}]}
Kullanım: sablon_v6.py --is is.json --cikis video.mp4
"""
import argparse, json, math, os, subprocess, sys, tempfile, glob, re
import numpy as np
BURADA = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, BURADA)
from PIL import Image, ImageDraw, ImageFilter, ImageOps
import sablon_v4 as v4
import sablon_v5 as v5
import foto as foto_mod
import kapak as kapak_mod
import renk
import ses_isle
import son_isler
from harita3d import canli_filtre

W, H, FPS = v4.W, v4.H, v4.FPS
kolay, kolay_geri, font = v4.kolay, v4.kolay_geri, v4.font
BEYAZ, SARI = (255, 255, 255), (255, 232, 0)
GECIS, PAY, HARITA_MIN = 0.30, 0.30, 6.0
HAREKET = {"yaklas": 0, "uzaklas": 1, "saga_kay": 2, "sola_kay": 3,   # yönetmenin kamera hareketi kararı
           "yukari_kalk": 4, "asagi_in": 5}                            # vinç: alttan manzaraya / manzaradan araziye
KARSI = {0: 1, 1: 0, 2: 3, 3: 2, 4: 5, 5: 4}                        # ikinci açıda ters hareket (ritim)
# DAR AÇI ÖNLEME (Coşkun Bey: "açılar çok daralıyor"): Ken Burns payı 1.22 -> 1.10, yakınlaşma %16 -> %7.
# Yatay arsa fotoğrafında 9:16 kırpma alanın %40'ından azını gösterecekse (Google AutoFlip mantığı:
# gerekli içerik kadraja sığmıyorsa daha az agresif stratejiye geç) kadraj otomatik "acilim" olur.
KIRP_PAY = 1.10
ZOOM_V6 = 0.07
MIN_GORUNEN = 0.40
# AKILLI KADRAJ (Coşkun Bey: "resmi boyutlandıracam diye ufak bir alan görünür kalıyor — kökünden çöz"):
# yatay fotoğraf dikey kadraja kırpılınca genişliğin ancak %35-50'si görünür. En iyi sistemler (Instagram/CapCut
# "bulanık arka plan", HeyGen/AutoReel "pan ve zoom", Google AutoFlip "önemli alan sığmıyorsa kırpma") kırpmayı
# yalnız fotoğrafın çoğu sığıyorsa kullanır; sığmıyorsa fotoğrafı ya bütün olarak gösterir ya da kamera bütün
# genişliği gezer. Bu kural HER fotoğrafa (arsa, konut, iç mekân) uygulanır; Yönetmen kararı ile değil ölçümle.
KIRP_ESIK = 0.62          # kırpmada genişliğin en az %62'si görünmüyorsa kırpma YOK
PANORAMA_MIN_SN = 3.4     # kamera bütün genişliği gezecekse sahne en az bu kadar sürmeli (yoksa hızlı kayar)
PANORAMA_MAX_EN = 2.4     # bundan geniş fotoğraf (panoramik) kart olarak gösterilir: gezinti çok hızlı olur
KAPAK_SN = 0.8          # kural: her video kapakla açılır (il/ilçe, mahalle, m², fiyat)
MODELLER = os.environ.get("MODEL_KLASORU", os.path.join(BURADA, "modeller"))


def calistir(komut, **kw):
    print("$", " ".join(komut[:6]), "..." if len(komut) > 6 else "")
    subprocess.run(komut, check=True, **kw)


def golgeli_yazi(kare, xy, metin, f, renk, anchor, a):
    if a <= 0: return
    kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
    d.text((xy[0] + 4, xy[1] + 6), metin, font=f, fill=(0, 0, 0, int(170 * a)), anchor=anchor)
    kat = kat.filter(ImageFilter.GaussianBlur(5)); d = ImageDraw.Draw(kat)
    d.text(xy, metin, font=f, fill=renk + (int(255 * a),), anchor=anchor, stroke_width=3, stroke_fill=(0, 0, 0, int(110 * a)))
    kare.alpha_composite(kat)


def kisa_deniz(s):
    m = re.search(r"(\d+[.,]?\d*)\s*(km|m)\b", s or "", re.I)
    return (m.group(1) + " " + m.group(2).lower()) if m else ""


def mesafe_kartlari(kare, deniz, merkez, t, y_bas=None):
    """Konum avantajı: büyük mesafe kartları (Denize 3 km / Kocaali merkeze 7 km), sırayla soldan kayarak gelir."""
    satirlar = [x for x in (("DENİZE", deniz, (0, 150, 230)) if deniz else None, ("MERKEZE", merkez, (230, 170, 0)) if merkez else None) if x]
    if not satirlar: return
    kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
    f_bas, f_deger = font("Black", 44), font("BlackItalic", 92)
    y = int(y_bas if y_bas is not None else H * 0.36)
    for i, (bas, deger, renk) in enumerate(satirlar):
        p = kolay((t - 0.15 - i * 0.45) / 0.5)
        if p <= 0: continue
        # "Kocaali merkeze 7 km" -> üst satır "KOCAALİ MERKEZE", alt satır "7 km"
        m = re.search(r"(\d+[.,]?\d*\s*(?:km|m))\s*$", deger.strip(), re.I)
        rakam = m.group(1) if m else deger.strip()
        ust = (deger[:m.start()].strip() if m and deger[:m.start()].strip() else bas)
        ust = ust.replace("i", "İ").upper() if ust != bas else bas
        if bas == "DENİZE" and not ust.endswith("DENİZE"): ust = "DENİZE"
        while d.textlength(ust, font=f_bas) > W - 300 and f_bas.size > 28: f_bas = font("Black", f_bas.size - 4)
        gw = max(d.textlength(ust, font=f_bas), d.textlength(rakam, font=f_deger)) + 150
        gh = 190
        x0 = int((W - gw) / 2 - (1 - p) * 300)
        a = int(255 * p)
        d.rounded_rectangle([x0 + 8, y + 10, x0 + gw + 8, y + gh + 10], 34, fill=(0, 0, 0, int(110 * p)))
        d.rounded_rectangle([x0, y, x0 + gw, y + gh], 34, fill=(255, 255, 255, int(235 * p)))
        d.rounded_rectangle([x0, y, x0 + 26, y + gh], 13, fill=renk + (a,))
        d.text((x0 + 70, y + 22), ust, font=f_bas, fill=(40, 40, 40, a))
        d.text((x0 + 66, y + 66), rakam, font=f_deger, fill=(12, 16, 26, a))
        y += gh + 40
    kare.alpha_composite(kat)


TAM_MERKEZ = float(os.environ.get("TAM_MERKEZ", "0.54"))   # "tam" kadrajda fotoğraf kartının dikey merkezi (0.5 = tam orta)


def foto_hazirla_v6(yol, islenmis=False, merkez_x=None, kadraj="kirp", ic_mekan=False):
    """Ken Burns için 1.22x kadraj.
    kadraj: "kirp"     — 9:16'ya kırp (konut iç mekân, dikey fotoğraf); odak noktası ortalanır.
            "tam"      — yatay fotoğrafın TAMAMI ortada görünür, arkası aynı fotoğrafın bulanık hali (arsa: zemin kaybolmasın).
            "panorama" — tam yükseklikte, kamera fotoğrafın bir ucundan öbür ucuna kayar (arsanın tamamı süpürülür).
    İyileştirilmiş fotoğrafa ikinci kez renk filtresi uygulanmaz (aşırı doygunluk olmasın)."""
    im = ImageOps.exif_transpose(Image.open(yol)).convert("RGB")
    if not islenmis: im = canli_filtre(im)
    bw, bh = int(W * 1.22), int(H * 1.22)
    if kadraj == "acilim" and im.width > im.height * 1.05:
        return acilim_hazirla(im, merkez_x)
    if kadraj in ("tam", "panorama") and (im.width > im.height * 1.05 or (ic_mekan and kadraj == "tam")):
        if kadraj == "panorama":
            ph = int(H * 1.06)
            pw = max(int(W * 1.06), int(im.width * ph / im.height))
            out = im.resize((pw, ph), Image.LANCZOS); out.info["kadraj"] = "panorama"
            return out
        arka = ImageOps.fit(im, (bw, bh), Image.LANCZOS).filter(ImageFilter.GaussianBlur(38))
        arka = Image.blend(arka, Image.new("RGB", arka.size, (8, 12, 20)), 0.38)
        on_w = bw - 2 * int(bw * 0.035)                      # kenarlarda ince pay: fotoğraf "kart" gibi dursun
        on = im.resize((on_w, int(im.height * on_w / im.width)), Image.LANCZOS)
        maske = Image.new("L", on.size, 0); ImageDraw.Draw(maske).rounded_rectangle([0, 0, on.width - 1, on.height - 1], 28, fill=255)
        golge = Image.new("RGBA", arka.size, (0, 0, 0, 0))
        # fotoğraf kartı dikeyde: üstte bilgi kartlarına (m², mesafe, fiyat) yer kalsın ama kart "aşağı kaymış"
        # görünmesin. 0.60 çok aşağıdaydı (üstte kocaman boş bulanık alan kalıyordu) -> TAM_MERKEZ.
        x, y = (bw - on.width) // 2, int(bh * TAM_MERKEZ - on.height / 2)
        ImageDraw.Draw(golge).rounded_rectangle([x + 6, y + 14, x + on.width + 6, y + on.height + 14], 30, fill=(0, 0, 0, 150))
        arka = Image.alpha_composite(arka.convert("RGBA"), golge.filter(ImageFilter.GaussianBlur(16))).convert("RGB")
        arka.paste(on, (x, y), maske)
        arka.info["kadraj"] = "tam"
        return arka
    # boyutlandırma uzmanı: yatay fotoğrafta önce geniş açı (gök/zemin esner, merkez birebir; hiçbir şey
    # uydurulmaz), sonra kırpma penceresi kenar + zemin örtüsüne göre fotoğrafın en dolu yerine oturur
    rgb = np.asarray(im)
    if im.width > im.height * 1.05:
        rgb = foto_mod.genis_aci(rgb)
        im = Image.fromarray(rgb)
    odak = merkez_x if merkez_x is not None else foto_mod.akilli_odak(rgb)
    return ImageOps.fit(im, (int(W * KIRP_PAY), int(H * KIRP_PAY)), Image.LANCZOS, centering=(odak, 0.5))


def ikili_hazirla(a_, b_):
    """İki yatay fotoğraf alt alta, ikisi de bütün olarak (kırpma yok); arkası birincinin bulanık hali."""
    ims = []
    for yol, islenmis in (a_, b_):
        im = ImageOps.exif_transpose(Image.open(yol)).convert("RGB")
        ims.append(im if islenmis else canli_filtre(im))
    bw, bh = int(W * 1.22), int(H * 1.22)
    arka = ImageOps.fit(ims[0], (bw // 3, bh // 3), Image.LANCZOS).filter(ImageFilter.GaussianBlur(13))
    arka = Image.blend(arka, Image.new("RGB", arka.size, (8, 12, 20)), 0.42).resize((bw, bh), Image.BILINEAR)
    bosluk = int(bh * 0.018); alan_ust, alan_alt = int(bh * 0.17), int(bh * 0.75)
    yuks = (alan_alt - alan_ust - bosluk) // 2
    gen = min(int(bw * 0.90), min(int(yuks * im.width / im.height) for im in ims))
    y = alan_ust + (alan_alt - alan_ust - (2 * yuks + bosluk)) // 2
    for im in ims:
        on = ImageOps.fit(im, (gen, yuks), Image.LANCZOS, centering=(0.5, 0.5)) if abs(im.width / im.height - gen / yuks) > 0.02 else im.resize((gen, yuks), Image.LANCZOS)
        x = (bw - gen) // 2
        golge = Image.new("L", (bw, bh), 0); ImageDraw.Draw(golge).rounded_rectangle([x + 6, y + 12, x + gen + 6, y + yuks + 12], 26, fill=140)
        arka = Image.composite(Image.new("RGB", (bw, bh), (0, 0, 0)), arka, golge.filter(ImageFilter.GaussianBlur(14)))
        maske = Image.new("L", on.size, 0); ImageDraw.Draw(maske).rounded_rectangle([0, 0, gen - 1, yuks - 1], 26, fill=255)
        arka.paste(on, (x, y), maske); y += yuks + bosluk
    arka.info["kadraj"] = "ikili"
    return arka



# MARKA RENK TONU (renk.py): her fotoğraf sahnesi yazı/kart eklenmeden önce aynı beyaz dengesi + LUT'tan geçer.
_foto_hazirla_v6, _ikili_hazirla = foto_hazirla_v6, ikili_hazirla
def foto_hazirla_v6(*a, **k): return renk.pil(_foto_hazirla_v6(*a, **k))
def ikili_hazirla(*a, **k): return renk.pil(_ikili_hazirla(*a, **k))

def gorunen_oran(im):
    """9:16 kırpma (geniş açı sonrası) fotoğrafın genişliğinin ne kadarını gösterir? (0-1)"""
    if im.width <= im.height * 1.05: return 1.0
    k = foto_mod.genis_aci(np.asarray(im.convert("RGB").resize((max(1, im.width // 4), max(1, im.height // 4))))).shape[0] / max(1, im.height // 4)
    return min(1.0, im.height * k * 9 / 16 / im.width) / KIRP_PAY


def acilim_hazirla(im, merkez_x=None):
    """AÇILIM (sinematik reveal): sahne fotoğrafın TAMAMIYLA (bulanık zemin üstünde kart) başlar, kamera kartın
    içine dalar ve tam ekran dikey kadrajda biter. İzleyici önce bütün araziyi, sonra yakın planı görür;
    hiçbir şey uydurulmaz, açı daralmadan önce bağlam verilmiş olur. Yüksek çözünürlükte hazırlanır (bulanıklaşmasın)."""
    if im.width > 3600: im = im.resize((3600, int(im.height * 3600 / im.width)), Image.LANCZOS)
    pay = 0.035
    bw = int(im.width / (1 - 2 * pay)); bh = int(bw * H / W)
    kucuk = ImageOps.fit(im, (W // 3, H // 3), Image.LANCZOS).filter(ImageFilter.GaussianBlur(13))
    arka = Image.blend(kucuk, Image.new("RGB", kucuk.size, (8, 12, 20)), 0.38).resize((bw, bh), Image.BILINEAR)
    x, y = (bw - im.width) // 2, int(bh * 0.60 - im.height / 2)
    golge = Image.new("L", (bw // 4, bh // 4), 0)
    ImageDraw.Draw(golge).rounded_rectangle([(x + 6) // 4, (y + 14) // 4, (x + im.width + 6) // 4, (y + im.height + 14) // 4], 8, fill=150)
    golge = golge.filter(ImageFilter.GaussianBlur(4)).resize((bw, bh), Image.BILINEAR)
    arka = Image.composite(Image.new("RGB", (bw, bh), (0, 0, 0)), arka, golge)
    maske = Image.new("L", im.size, 0); ImageDraw.Draw(maske).rounded_rectangle([0, 0, im.width - 1, im.height - 1], int(28 * bw / (W * 1.22)), fill=255)
    arka.paste(im, (x, y), maske)
    odak = merkez_x if merkez_x is not None else foto_mod.akilli_odak(np.asarray(im))
    gh = im.height * 0.985; gw = gh * W / H
    cx = x + min(max(odak * im.width, gw / 2), im.width - gw / 2)
    arka.info["kadraj"] = "acilim"; arka.info["bitis"] = (cx - gw / 2, y + im.height / 2 - gh / 2, gw, gh)
    return arka


def acilim_kamera(im, t, sure_, yon):
    """Bütün kareden (kart) tam ekran dikey kadraja logaritmik yakınlaşma; sonra çok hafif devam (canlı kalsın)."""
    bw, bh = im.size
    x1, y1, w1, h1 = im.info["bitis"]
    a = min(1.0, t / max(sure_ * 0.72, 0.01)); p = v4.kolay(a)
    w = math.exp(math.log(bw) + (math.log(w1) - math.log(bw)) * p); h = w * H / W
    cx = bw / 2 + (x1 + w1 / 2 - bw / 2) * p; cy = bh / 2 + (y1 + h1 / 2 - bh / 2) * p
    if a >= 1.0:                                 # tutuş: %3 itme (yukarı kalk/aşağı in ise hafif dikey süzülme)
        q = (t - sure_ * 0.72) / max(sure_ * 0.28, 0.01)
        w *= 1 - 0.03 * q; h = w * H / W
        if yon in (4, 5): cy += (-1 if yon == 4 else 1) * (h1 - h) / 2 * q
    w = min(w, bw); h = min(h, bh)
    x0 = max(0.0, min(cx - w / 2, bw - w)); y0 = max(0.0, min(cy - h / 2, bh - h))
    return im.resize((W, H), Image.BILINEAR, box=(x0, y0, x0 + w, y0 + h))


def ken_burns_v6(im, t, sure_, yon):
    """Ken Burns (derinlik haritası yoksa): yakınlaşma sınırlı (dar açı önleme) + vinç hareketleri."""
    if yon not in (4, 5) and ZOOM_V6 >= 0.16: return v4.ken_burns(im, t, sure_, yon)
    bw, bh = im.size
    p = v4.kolay(t / max(sure_, 0.01)) * 0.85 + (t / max(sure_, 0.01)) * 0.15
    if yon == 0:   z = 1.0 + ZOOM_V6 * p; cx, cy = 0.5, 0.48
    elif yon == 1: z = 1.0 + ZOOM_V6 * (1 - p); cx, cy = 0.5, 0.52
    elif yon == 2: z = 1.04; cx, cy = 0.40 + 0.20 * p, 0.5
    elif yon == 3: z = 1.04; cx, cy = 0.60 - 0.20 * p, 0.5
    elif yon == 4: z = 1.08; cx, cy = 0.5, 0.64 - 0.28 * p
    else:          z = 1.08; cx, cy = 0.5, 0.36 + 0.28 * p
    gw, gh = min(bw / z, bw), min(bh / z, bh)
    if gw / gh > W / H: gw = gh * W / H
    else: gh = gw * H / W
    x0 = max(0, min(bw - gw, cx * bw - gw / 2)); y0 = max(0, min(bh - gh, cy * bh - gh / 2))
    return im.resize((W, H), Image.BILINEAR, box=(x0, y0, x0 + gw, y0 + gh))


def panorama_kamera(im, t, sure_, yon):
    """Geniş fotoğrafta soldan sağa (yon 3: sağdan sola) yavaş süpürme + çok hafif yakınlaşma."""
    pw, ph = im.size
    p = v4.kolay(t / max(sure_, 0.01)) * 0.8 + (t / max(sure_, 0.01)) * 0.2
    z = 1.0 + 0.04 * p
    gh = ph / z; gw = gh * W / H
    bas, son = (1.0, 0.0) if yon == 3 else (0.0, 1.0)
    x0 = (pw - gw) * (bas + (son - bas) * p); y0 = (ph - gh) / 2
    return im.resize((W, H), Image.BILINEAR, box=(x0, y0, x0 + gw, y0 + gh))

def vurus_zamanlari(yol, sure):
    """Müzikteki vuruş zamanları (sn): spektral akı başlangıç zarfı + otokorelasyonla tempo + en güçlü faz.
    (librosa gerektirmez; numpy + ffmpeg)."""
    sr, hop, n = 22050, 512, 2048
    ham = subprocess.run(["ffmpeg", "-v", "error", "-stream_loop", "-1", "-i", yol, "-t", f"{sure:.1f}", "-ac", "1", "-ar", str(sr),
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(ham, np.float32)
    if len(x) < sr * 4: return []
    kare = np.lib.stride_tricks.sliding_window_view(x, n)[::hop] * np.hanning(n)
    spek = np.log1p(np.abs(np.fft.rfft(kare, axis=1)))
    aki = np.maximum(0, np.diff(spek, axis=0)).sum(1)
    aki = (aki - aki.mean()) / (aki.std() + 1e-9)
    fps = sr / hop
    ac = np.correlate(aki, aki, "full")[len(aki) - 1:]
    lo, hi = int(fps * 60 / 160), int(fps * 60 / 70)            # 70–160 BPM
    d0 = lo + int(np.argmax(ac[lo:hi]))
    en, en_p, en_f = -1e9, float(d0), 0.0
    for p_ in np.arange(d0 - 1.0, d0 + 1.0, 0.02):            # kesirli dönem: uzun videoda vuruş ızgarası kaymasın
        k_ = np.arange(int(len(aki) / p_))
        for f_ in np.arange(0, p_, 0.5):
            idx = np.round(f_ + k_ * p_).astype(int); idx = idx[idx < len(aki)]
            t_ = aki[idx].sum()
            if t_ > en: en, en_p, en_f = t_, p_, f_
    gecikme = n / 2 / sr                                         # pencere merkezi düzeltmesi
    return [float(max(0.0, (en_f + k * en_p + 1) / fps - gecikme)) for k in range(int((len(aki) - en_f) / en_p) + 1)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--is", dest="is_", required=True); ap.add_argument("--cikis", required=True)
    ap.add_argument("--muzik", default=os.path.join(BURADA, "muzik.mp3"))
    ap.add_argument("--hizli", action="store_true")
    ap.add_argument("--markasiz", action="store_true", help="logo ve telefon kutusu olmadan (telefon/logo kabul etmeyen ilan siteleri için)")
    ap.add_argument("--yatay", action="store_true", help="ek olarak 16:9 yatay sürüm de üret (<cikis>-yatay.mp4)")
    a = ap.parse_args()
    job = json.load(open(a.is_, encoding="utf-8"))
    import time as _time; t_basla = _time.time()
    if job.get("marka"):                       # işle gelen marka bilgisi (panel ayarları) önceliklidir
        v4.TEL = job["marka"].get("telefon") or v4.TEL; v4.WEB = job["marka"].get("site") or v4.WEB; v5.TEL = v4.TEL
    tmp = tempfile.mkdtemp(prefix="v6_")
    ilan = job.get("ilan", {})
    sahneler = job["sahneler"]
    # KONUTTA GEZİ SIRASI (Reel-E "Magic Sort"): alıcı evi kafasında kurabilsin diye kanca sahnesinden sonraki
    # art arda fotoğraf sahneleri oda sırasına dizilir: dış cephe -> salon -> mutfak -> odalar -> banyo -> balkon/bahçe.
    # Yalnız komşu "foto" sahneleri yer değiştirir; kanca, harita, bilgi, fiyat, kapanış yerinde kalır (söz-ses birlikte gider).
    if (ilan.get("alt_tur") or ilan.get("category") in ("ev", "arsa-ev")) and not os.environ.get("GEZI_SIRASI_KAPALI"):
        ODA_SIRA = ["dış cephe", "site alanı", "giriş", "salon", "oturma odası", "yemek odası", "mutfak", "yatak odası",
                    "çocuk odası", "çalışma odası", "banyo", "tuvalet", "balkon", "teras", "bahçe", "havuz", "manzara"]
        def sira_no(x):
            o = str(x.get("oda") or "").lower()
            return next((k for k, ad in enumerate(ODA_SIRA) if ad in o), len(ODA_SIRA))
        i = 1
        while i < len(sahneler):
            j = i
            while j < len(sahneler) and sahneler[j]["tip"] == "foto" and sahneler[j].get("oda"): j += 1
            if j - i >= 2:
                eski = [x.get("oda") for x in sahneler[i:j]]
                sahneler[i:j] = sorted(sahneler[i:j], key=sira_no)
                yeni = [x.get("oda") for x in sahneler[i:j]]
                if eski != yeni: print("gezi sırası:", eski, "->", yeni)
            i = max(j, i + 1)
        for k, x in enumerate(sahneler, 1): x["no"] = k

    # --- 1) sesler ve süreler ---
    for i, s in enumerate(sahneler):
        s["_ses"] = v4.indir(s["ses"], os.path.join(tmp, f"s{i}.mp3"))
        s["_sure"] = v4.sure(s["_ses"]) + PAY
        if s["tip"] == "harita": s["_sure"] = max(s["_sure"], HARITA_MIN)
        if s["tip"] == "kapanis": s["_sure"] = max(s["_sure"], 5.5)
    def toplam_sure():
        return KAPAK_SN + sum(x["_sure"] for x in sahneler) - GECIS * (len(sahneler) - 1)
    HEDEF_SN = (max(15.0, min(25.0, float(job.get("hedef_sure_sn") or 25.0))) if job.get("reklam") else max(30.0, min(40.0, float(job.get("hedef_sure_sn") or 30.0)))) + 2.0   # yönetmenin süre kararı + 2 sn pay
    if toplam_sure() > HEDEF_SN:
        konusma = sum(v4.sure(x["_ses"]) for x in sahneler)
        hiz = round(min(1.10, 1 + (toplam_sure() - HEDEF_SN) / max(konusma, 1)), 3)
        if hiz > 1.01:
            print(f"seslendirme hızı: x{hiz} (video {toplam_sure():.1f} sn > {HEDEF_SN:.0f} sn)")
            for i, x in enumerate(sahneler):
                hizli = os.path.join(tmp, f"s{i}h.mp3")
                calistir(["ffmpeg", "-y", "-loglevel", "error", "-i", x["_ses"], "-filter:a", f"atempo={hiz}", "-q:a", "2", hizli])
                x["_ses"] = hizli; x["_sure"] = v4.sure(hizli) + PAY
                if x["tip"] == "harita": x["_sure"] = max(x["_sure"], HARITA_MIN)
                if x["tip"] == "kapanis": x["_sure"] = max(x["_sure"], 5.5)
    sorunlu, ses_rapor = [], []
    try:                                   # Whisper (faster-whisper, MIT): Manus her cümleyi eksiksiz okudu mu? + altyazı zamanları
        import ses_kontrol
        for s in sahneler:
            r = ses_kontrol.sahne_denetle(s["_ses"], s["soz"]); s["_kelimeler"] = r["kelimeler"]
            ses_rapor.append({"no": s.get("no"), "soz": s["soz"], "duyulan": r["duyulan"], "benzerlik": r["benzerlik"], "eksik": r["eksik"]})
            print(f"ses kontrol {s.get('no')}: {r['benzerlik']:.2f} {r['eksik'] or ''}")
            if ses_kontrol.sorunlu_mu(r): sorunlu.append(f"{s['tip']}: duyulmayan {r['eksik']} (benzerlik {r['benzerlik']:.2f})")
    except Exception as e:                 # Whisper yoksa eski kaba kontrol
        print("Whisper kontrolü atlandı:", e)
        for s in sahneler:
            kelime = len(s["soz"].split()); b, e_ = v4.konusma_araligi(s["_ses"])
            if kelime >= 4 and (e_ - b) < kelime * 0.30 * 0.55:
                sorunlu.append(f"{s['tip']}: {e_ - b:.1f} sn konuşma, {kelime} kelime")
    json.dump({"sahneler": ses_rapor, "sorunlu": sorunlu}, open(os.path.splitext(a.cikis)[0] + "-ses.json", "w"), ensure_ascii=False, indent=1)
    if sorunlu and not os.environ.get("SES_KONTROLU_KAPALI"):
        print("SES EKSİK, video üretilmedi:\n  " + "\n  ".join(sorunlu)); sys.exit(3)

    baslar, t = [], KAPAK_SN
    for i, s in enumerate(sahneler):
        baslar.append(t); t += s["_sure"] - (GECIS if i < len(sahneler) - 1 else 0)
    toplam = t
    # MÜZİK RİTMİNE KESME (Reel-E: geçişler müzik vuruşuna denk gelir): her sahne geçişi bir sonraki vuruşa
    # kaydırılır. Yalnız UZATILIR (konuşma asla kesilmez), en çok 0,45 sn; toplam süre birkaç saniyeden fazla artmaz.
    if a.muzik and os.path.exists(a.muzik) and not os.environ.get("RITIM_KAPALI"):
        try:
            vuruslar = vurus_zamanlari(a.muzik, toplam + 8)
            if len(vuruslar) > 8:
                kayma = []
                for i in range(1, len(sahneler)):
                    b = KAPAK_SN + sum(x["_sure"] - GECIS for x in sahneler[:i])
                    sonraki = next((v for v in vuruslar if v >= b - 0.02), None)
                    if sonraki is not None and sonraki - b <= 0.45:
                        sahneler[i - 1]["_sure"] += max(0.0, sonraki - b); kayma.append(round(sonraki - b, 2))
                baslar, t = [], KAPAK_SN
                for i, s in enumerate(sahneler):
                    baslar.append(t); t += s["_sure"] - (GECIS if i < len(sahneler) - 1 else 0)
                toplam = t
                print(f"ritim: {len(vuruslar)} vuruş, geçiş kaydırmaları {kayma} sn")
        except Exception as e:
            print("ritim eşleme atlandı:", e)

    # --- 2) fotoğraflar: indir + plan işlemleri ---
    onb = {}; islenmis_yol = {}
    konut_ilan = bool(ilan.get("alt_tur")) or ilan.get("category") in ("ev", "arsa-ev")
    def akilli_kadraj(im_, sahne_sure, ilk_foto, onceki, ad):
        """Kırpma fotoğrafın çoğunu gösteriyorsa kırp; göstermiyorsa: ilk fotoğraf -> açılım (bütünden yakına dalış),
        uzun sahne -> panorama (kamera bütün genişliği gezer), kısa sahne / çok geniş fotoğraf -> kart (bütün fotoğraf,
        arkası bulanık). Art arda aynı çözüm gelmez (tekdüze olmasın)."""
        if im_.width <= im_.height * 1.05: return "kirp"              # dikey fotoğraf zaten dikey kadraja sığar
        g_ = gorunen_oran(im_)
        if g_ >= KIRP_ESIK: return "kirp"
        en_boy = im_.width / im_.height
        if ilk_foto: secim = "acilim"
        elif sahne_sure >= PANORAMA_MIN_SN and en_boy <= PANORAMA_MAX_EN and onceki != "panorama": secim = "panorama"
        else: secim = "tam" if onceki != "tam" or sahne_sure < PANORAMA_MIN_SN else "panorama"
        if secim == "panorama" and (sahne_sure < PANORAMA_MIN_SN or en_boy > PANORAMA_MAX_EN): secim = "tam"
        print(f"akıllı kadraj: {ad} kırpmada %{g_ * 100:.0f} görünürdü -> {secim} (sahne {sahne_sure:.1f} sn)")
        return secim
    def hazir_foto(url, islemler, merkez_x=None, kadraj="kirp", oda_var=False, sahne_sure=0.0, ilk_foto=False, onceki=None, detay=False):
        anahtar = (url, tuple(islemler or []), kadraj, round(sahne_sure >= PANORAMA_MIN_SN), ilk_foto, onceki, detay)
        if anahtar in onb: return onb[anahtar]
        ham = v4.indir(url, os.path.join(tmp, f"f{len(onb)}.jpg"))
        islem = [x for x in (islemler or []) if x in ("dikey_duzelt", "ufuk_duzelt", "ton_dengele", "pus_gider", "golge_ac", "dogal_canli", "renk_uzmani", "netlestir", "buyut", "gurultu", "aydinlat", "karart", "kontrast", "beyaz_dengesi", "canli")]
        ic = konut_ilan and oda_var
        if ic:
            # İÇ MEKÂN (Coşkun Bey: "renkler rezalet, oda yarım görünüyor, karanlık"): renk oyunu yok
            # (canlılık/renk uzmanı/kontrast beyaz duvarda leke yapıyordu), yalnız doğal aydınlatma; oda bütün görünür
            islem = [x for x in islem if x in ("dikey_duzelt", "netlestir", "buyut", "gurultu", "beyaz_dengesi")] + ["ic_aydinlat"]
            if kadraj == "kirp": kadraj = "tam"
        elif islemler is not None:
            # FOTOĞRAF KALİTESİ (iç mekân dışındaki her fotoğrafa): ölçüm (ışık, renk kayması, gürültü, bulanıklık,
            # kontrast) kendi önerdiği düzeltmeleri ekler; konutta eğik dikey çizgiler düzeltilir. Hepsi aslını bozmayan
            # işlemler (gök değiştirme, eşya ekleme yok). Sonuç seçeneklerle yarışır; kötüleştiren elenir.
            try:
                oneri = [x for x in foto_mod.analiz(Image.open(ham))["islemler"] if x != "son_dokunus"]
            except Exception as e:
                oneri = []; print("fotoğraf ölçümü atlandı:", e)
            if konut_ilan and "dikey_duzelt" not in islem: oneri = ["dikey_duzelt"] + oneri
            islem = islem + [x for x in oneri if x not in islem]
        if islemler is not None and not ({"buyut", "netlestir"} & set(islem)) and min(Image.open(ham).size) < 1700:
            islem = ["buyut"] + islem      # dikey kırpmada bulanık kalmasın: Real-ESRGAN ile büyüt
        yol = ham
        # DİSK ÖNBELLEĞİ: aynı fotoğraf + aynı işlemler daha önce iyileştirildiyse (ör. bozuk ses yüzünden yeniden çizim)
        # Real-ESRGAN tekrar çalışmaz (en uzun adım). İş klasöründe durur (FOTO_ONBELLEK ile değiştirilebilir).
        import hashlib, shutil as _sh
        _ok_dir = os.environ.get("FOTO_ONBELLEK") or os.path.join(os.getcwd(), "_iyi_onbellek")
        _ok_yol = os.path.join(_ok_dir, hashlib.sha1(json.dumps([url, islem, ic]).encode()).hexdigest()[:20] + ".jpg")
        if islem and os.path.exists(_ok_yol) and os.path.getsize(_ok_yol) > 1000:
            yol = _ok_yol; print("fotoğraf iyileştirme (önbellek):", os.path.basename(url), islem)
        elif islem:
            # iyileştirme kararını ölçerek ver: önerilen tam işlem / hafif işlem / sadece büyütme -> en iyi puanlı kalır
            ham_im = Image.open(ham)
            geometri = [x for x in islem if x in ("dikey_duzelt", "ufuk_duzelt")]          # iç mekân: eğik duvar düzeltme her seçenekte
            buyutme = [x for x in islem if x in ("buyut", "netlestir", "gurultu")]
            taban = foto_mod.uygula(ham_im, geometri + buyutme) if (buyutme or geometri) else ham_im      # Real-ESRGAN bir kez
            ton = [x for x in islem if x not in buyutme and x not in geometri]
            hafif_ton = [x for x in ton if x in ("beyaz_dengesi", "aydinlat", "karart", "golge_ac")]
            # renk uzmanı: her fotoğraf için son kat renk kalibrasyonu bir seçenek olarak yarışır;
            # kötüleştirirse en_iyi_secenek zaten orijinali/diğerini seçer (tek seferde doğru, elle düzeltme yok)
            ton_u = ton + (["renk_uzmani"] if "renk_uzmani" not in ton and not ic else [])
            secenek = {"tam": foto_mod.uygula(taban, ton_u + ["son_dokunus"])}
            if ton_u != ton: secenek["renksiz"] = foto_mod.uygula(taban, ton + ["son_dokunus"])
            if hafif_ton != ton and not ic: secenek["hafif"] = foto_mod.uygula(taban, hafif_ton + ["renk_uzmani", "son_dokunus"])
            secenek["sadece_buyutme" if buyutme else "orijinal"] = foto_mod.uygula(taban, ["ic_aydinlat"] if ic else [])
            try:
                import gorsel_zeka
                kazanan, puanlar = gorsel_zeka.en_iyi_secenek(secenek)
            except Exception as e:
                kazanan, puanlar = "tam", {"hata": str(e)}
            print("fotoğraf iyileştirme:", os.path.basename(url), islem, "->", kazanan, puanlar)
            yol = os.path.join(tmp, f"e{len(onb)}.jpg")
            secenek[kazanan].save(yol, quality=93)
            try: os.makedirs(_ok_dir, exist_ok=True); _sh.copyfile(yol, _ok_yol)
            except Exception as e: print("önbelleğe yazılamadı:", e)
        if kadraj == "kirp" and islemler is not None and not detay:
            try:
                kadraj = akilli_kadraj(ImageOps.exif_transpose(Image.open(yol)), sahne_sure, ilk_foto, onceki, os.path.basename(url))
            except Exception as e:
                print("akıllı kadraj ölçülemedi:", e)
        islenmis_yol[url] = (yol, bool(islem))
        anahtar2 = anahtar + (kadraj,)
        if anahtar2 not in onb:
            onb[anahtar2] = foto_hazirla_v6(yol, islenmis=bool(islem), merkez_x=merkez_x, kadraj=kadraj, ic_mekan=ic)
        onb[anahtar] = onb[anahtar2]
        return onb[anahtar2]
    onceki_k, ilk_k = None, True
    for s in sahneler:
        # Yönetmen "detay" derse (tezgâh, şömine gibi bir ayrıntı) bilinçli yakın kırpma kalır; aksi hâlde akıllı kadraj
        detay = bool(s.get("detay")) or (s.get("yerlesim") or {}).get("detay") is True
        iki = bool(s.get("foto2"))
        if s.get("foto"):
            s["_im"] = hazir_foto(s["foto"], s.get("islemler"), (s.get("yerlesim") or {}).get("kirpma_merkez_x"), s.get("kadraj") or "kirp", bool(s.get("oda")),
                                  s["_sure"] / (2 if iki else 1), ilk_k and s["tip"] != "harita", onceki_k, detay)
            onceki_k = s["_im"].info.get("kadraj") or "kirp"; ilk_k = False
        if s.get("foto2"):
            s["_im2"] = hazir_foto(s["foto2"], s.get("islemler2"), (s.get("yerlesim2") or {}).get("kirpma_merkez_x"), s.get("kadraj2") or s.get("kadraj") or "kirp", bool(s.get("oda")),
                                   s["_sure"] / 2, False, onceki_k, detay)
            onceki_k = s["_im2"].info.get("kadraj") or "kirp"
        # İKİLİ KART: iki yatay fotoğraflı kısa sahnede ikisi de dar kırpılacak/küçülecekse alt alta, ikisi de TAM
        # görünür (Reels şablonları). Yalnız yazısız sahnede (başlık/m²/not yok) — yazılarla çakışmasın.
        if (iki and s.get("_im") is not None and s.get("_im2") is not None and not detay
                and s["_im"].info.get("kadraj") in ("tam", "panorama", "acilim") and s["_im2"].info.get("kadraj") in ("tam", "panorama", "acilim")
                and not (s.get("baslik") or s.get("m2") or s.get("not")) and s["tip"] == "foto"
                and s["foto"] in islenmis_yol and s["foto2"] in islenmis_yol):
            try:
                s["_im"] = ikili_hazirla(islenmis_yol[s["foto"]], islenmis_yol[s["foto2"]]); s["_im2"] = None
                s["oda2"] = None; onceki_k = "ikili"
                print(f"ikili kart: sahne {s.get('no')}")
            except Exception as e:
                print("ikili kart atlandı:", e)
    # derinlikli kamera hareketi (Depth Anything V2 Small): her sahne fotoğrafı için bir kez derinlik haritası
    derinlikler = {}
    if not os.environ.get("DERINLIK_KAPALI"):
        try:
            import derinlik as derinlik_mod
            for s in sahneler:
                for anahtar in ("_im", "_im2"):
                    im_ = s.get(anahtar)
                    if im_ is not None and id(im_) not in derinlikler and not im_.info.get("kadraj"):
                        derinlikler[id(im_)] = derinlik_mod.derinlik_haritasi(im_)
            print(f"derinlik haritası: {len(derinlikler)} fotoğraf")
        except Exception as e:
            print("derinlikli hareket atlandı:", e); derinlikler = {}
    def kamera(im_, yt_, sure_, yon_):
        if im_.info.get("kadraj") == "panorama":
            return panorama_kamera(im_, yt_, sure_, yon_)
        if im_.info.get("kadraj") == "acilim":
            return acilim_kamera(im_, yt_, sure_, yon_)
        if im_.info.get("kadraj") in ("tam", "ikili") and yon_ not in (0, 1):   # kart kenardan taşmasın: tam kadrajda yalnız yavaş itme/çekme
            yon_ = 0 if yon_ in (2, 4) else 1
        d_ = derinlikler.get(id(im_))
        return derinlik_mod.paralaks_kare(im_, d_, yt_, sure_, yon_, zoom=ZOOM_V6) if d_ is not None else ken_burns_v6(im_, yt_, sure_, yon_)
    galeri = [hazir_foto(u, None) for u in (job.get("galeri") or [])[:6]]
    if not galeri: galeri = [s["_im"] for s in sahneler if s.get("_im") is not None][:6]
    # kapak (zorunlu kural): en estetik gerçek fotoğraf üstüne il/ilçe, mahalle, m², fiyat
    kapak_kaynak = v4.indir(job["kapak_foto"], os.path.join(tmp, "kapak_kaynak.jpg")) if job.get("kapak_foto") else None
    konut = ilan.get("konut") or {}
    rozet = []
    havuz = konut.get("havuz")                      # panel: "yok" | "ozel" | "site" (eski kayıtlarda true)
    if havuz is True or havuz == "ozel": rozet.append("Özel havuz")
    elif havuz == "site": rozet.append("Site havuzu")
    if konut.get("deniz_mesafe"): rozet.append("Denize " + str(konut["deniz_mesafe"]))
    if konut.get("bina_yasi") == 0: rozet.append("Sıfır")
    if konut.get("esyali"): rozet.append("Eşyalı")
    if not kapak_kaynak and not galeri:
        raise SystemExit("Videoda kullanılabilir fotoğraf yok (kapak ve galeri boş): ilan görsellerini kontrol edin")
    kapak_im = kapak_mod.kapak_yap(Image.open(kapak_kaynak) if kapak_kaynak else galeri[0], ilan.get("city") or "Sakarya",
                                   ilan.get("region"), ilan.get("neighborhood"), konut.get("brut_m2") or ilan.get("area_m2"), ilan.get("price"),
                                   ilan.get("alt_tur") or ilan.get("category") or "arsa",
                                   oda=(konut.get("oda") or ilan.get("room_count") or None) if ilan.get("alt_tur") else None,
                                   rozetler=rozet[:2] if ilan.get("alt_tur") else (),
                                   baslik=ilan.get("title") or "", ozet=ilan.get("summary") or "")
    kapak_yolu = os.path.splitext(a.cikis)[0] + "-kapak.jpg"
    kapak_im.save(kapak_yolu, quality=92)
    kapak_rgba = kapak_im.convert("RGBA")

    # --- 3) harita açılışı ---
    harita_kareleri, harita_konum = [], []
    google_yakin = False                            # açılışın yakın planı Google Earth görüntüsünden mi (kaynak yazısı)
    yz_acilis = False                               # yakın plan yapay zekâ ile netleştirildi mi (kaynak yazısı)
    hs = next((s for s in sahneler if s["tip"] == "harita"), None)
    if hs is not None:
        if not job.get("parsel"): sys.exit("harita sahnesi var ama parsel geometrisi yok")
        hk = os.path.join(BURADA, "harita")
        json.dump(job["parsel"], open(os.path.join(tmp, "parsel.geojson"), "w"))
        net = os.path.join(hk, "esr_tiles_is")
        onbellek = os.environ.get("HARITA_KLASOR") and os.path.exists(os.path.join(os.environ["HARITA_KLASOR"], "konum.json"))
        if not onbellek: subprocess.run(["rm", "-rf", net])
        try:
            if onbellek: raise RuntimeError("harita önbellekten")
            calistir([sys.executable, os.path.join(hk, "karolar.py"), os.path.join(tmp, "parsel.geojson"), net,
                      os.path.join(MODELLER, "RealESRGAN_x4plus.pth"), "160"])
            net_arg = ["esr_tiles_is"]
        except Exception as e:
            print("netleştirilmiş karolar atlandı:", e); net_arg = []
        # Yapay zekâ ile yakın plan (YZ_YAKIN=1): parsel çevresindeki karolar yapay zekâ ile aynı açıda netleştirilir.
        # Yerleşim değişmişse ya da servis yanıt vermezse karolara dokunulmaz (harita/yz_yakin.py).
        yz_acilis = False
        if net_arg and not onbellek and os.environ.get("YZ_YAKIN") == "1":
            try:
                rp2 = os.path.join(tmp, "yz_yakin_rapor.json")
                calistir([sys.executable, os.path.join(hk, "yz_yakin.py"), net, rp2])
                yz_rapor = json.load(open(rp2)); print("yapay zekâ yakın plan:", yz_rapor)
                yz_acilis = bool(yz_rapor.get("kullanildi"))
            except Exception as e:
                print("yapay zekâ yakın plan atlandı:", e)
        # Panelden eklenen uydudan drone fotoğrafı (Google Earth): parselle hizalanıp yakın plan karolarına işlenir.
        # Eşleşme güvenilir değilse hiçbir şey yazılmaz, açılış eski karolarla sürer (harita/uydu_yerlestir.py).
        uy = job.get("uydu_yakin")
        if uy and not onbellek:
            try:
                rp = os.path.join(tmp, "uydu_rapor.json")
                if uy.get("ham"):                    # yapay zekâ görseli: maske sarı parsel çerçevesinden
                    tm = v4.indir(uy["ham"], os.path.join(tmp, "uydu_ham.jpg")); mk = "--sari"
                else:
                    tm = v4.indir(uy["temiz"], os.path.join(tmp, "uydu_temiz.jpg"))
                    mk = v4.indir(uy["maske"], os.path.join(tmp, "uydu_maske.png"))
                calistir([sys.executable, os.path.join(hk, "uydu_yerlestir.py"), os.path.join(tmp, "parsel.geojson"), tm, mk, net, rp])
                uydu_rapor = json.load(open(rp))
                print("uydudan yakın plan:", uydu_rapor)
                if uydu_rapor.get("kullanildi"):
                    google_yakin = "yz" if uy.get("ham") else True; net_arg = ["esr_tiles_is"]
            except Exception as e:
                print("uydudan yakın plan atlandı:", e)
        kd = os.environ.get("HARITA_KLASOR") or os.path.join(tmp, "harita")
        if yz_acilis: os.environ["HARITA_CANLI"] = "1"     # uçuşun uzak kısmı da yakın planın canlılığına yaklaşsın
        if not os.path.exists(os.path.join(kd, "konum.json")):
          calistir(["node", os.path.join(hk, "render.mjs"), os.path.join(tmp, "parsel.geojson"), kd,
                  f"{hs['_sure']:.2f}", str(FPS)] + net_arg)
        harita_kareleri = sorted(glob.glob(os.path.join(kd, "k*.png")))
        harita_konum = json.load(open(os.path.join(kd, "konum.json")))["konumlar"]

    # --- 4) drone bölümleri (kareler bellekte değil, ffmpeg ile önceden 1080x1920'e) ---
    # job["drone"]: {"video", "baslangic_sn", "bitis_sn", "bolumler": [[b, e], ...], "bant": [y0, y1] | None}
    # "bant": hazır kurgu videoda yazısız temiz görüntü bandı (drone.py) — yazılar atılır, görüntü "tam" kadrajla
    # (arkası bulanık, kendisi alt-ortada) gösterilir; bant yoksa video 9:16 doldurulur.
    drone_kareleri = {}
    # drone sahnesi ya da görüntüsü videodan gelen herhangi bir sahne ("video_bolum": [bas, bit] — yalnız drone videosundan kurgu)
    dsler = [s for s in sahneler if s["tip"] == "drone" or s.get("video_bolum")]
    if dsler and job.get("drone"):
        import drone_kurgu
        dj = job["drone"]; vy = v4.indir(dj["video"], os.path.join(tmp, "drone_kaynak.mp4"))
        bolumler = dj.get("bolumler") or [[dj.get("baslangic_sn", 0), dj.get("bitis_sn", 0)]]
        bant = dj.get("bant"); puan = dj.get("puanlar") or []; vsure = dj.get("sure")
        try:
            vh_ = int(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=height", "-of", "csv=p=0", vy], capture_output=True, text=True).stdout.strip())
        except Exception:
            vh_ = 1080
        dar_bant = bool(bant) and (bant[1] - bant[0]) < 0.85 * vh_
        k_, ilk, onceki_dk = 0, True, None
        for ds in dsler:
            if ds.get("video_bolum"):
                bas = float(ds["video_bolum"][0]); bit = float(ds["video_bolum"][1])
            else:
                bas, bit = map(float, bolumler[min(k_, len(bolumler) - 1)]); k_ += 1
            hedef = ds["_sure"]
            # hız: Yönetmen kararı (0,6–1; asla hızlandırma); yoksa bölüm sahneye sığacak kadar yavaşlatılır
            hiz = float(ds.get("hiz") or min(1.0, max(0.6, (bit - bas) / max(hedef, 0.1))))
            pen = [x for x in puan if bas - 0.01 <= x.get("sn", -1) <= bas + hedef * hiz + 0.01]
            egimler = sorted(abs(x["ufuk_egim"]) * (1 if x["ufuk_egim"] >= 0 else -1) for x in pen if x.get("ufuk_egim") is not None)
            egim = egimler[len(egimler) // 2] if egimler else None
            sars = sum(x.get("sarsinti", 0) for x in pen) / max(1, len(pen))
            turler = [x.get("tur") for x in pen if x.get("tur") and x.get("tur") != "sabit"]
            tur = max(set(turler), key=turler.count) if turler else None
            kadraj = ds.get("kadraj") if ds.get("kadraj") in ("kirp", "tam", "acilim") else ("tam" if dar_bant else ("acilim" if ilk else "kirp"))
            if dar_bant and kadraj == "kirp": kadraj = "tam"          # yazılı hazır kurguda bant dar: kırpma çok daralır
            # akıllı kadraj (drone): 16:9 görüntü dikeye kırpılınca genişliğin ~%32'si kalır; art arda iki dar kırpma yok
            if kadraj == "kirp" and onceki_dk == "kirp" and not ds.get("detay"): kadraj = "tam"
            onceki_dk = kadraj
            dd = os.path.join(tmp, f"drone{len(drone_kareleri)}")
            kareler_ = drone_kurgu.segment_kareleri(vy, bas, hedef, dd, kadraj, ds.get("odak_x"), hiz, egim,
                                                    bant if (bant and dar_bant) else None, sars, vsure, tur)
            print(f"drone bölümü {bas:.1f}s x{hiz:.2f} {kadraj} {tur or '-'} egim={egim} sarsinti={sars:.2f} -> {len(kareler_)} kare")
            drone_kareleri[id(ds)] = kareler_
            if kadraj in ("tam", "acilim"): ds["_drone_tam"] = True      # yazılar üst bantta (kart/dalış alanını örtmesin)
            ilk = False
    for ds in dsler:
        if not drone_kareleri.get(id(ds)): ds["tip"] = "foto"   # drone videosu yoksa fotoğrafla devam

    # --- 5) ses karışımı ---
    ses_cikis = os.path.join(tmp, "ses.m4a"); girdi, filtre = [], []
    for i, s in enumerate(sahneler):
        girdi += ["-i", s["_ses"]]; ms = int((baslar[i] + 0.08) * 1000)
        filtre.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo{ses_isle.temiz()},adelay={ms}|{ms}[a{i}]")
    filtre.append("".join(f"[a{i}]" for i in range(len(sahneler))) + f"amix=inputs={len(sahneler)}:normalize=0,apad,atrim=0:{toplam:.2f}[ses]")
    son = "[ses]"
    if a.muzik and os.path.exists(a.muzik):
        mi = len(sahneler); girdi += ["-stream_loop", "-1", "-i", a.muzik]
        filtre.append(f"[{mi}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.16,atrim=0:{toplam:.2f},afade=t=out:st={max(0, toplam - 1.5):.2f}:d=1.5[m]")
        filtre.append("[ses]asplit=2[sx][sk];[m][sk]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[md];[sx][md]amix=inputs=2:normalize=0[son]")
        son = "[son]"
    if ses_isle.ACIK:                                   # -14 LUFS (Instagram/TikTok seviyesi)
        filtre.append(f"{son}{ses_isle.SON},aresample=44100[sonl]"); son = "[sonl]"
    calistir(["ffmpeg", "-y", "-loglevel", "error", *girdi, "-filter_complex", ";".join(filtre), "-map", son, "-c:a", "aac", "-b:a", "192k", ses_cikis])

    logo = v5.logo_rozeti(300)                      # kapanışta büyük logo
    kose_logo = None if a.markasiz else v5.logo_rozeti(150)   # sahnelerde küçük köşe logosu (markasız sürümde yok)
    tel = v5.telefon_kutusu(); vin = v4.vinyet(); ust_g = v4.gradyan(380, False, 120)
    karartma = Image.new("RGBA", (W, H), (6, 12, 24, 120))
    f_yer, f_m2, f_kaynak = font("BlackItalic", 64), font("BlackItalic", 120), font("Bold", 24)
    yer = (hs.get("yer") if hs else "") or (f"{ilan.get('region')} / {ilan.get('neighborhood')}" if ilan.get('neighborhood') else "")
    if yer:                                             # uzun mahalle adları (ör. "Karalar Çobansayvant") ekrana sığsın
        _d = ImageDraw.Draw(Image.new("RGB", (1, 1))); _b = 64
        while _b > 34 and _d.textlength(yer, font=f_yer) > W - 120:
            _b -= 4; f_yer = font("BlackItalic", _b)
    m2 = (hs.get("m2") if hs else "") or str(ilan.get("area_m2") or "")
    fiyat_s = next((s for s in sahneler if s["tip"] == "fiyat"), None)

    BANT_Y = {"ust": int(H * 0.24), "orta": int(H * 0.44), "alt": int(H * 0.62)}
    def bantlar(s, yt=0.0):
        """Başlık ve not için ilgiyi örtmeyen bantlar (görsel zekâ / harita parsel konumu)."""
        if s["tip"] == "harita" and harita_konum:
            py = harita_konum[min(len(harita_konum) - 1, int(yt * FPS))][1]
            return ("ust", "alt") if py > H * 0.48 else ("alt", "ust")
        y = s.get("yerlesim") or {}
        sira = sorted(BANT_Y, key=lambda b: (y.get("bant_yukleri") or {}).get(b, 0.5)) if y.get("bant_yukleri") else []
        bos = y.get("yazi_bandi") or (sira[0] if sira else "orta")
        diger = next((b for b in (sira or ["ust", "orta", "alt"]) if b != bos and abs(BANT_Y[b] - BANT_Y[bos]) > 250), "ust" if bos != "ust" else "alt")
        return (bos, diger)

    def not_yaz(kare, metin, yt, y=None):
        if not metin: return
        yk = v5.yazi_katmani([metin], v5.el_yazisi(112))
        yk2 = v5.silerek(yk, kolay((yt - 0.35) / 0.6))
        yy = y if y is not None else int(H * 0.60)
        if yk2: kare.alpha_composite(yk2, (int((W - yk.width) / 2), yy))
        d = ImageDraw.Draw(kare)
        v5.el_cizgisi(d, v5.ok_noktalari(W / 2 - yk.width / 2 + 20, yy + yk.height + 2, W / 2 + yk.width / 2 - 20, yy + yk.height - 6, 0.04),
                      (yt - 1.0) / 0.45, SARI + (255,), 10)

    def baslik_yaz(kare, metin, yt):
        """Kanca başlığı: ilk saniyede büyüyerek gelen kalın yazı + sarı vurgu çizgisi."""
        if not metin: return
        p = kolay_geri((yt - 0.15) / 0.45)
        if p <= 0: return
        f = font("BlackItalic", 96)
        satirlar, sat = [], ""
        for k in metin.replace("i", "İ").replace("ı", "I").upper().split():   # Türkçe büyük harf (i→İ); en fazla ~16 karakterlik satırlar
            if len(sat) + len(k) > 16 and sat: satirlar.append(sat); sat = k
            else: sat = (sat + " " + k).strip()
        if sat: satirlar.append(sat)
        yk = v5.yazi_katmani(satirlar, f)
        k = yk.resize((max(1, int(yk.width * (0.75 + 0.25 * p))), max(1, int(yk.height * (0.75 + 0.25 * p)))))
        y0 = y0_baslik[0]
        kare.alpha_composite(k, (int((W - k.width) / 2), y0 + int((yk.height - k.height) / 2)))
        d = ImageDraw.Draw(kare)
        v5.el_cizgisi(d, v5.ok_noktalari(W / 2 - yk.width / 2 + 30, y0 + yk.height + 4, W / 2 + yk.width / 2 - 30, y0 + yk.height - 4, 0.03),
                      (yt - 0.55) / 0.4, SARI + (255,), 12)

    f_oda = font("Black", 40)
    def oda_etiketi(kare, metin, yt, sag=True):
        a = kolay((yt - 0.15) / 0.35)
        if a <= 0: return
        m = kapak_mod.buyuk(metin)
        kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
        tw = d.textlength(m, font=f_oda); x1 = W - 40 if sag else 40 + tw + 56; x0 = x1 - tw - 56
        d.rounded_rectangle([x0, 70, x1, 70 + 76], 38, fill=(10, 14, 24, int(175 * a)))
        d.ellipse([x0 + 20, 70 + 31, x0 + 34, 70 + 45], fill=(255, 214, 0, int(255 * a)))
        d.text((x0 + 42, 70 + 38), m, font=f_oda, fill=(255, 255, 255, int(255 * a)), anchor="lm")
        kare.alpha_composite(kat)

    y0_baslik = [int(H * 0.30)]
    def sahne_karesi(i, yt):
        s = sahneler[i]
        bas_b, not_b = bantlar(s, yt)
        s["_not_y"] = BANT_Y[not_b] if s.get("baslik") else BANT_Y[bas_b]
        tam_ = bool(s.get("_drone_tam")) or (s.get("_im") is not None and s["_im"].info.get("kadraj") == "tam")
        if tam_:                                 # "tam" kadrajda yazılar fotoğraf kartının ÜSTÜNDEKİ bulanık bantta, üst üste binmeden:
            s["_not_y"] = int(H * (0.40 if s.get("baslik") else 0.33))   # başlık %16 · m² · not (başlık varsa aşağı; kart ~%43'ten başlar)
        kare = _sahne_karesi(i, yt)
        if s.get("baslik") and s["tip"] != "kapanis":
            if s["tip"] != "harita": y0_baslik[0] = int(H * 0.16) if tam_ else BANT_Y[bas_b]
            else:                               # haritada başlık parselin ve "Ana parsel"/m² etiketinin altına ya da üstüne
                py = harita_konum[min(len(harita_konum) - 1, int(yt * FPS))][1] if harita_konum else H * 0.5
                y0_baslik[0] = int(H * 0.30) if bas_b == "ust" else int(min(H * 0.63, max(H * 0.57, py + 290)))
            baslik_yaz(kare, s["baslik"], yt)
        sol = (s.get("yerlesim") or {}).get("logo_kosesi", "sol") == "sol"
        if s["tip"] != "kapanis" and kose_logo is not None:   # küçük logo: ilgisi en az olan üst köşe
            kare.alpha_composite(kose_logo, (-40 if sol else W - kose_logo.width + 40, -40))
        if s.get("oda") and s["tip"] in ("foto", "bilgi"):   # konut: oda etiketi (logonun karşı köşesinde)
            ikinci = s.get("_im2") is not None and yt >= s["_sure"] * 0.5
            oda_etiketi(kare, (s.get("oda2") or s["oda"]) if ikinci else s["oda"], (yt - s["_sure"] * 0.5) if ikinci else yt, sag=sol)
        return kare

    def _sahne_karesi(i, yt):
        s = sahneler[i]; tip = s["tip"]
        if tip == "harita":
            k = min(len(harita_kareleri) - 1, int(yt * FPS))
            kare = Image.open(harita_kareleri[k]).convert("RGBA").resize((W, H))
            x, y = harita_konum[k]
            golgeli_yazi(kare, (W // 2, 230), yer, f_yer, BEYAZ, "mm", kolay((yt - 0.6) / 0.5))
            m2_h = s.get("m2", m2) if "m2" in s else m2
            if m2_h: golgeli_yazi(kare, (W // 2, int(y) + 230), f"{m2_h} m²", f_m2, BEYAZ, "mm", kolay((yt - 3.3) / 0.45))
            elif s.get("harita_etiket"): golgeli_yazi(kare, (W // 2, int(y) + 200), s["harita_etiket"], font("BlackItalic", 76), BEYAZ, "mm", kolay((yt - 3.3) / 0.45))
            kat = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            ImageDraw.Draw(kat).text((W - 30, H - 30), ("Uydu: © Esri, Google Earth" if google_yakin else "Uydu: © Esri") + " • Yükselti: AWS Terrain • Parsel: TKGM", font=f_kaynak, fill=(255, 255, 255, 170), anchor="rs")
            if google_yakin == "yz" or yz_acilis:    # yapay zekâ ile iyileştirilmiş yakın plan: ayrı satırda açıkça yazılır
                ImageDraw.Draw(kat).text((W - 30, H - 64), "Yakın plan: yapay zekâ ile iyileştirilmiş temsili görüntü", font=f_kaynak, fill=(255, 255, 255, 190), anchor="rs")
            kare.alpha_composite(kat)
            return kare
        if tip == "drone" and drone_kareleri.get(id(s)):
            dk = drone_kareleri[id(s)]
            k = min(len(dk) - 1, int(yt * FPS))
            kare = Image.open(dk[k]).convert("RGBA")
            kare.alpha_composite(ust_g); not_yaz(kare, s.get("not"), yt, int(H * 0.36) if s.get("_drone_tam") else s.get("_not_y"))
            return kare
        if tip == "kapanis":
            adim = 2.6; n = int(yt // adim); f = (yt % adim) / adim
            a_ = v4.ken_burns(galeri[n % len(galeri)], (yt % adim) + adim * 0.1, adim * 1.2, n % 4).convert("RGBA")
            if f > 0.85 and len(galeri) > 1:
                b_ = v4.ken_burns(galeri[(n + 1) % len(galeri)], 0.0, adim * 1.2, (n + 1) % 4).convert("RGBA")
                a_ = Image.blend(a_, b_, (f - 0.85) / 0.15)
            a_.alpha_composite(karartma); a_.alpha_composite(vin); (v5.kapanis(a_, yt, logo, ust="Hemen", buyuk="WhatsApp'tan yaz") if job.get("reklam") else v5.kapanis(a_, yt, logo, kelime="EV" if ilan.get("alt_tur") else "ARSA"))
            return a_
        if drone_kareleri.get(id(s)):                       # görüntü drone videosundan (yalnız drone kurgusu)
            dk = drone_kareleri[id(s)]
            kare = Image.open(dk[min(len(dk) - 1, int(yt * FPS))]).convert("RGBA")
        else:
            im = s.get("_im") or galeri[i % len(galeri)]
            yon = HAREKET.get(s.get("hareket"), [0, 2, 1, 3, 0][i % 5])
            kesme = s["_sure"] * 0.5
            if s.get("_im2") is not None and yt >= kesme:      # aynı cümle içinde farklı açıya kesme (plan ≤ 3 sn)
                kare = kamera(s["_im2"], yt - kesme, s["_sure"] - kesme, KARSI.get(yon, 0)).convert("RGBA")
            else:
                kare = kamera(im, yt, kesme if s.get("_im2") is not None else s["_sure"], yon).convert("RGBA")
        kare.alpha_composite(ust_g)
        # sahnede metrekare verildiyse (ilanın kendi m²'si ya da ev m²'si) büyük yazıyla göster
        if tip in ("foto", "bilgi") and str(s.get("m2") or "").strip():
            ny = s.get("_not_y") or int(H * 0.62)
            golgeli_yazi(kare, (W // 2, int(ny) - 120), f"{str(s['m2']).strip()} m²", f_m2, BEYAZ, "mm", kolay((yt - 0.3) / 0.45))
        if tip == "foto":
            not_yaz(kare, s.get("not"), yt, s.get("_not_y"))
        elif tip == "bilgi":
            imar = (s.get("imar") or "").strip()
            # ekranda sadece kısa imar oranı ("%40" / "yüzde 40"); uzun açıklama seste söyleniyor
            imar = imar if re.fullmatch(r"(%|yüzde\s*)\d+.*", imar, re.I) and len(imar) <= 14 else ""
            deniz = kisa_deniz(s.get("deniz") or "") or (kisa_deniz(ilan.get("sea_distance") if "deniz" in s["soz"].lower() else "") if not any(x.get("konum_karti") for x in sahneler) else "")
            merkez = (s.get("merkez") or "").strip()
            if merkez or (deniz and s.get("konum_karti")):
                mesafe_kartlari(kare, deniz, merkez, yt, H * 0.11 if (s.get("_im") is not None and s["_im"].info.get("kadraj") == "tam") else None)
            elif imar or deniz:
                v5.notlar(kare, {"tip": "detay", "imar": imar, "deniz": deniz}, yt, (W / 2, H * 0.55), "")
            else:
                not_yaz(kare, s.get("not"), yt, s.get("_not_y"))
        elif tip == "fiyat":
            v5.notlar(kare, {"tip": "fiyat", "ekran": s.get("fiyat") or ""}, yt, (W / 2, H * 0.55), "")
        return kare

    altyazi_acik = job.get("altyazi", True) is not False and not os.environ.get("ALTYAZI_KAPALI")
    parcalar = []      # (başlangıç, bitiş, metin)
    if altyazi_acik:
        for i, s in enumerate(sahneler):
            if s["tip"] == "kapanis": continue
            t0 = baslar[i] + 0.08
            kel = s.get("_kelimeler")                      # [{"w": "...", "b": sn, "e": sn}] (Whisper)
            if not kel:
                b, e = v4.konusma_araligi(s["_ses"]); ks = s["soz"].split()
                top = sum(len(k) + 1 for k in ks) or 1; c = b; kel = []
                for k in ks:
                    d_ = (e - b) * (len(k) + 1) / top; kel.append({"w": k, "b": c, "e": c + d_}); c += d_
            grup = []
            for k in kel:
                grup.append(k)
                if len(grup) >= 4 or sum(len(x["w"]) + 1 for x in grup) > 22 or k["w"][-1:] in ",.;":
                    parcalar.append((t0 + grup[0]["b"], t0 + grup[-1]["e"], " ".join(x["w"] for x in grup), [(t0 + x["b"], x["w"]) for x in grup])); grup = []
            if grup: parcalar.append((t0 + grup[0]["b"], t0 + grup[-1]["e"], " ".join(x["w"] for x in grup), [(t0 + x["b"], x["w"]) for x in grup]))
            # aynı cümlede boşluk kalmasın: her parça bir sonrakine kadar ekranda; son parça sahne sonuna kadar
            ilk = len(parcalar) - len([1 for x in parcalar if x[0] >= t0])
            for j in range(ilk, len(parcalar)):
                son = parcalar[j + 1][0] if j + 1 < len(parcalar) else min(baslar[i] + s["_sure"] - GECIS, parcalar[j][1] + 0.6)
                parcalar[j] = (parcalar[j][0], max(parcalar[j][1], son), parcalar[j][2], parcalar[j][3])
    f_alt = font("Black", 62)
    def altyazi_yaz(kare, t):
        p_ = next((x for x in parcalar if x[0] <= t < x[1]), None)
        if not p_: return
        metin = p_[2]
        kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
        fa = f_alt; boy = 62
        while boy > 36 and d.textlength(metin, font=fa) > W - 140:      # uzun kelimeler (ör. "Çobansayvant'ta") ekrana sığsın
            boy -= 4; fa = font("Black", boy)
        x0, y0, x1, y1 = d.textbbox((W // 2, int(H * 0.795)), metin, font=fa, anchor="mm")
        d.rounded_rectangle([x0 - 26, y0 - 16, x1 + 26, y1 + 18], 22, fill=(0, 0, 0, 150))
        # KELİME KELİME ALTYAZI: o an söylenen kelime sarı (izleyicilerin çoğu sessiz izler; göz sesi takip eder)
        x = x0; bosluk = d.textlength(" ", font=fa); ym = int(H * 0.795)
        for k_, (tb, w_) in enumerate(p_[3]):
            sonraki = p_[3][k_ + 1][0] if k_ + 1 < len(p_[3]) else p_[1]
            renk = (255, 214, 0, 255) if tb <= t < sonraki else (255, 255, 255, 255)
            d.text((x, ym), w_, font=fa, fill=renk, anchor="lm"); x += d.textlength(w_, font=fa) + bosluk
        kare.alpha_composite(kat)

    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                           "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast" if a.hizli else "medium",
                           "-crf", "23" if a.hizli else "19", "-pix_fmt", "yuv420p", os.path.join(tmp, "video.mp4")], stdin=subprocess.PIPE)
    son_sahne = len(sahneler) - 1
    # KAPANIŞTA QR (ilanın kısa bağlantısı): ekrandan okutan izleyici doğrudan ilana gider
    qr_kart = None
    if not a.markasiz and sahneler and sahneler[-1].get("tip") == "kapanis":
        qr_kart = son_isler.qr_karti(son_isler.ilan_linki(job.get("ilan_id") or ilan.get("id")))
    # KANCA (ilk 3 saniye): izleyici ilk 3 saniyede kalır ya da geçer; fiyat ve m² ilk sahnede büyük bir şeritte
    # görünür (kapak 0,8 sn'de geçip gidiyor). İlk sahne zaten fiyat sahnesiyse ya da fiyat yoksa şerit çizilmez.
    KANCA_SN = 3.2
    kanca_serit = None
    try:
        _fy = int(float(ilan.get("price") or 0)); _m2 = ilan.get("area_m2")
        if _fy > 0 and sahneler and sahneler[0]["tip"] != "fiyat":
            _par = [f"{_fy:,}".replace(",", ".") + " TL"] + ([f"{int(float(_m2))} m²"] if _m2 else [])
            _f1 = font("Black", 58); _f2 = font("Black", 46)
            _d = ImageDraw.Draw(Image.new("RGB", (1, 1)))
            _w1 = _d.textlength(_par[0], font=_f1); _w2 = _d.textlength(_par[1], font=_f2) if len(_par) > 1 else 0
            sw = int(_w1 + (_w2 + 70 if _w2 else 0) + 90); sh = 104
            kanca_serit = Image.new("RGBA", (sw, sh), (0, 0, 0, 0)); _k = ImageDraw.Draw(kanca_serit)
            _k.rounded_rectangle([0, 0, sw - 1, sh - 1], 52, fill=(255, 214, 0, 245))
            _k.text((45, sh / 2), _par[0], font=_f1, fill=(12, 16, 26, 255), anchor="lm")
            if _w2:
                _k.ellipse([45 + _w1 + 27, sh / 2 - 8, 45 + _w1 + 43, sh / 2 + 8], fill=(12, 16, 26, 255))
                _k.text((45 + _w1 + 70, sh / 2), _par[1], font=_f2, fill=(12, 16, 26, 255), anchor="lm")
    except Exception as e:
        print("kanca şeridi atlandı:", e); kanca_serit = None
    def kanca_ciz(kare, yt):
        a = kolay((yt - 0.05) / 0.3) * (1 - kolay((yt - (KANCA_SN - 0.35)) / 0.35))
        if a <= 0.01: return
        k = kanca_serit if a >= 0.99 else Image.fromarray((np.asarray(kanca_serit) * np.array([1, 1, 1, a])).astype(np.uint8))
        y = int(H * 0.085) + int((1 - a) * -40)
        kare.alpha_composite(k, (int((W - k.width) / 2), max(0, y)))
    for k in range(int(math.ceil(toplam * FPS))):
        t = k / FPS
        if t < KAPAK_SN:
            ff.stdin.write(kapak_im.tobytes()); continue
        i = max(j for j in range(len(sahneler)) if baslar[j] <= t + 1e-6)
        kare = sahne_karesi(i, t - baslar[i])
        if i == 0 and t - baslar[0] < GECIS:
            kare = Image.blend(kapak_rgba.convert("RGB"), kare.convert("RGB"), kolay((t - baslar[0]) / GECIS)).convert("RGBA")
        if i > 0 and t - baslar[i] < GECIS:
            gecis = sahneler[i].get("gecis") or "yumusak"
            p = kolay((t - baslar[i]) / GECIS)
            if gecis == "kaydirma":                        # hızlı kaydırma: önceki sola çıkar, yeni sağdan girer
                once = sahne_karesi(i - 1, t - baslar[i - 1]).convert("RGB")
                bul = ImageFilter.BoxBlur(int(18 * math.sin(math.pi * p)) + 1)
                tuval = Image.new("RGB", (W, H)); dx = int(W * p)
                tuval.paste(once.filter(bul), (-dx, 0)); tuval.paste(kare.convert("RGB").filter(bul), (W - dx, 0))
                kare = tuval.convert("RGBA")
            elif gecis != "kesme":                         # yumuşak geçiş (çapraz kararma)
                kare = Image.blend(sahne_karesi(i - 1, t - baslar[i - 1]).convert("RGB"), kare.convert("RGB"), p).convert("RGBA")
        if altyazi_acik: altyazi_yaz(kare, t)
        if kanca_serit is not None and i == 0 and t - baslar[0] < KANCA_SN:
            kanca_ciz(kare, t - baslar[0])
        tp = 0 if a.markasiz else kolay_geri((t - KAPAK_SN - 0.4) / 0.5)
        if tp > 0:
            nabiz = 1 + (0.03 * math.sin((t - baslar[son_sahne]) * 6.5) if i == son_sahne else 0)
            tk = tel if nabiz == 1 else v5.telefon_kutusu(nabiz)
            kare.alpha_composite(tk, (int((W - tk.width) / 2), int(H - 290 + (1 - tp) * 260)))
        if qr_kart is not None and i == son_sahne and t - baslar[i] > 0.6:
            qa = min(1.0, (t - baslar[i] - 0.6) / 0.4)
            qk = qr_kart if qa >= 0.99 else Image.fromarray((np.asarray(qr_kart) * np.array([1, 1, 1, qa])).astype(np.uint8))
            kare.alpha_composite(qk, (W - qk.width - 56, 150))           # sağ üst: logo/yazı/telefonla çakışmaz
        ff.stdin.write(kare.convert("RGB").tobytes())
    ff.stdin.close(); ff.wait()
    if ff.returncode: sys.exit("ffmpeg video hatası")
    calistir(["ffmpeg", "-y", "-loglevel", "error", "-i", os.path.join(tmp, "video.mp4"), "-i", ses_cikis,
              "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", a.cikis])
    son_isler.dongu(a.cikis)                                        # son kare ilk kareye yumuşak geçer (Reels döngüsü)
    son_isler.dikey_45(a.cikis, os.path.splitext(a.cikis)[0] + "-45.mp4")   # Instagram akışı için 4:5 sürüm
    if a.yatay or job.get("yatay"):
        # YATAY SÜRÜM (YouTube, sahibinden, web): aynı video 16:9'da ortada, arkası kendisinin bulanık geniş hali.
        # Yeniden çizim yok (dakikalar değil saniyeler); dikey kurgu birebir korunur.
        yatay = os.path.splitext(a.cikis)[0] + "-yatay.mp4"
        calistir(["ffmpeg", "-y", "-loglevel", "error", "-i", a.cikis, "-filter_complex",
                  "[0:v]split=2[a][b];[a]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,boxblur=40:2,eq=brightness=-0.12:saturation=1.1[bg];"
                  "[b]scale=-2:1080[fg];[bg][fg]overlay=(W-w)/2:0,format=yuv420p[v]",
                  "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast" if a.hizli else "medium", "-crf", "21",
                  "-c:a", "copy", "-movflags", "+faststart", yatay])
        print("yatay sürüm:", yatay)
    # rapor: render süresi + kullanılan yazılım/model sürümleri (her video için kayıt)
    def surum(paket):
        try:
            from importlib.metadata import version; return version(paket)
        except Exception: return None
    rapor = {"tamam": True, "cikis": a.cikis, "kapak": kapak_yolu, "sure_sn": round(toplam, 1), "sablon": "v6",
             "render_sn": round(_time.time() - t_basla, 1), "derinlik": bool(derinlikler),
             "surumler": {p: surum(p) for p in ("torch", "open_clip_torch", "faster-whisper", "transformers", "opencv-python-headless", "Pillow")},
             "modeller": {"esrgan": "RealESRGAN_x4plus / realesr-general-x4v3", "clip": "ViT-B-32 laion2b_s34b_b79k",
                          "estetik": "sa_0_4_vit_b_32_linear", "derinlik": os.environ.get("DERINLIK_MODEL", "depth-anything/Depth-Anything-V2-Small-hf"),
                          "whisper": os.environ.get("WHISPER_MODEL", "small")},
             "sahneler": [{"tip": s["tip"], "sure": round(s["_sure"], 2)} for s in sahneler]}
    json.dump(rapor, open(os.path.splitext(a.cikis)[0] + "-rapor.json", "w"), ensure_ascii=False, indent=1)
    if not os.environ.get("VIDEO_GECICI_TUT"):  # geçici dosyaları temizle (harita önbelleği HARITA_KLASOR ise dokunulmaz)
        import shutil; shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps(rapor, ensure_ascii=False))


if __name__ == "__main__":
    main()
