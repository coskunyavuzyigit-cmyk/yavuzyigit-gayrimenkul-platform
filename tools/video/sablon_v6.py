#!/usr/bin/env python3
"""YAVUZYİĞİT ilan videosu — Şablon v6 ("Yapay Zekâ Yönetmen" planıyla, 1080x1920).

Akış (her ilan için aynı):
  1. Plan (n8n "Video Yönetmen"): sahneler, fotoğraf seçimi ve iyileştirme işlemleri, drone bölümü
  2. Sesler (Manus, sahne başına bir mp3) -> sahne süreleri sesten hesaplanır (tam senkron)
  3. Harita açılışı: MapLibre + Esri uydu (Real-ESRGAN netleştirilmiş yakın karolar) + AWS yükselti,
     kırmızı parsel sınırı (harita/render.mjs)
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
BURADA = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, BURADA)
from PIL import Image, ImageDraw, ImageFilter, ImageOps
import sablon_v4 as v4
import sablon_v5 as v5
import foto as foto_mod
import kapak as kapak_mod
from harita3d import canli_filtre

W, H, FPS = v4.W, v4.H, v4.FPS
kolay, kolay_geri, font = v4.kolay, v4.kolay_geri, v4.font
BEYAZ, SARI = (255, 255, 255), (255, 232, 0)
GECIS, PAY, HARITA_MIN = 0.30, 0.30, 6.0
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


def foto_hazirla_v6(yol, islenmis=False, merkez_x=None):
    """Ken Burns için 1.22x kadraj; dikey kırpmada ölçülen odak noktasını ortalar.
    İyileştirilmiş fotoğrafa ikinci kez renk filtresi uygulanmaz (aşırı doygunluk olmasın)."""
    im = ImageOps.exif_transpose(Image.open(yol)).convert("RGB")
    bw, bh = int(W * 1.22), int(H * 1.22)
    odak = merkez_x if merkez_x is not None else foto_mod.analiz(im)["olcum"]["odak_x"]
    im = ImageOps.fit(im, (bw, bh), Image.LANCZOS, centering=(odak, 0.5))
    return im if islenmis else canli_filtre(im)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--is", dest="is_", required=True); ap.add_argument("--cikis", required=True)
    ap.add_argument("--muzik", default=os.path.join(BURADA, "muzik.mp3"))
    ap.add_argument("--hizli", action="store_true")
    a = ap.parse_args()
    job = json.load(open(a.is_, encoding="utf-8"))
    tmp = tempfile.mkdtemp(prefix="v6_")
    ilan = job.get("ilan", {})
    sahneler = job["sahneler"]

    # --- 1) sesler ve süreler ---
    for i, s in enumerate(sahneler):
        s["_ses"] = v4.indir(s["ses"], os.path.join(tmp, f"s{i}.mp3"))
        s["_sure"] = v4.sure(s["_ses"]) + PAY
        if s["tip"] == "harita": s["_sure"] = max(s["_sure"], HARITA_MIN)
        if s["tip"] == "kapanis": s["_sure"] = max(s["_sure"], 5.5)
    sorunlu = []
    for s in sahneler:
        kelime = len(s["soz"].split()); b, e = v4.konusma_araligi(s["_ses"])
        if kelime >= 4 and (e - b) < kelime * 0.30 * 0.55:
            sorunlu.append(f"{s['tip']}: {e - b:.1f} sn konuşma, {kelime} kelime")
    if sorunlu and not os.environ.get("SES_KONTROLU_KAPALI"):
        print("SES EKSİK, video üretilmedi:\n  " + "\n  ".join(sorunlu)); sys.exit(3)

    baslar, t = [], KAPAK_SN
    for i, s in enumerate(sahneler):
        baslar.append(t); t += s["_sure"] - (GECIS if i < len(sahneler) - 1 else 0)
    toplam = t

    # --- 2) fotoğraflar: indir + plan işlemleri ---
    onb = {}
    def hazir_foto(url, islemler, merkez_x=None):
        anahtar = (url, tuple(islemler or []))
        if anahtar in onb: return onb[anahtar]
        ham = v4.indir(url, os.path.join(tmp, f"f{len(onb)}.jpg"))
        islem = [x for x in (islemler or []) if x in ("netlestir", "buyut", "gurultu", "aydinlat", "karart", "kontrast", "beyaz_dengesi", "canli")]
        if islemler is not None and not ({"buyut", "netlestir"} & set(islem)) and min(Image.open(ham).size) < 1700:
            islem = ["buyut"] + islem      # dikey kırpmada bulanık kalmasın: Real-ESRGAN ile büyüt
        yol = ham
        if islem:
            # iyileştirme kararını ölçerek ver: önerilen tam işlem / hafif işlem / sadece büyütme -> en iyi puanlı kalır
            ham_im = Image.open(ham)
            buyutme = [x for x in islem if x in ("buyut", "netlestir", "gurultu")]
            taban = foto_mod.uygula(ham_im, buyutme) if buyutme else ham_im      # Real-ESRGAN bir kez
            ton = [x for x in islem if x not in buyutme]
            hafif_ton = [x for x in ton if x in ("beyaz_dengesi", "aydinlat", "karart")]
            secenek = {"tam": foto_mod.uygula(taban, ton + ["son_dokunus"])}
            if hafif_ton != ton: secenek["hafif"] = foto_mod.uygula(taban, hafif_ton + ["son_dokunus"])
            secenek["sadece_buyutme" if buyutme else "orijinal"] = foto_mod.uygula(taban, [])
            try:
                import gorsel_zeka
                kazanan, puanlar = gorsel_zeka.en_iyi_secenek(secenek)
            except Exception as e:
                kazanan, puanlar = "tam", {"hata": str(e)}
            print("fotoğraf iyileştirme:", os.path.basename(url), islem, "->", kazanan, puanlar)
            yol = os.path.join(tmp, f"e{len(onb)}.jpg")
            secenek[kazanan].save(yol, quality=93)
        onb[anahtar] = foto_hazirla_v6(yol, islenmis=bool(islem), merkez_x=merkez_x)
        return onb[anahtar]
    for s in sahneler:
        if s.get("foto"): s["_im"] = hazir_foto(s["foto"], s.get("islemler"), (s.get("yerlesim") or {}).get("kirpma_merkez_x"))
    galeri = [hazir_foto(u, None) for u in (job.get("galeri") or [])[:6]]
    if not galeri: galeri = [s["_im"] for s in sahneler if s.get("_im") is not None][:6]
    # kapak (zorunlu kural): en estetik gerçek fotoğraf üstüne il/ilçe, mahalle, m², fiyat
    kapak_kaynak = v4.indir(job["kapak_foto"], os.path.join(tmp, "kapak_kaynak.jpg")) if job.get("kapak_foto") else None
    kapak_im = kapak_mod.kapak_yap(Image.open(kapak_kaynak) if kapak_kaynak else galeri[0], ilan.get("city") or "Sakarya",
                                   ilan.get("region"), ilan.get("neighborhood"), ilan.get("area_m2"), ilan.get("price"), ilan.get("category") or "arsa")
    kapak_yolu = os.path.splitext(a.cikis)[0] + "-kapak.jpg"
    kapak_im.save(kapak_yolu, quality=92)
    kapak_rgba = kapak_im.convert("RGBA")

    # --- 3) harita açılışı ---
    harita_kareleri, harita_konum = [], []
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
        kd = os.environ.get("HARITA_KLASOR") or os.path.join(tmp, "harita")
        if not os.path.exists(os.path.join(kd, "konum.json")):
          calistir(["node", os.path.join(hk, "render.mjs"), os.path.join(tmp, "parsel.geojson"), kd,
                  f"{hs['_sure']:.2f}", str(FPS)] + net_arg)
        harita_kareleri = sorted(glob.glob(os.path.join(kd, "k*.png")))
        harita_konum = json.load(open(os.path.join(kd, "konum.json")))["konumlar"]

    # --- 4) drone bölümü (kareler bellekte değil, ffmpeg ile önceden 1080x1920'e) ---
    drone_kareleri = []
    ds = next((s for s in sahneler if s["tip"] == "drone"), None)
    if ds is not None and job.get("drone"):
        dj = job["drone"]; vy = v4.indir(dj["video"], os.path.join(tmp, "drone_kaynak.mp4"))
        bas, bit = float(dj.get("baslangic_sn", 0)), float(dj.get("bitis_sn", 0))
        kaynak_sure = max(0.5, bit - bas); hiz = min(1.0, kaynak_sure / ds["_sure"])   # gerekirse yavaşlat
        dd = os.path.join(tmp, "drone"); os.makedirs(dd)
        calistir(["ffmpeg", "-v", "error", "-y", "-ss", str(bas), "-t", str(kaynak_sure), "-i", vy, "-vf",
                  f"setpts=PTS/{hiz:.4f},fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},"
                  "eq=saturation=1.25:contrast=1.06:brightness=0.02,unsharp=5:5:0.6",
                  "-frames:v", str(int(ds["_sure"] * FPS) + 2), os.path.join(dd, "d%04d.jpg")])
        drone_kareleri = sorted(glob.glob(os.path.join(dd, "d*.jpg")))
    elif ds is not None:
        ds["tip"] = "foto"   # drone videosu yoksa fotoğrafla devam

    # --- 5) ses karışımı ---
    ses_cikis = os.path.join(tmp, "ses.m4a"); girdi, filtre = [], []
    for i, s in enumerate(sahneler):
        girdi += ["-i", s["_ses"]]; ms = int((baslar[i] + 0.08) * 1000)
        filtre.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms}[a{i}]")
    filtre.append("".join(f"[a{i}]" for i in range(len(sahneler))) + f"amix=inputs={len(sahneler)}:normalize=0,apad,atrim=0:{toplam:.2f}[ses]")
    son = "[ses]"
    if a.muzik and os.path.exists(a.muzik):
        mi = len(sahneler); girdi += ["-stream_loop", "-1", "-i", a.muzik]
        filtre.append(f"[{mi}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.16,atrim=0:{toplam:.2f},afade=t=out:st={max(0, toplam - 1.5):.2f}:d=1.5[m]")
        filtre.append("[ses]asplit=2[sx][sk];[m][sk]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[md];[sx][md]amix=inputs=2:normalize=0[son]")
        son = "[son]"
    calistir(["ffmpeg", "-y", "-loglevel", "error", *girdi, "-filter_complex", ";".join(filtre), "-map", son, "-c:a", "aac", "-b:a", "192k", ses_cikis])

    logo = v5.logo_rozeti(300)                      # kapanışta büyük logo
    kose_logo = v5.logo_rozeti(150)                 # sahnelerde küçük köşe logosu (görüntüyü örtmesin)
    tel = v5.telefon_kutusu(); vin = v4.vinyet(); ust_g = v4.gradyan(380, False, 120)
    karartma = Image.new("RGBA", (W, H), (6, 12, 24, 120))
    f_yer, f_m2, f_kaynak = font("BlackItalic", 64), font("BlackItalic", 120), font("Bold", 24)
    yer = (hs.get("yer") if hs else "") or (f"{ilan.get('region')} / {ilan.get('neighborhood')}" if ilan.get('neighborhood') else "")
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

    y0_baslik = [int(H * 0.30)]
    def sahne_karesi(i, yt):
        s = sahneler[i]
        bas_b, not_b = bantlar(s, yt)
        s["_not_y"] = BANT_Y[not_b] if s.get("baslik") else BANT_Y[bas_b]
        kare = _sahne_karesi(i, yt)
        if s.get("baslik") and s["tip"] != "kapanis":
            y0_baslik[0] = BANT_Y[bas_b] if s["tip"] != "harita" else (int(H * 0.30) if bas_b == "ust" else int(H * 0.66))
            baslik_yaz(kare, s["baslik"], yt)
        if s["tip"] != "kapanis" and kose_logo is not None:   # küçük logo: ilgisi en az olan üst köşe
            sol = (s.get("yerlesim") or {}).get("logo_kosesi", "sol") == "sol"
            kare.alpha_composite(kose_logo, (-40 if sol else W - kose_logo.width + 40, -40))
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
            ImageDraw.Draw(kat).text((W - 30, H - 30), "Uydu: © Esri • Yükselti: AWS Terrain • Parsel: TKGM", font=f_kaynak, fill=(255, 255, 255, 170), anchor="rs")
            kare.alpha_composite(kat)
            return kare
        if tip == "drone" and drone_kareleri:
            k = min(len(drone_kareleri) - 1, int(yt * FPS))
            kare = Image.open(drone_kareleri[k]).convert("RGBA")
            kare.alpha_composite(ust_g); not_yaz(kare, s.get("not"), yt, s.get("_not_y"))
            return kare
        if tip == "kapanis":
            adim = 2.6; n = int(yt // adim); f = (yt % adim) / adim
            a_ = v4.ken_burns(galeri[n % len(galeri)], (yt % adim) + adim * 0.1, adim * 1.2, n % 4).convert("RGBA")
            if f > 0.85 and len(galeri) > 1:
                b_ = v4.ken_burns(galeri[(n + 1) % len(galeri)], 0.0, adim * 1.2, (n + 1) % 4).convert("RGBA")
                a_ = Image.blend(a_, b_, (f - 0.85) / 0.15)
            a_.alpha_composite(karartma); a_.alpha_composite(vin); v5.kapanis(a_, yt, logo)
            return a_
        im = s.get("_im") or galeri[i % len(galeri)]
        kare = v4.ken_burns(im, yt, s["_sure"], [0, 2, 1, 3, 0][i % 5]).convert("RGBA")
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
            deniz = kisa_deniz(s.get("deniz") or "") or kisa_deniz(ilan.get("sea_distance") if "deniz" in s["soz"].lower() else "")
            if imar or deniz:
                v5.notlar(kare, {"tip": "detay", "imar": imar, "deniz": deniz}, yt, (W / 2, H * 0.55), "")
            else:
                not_yaz(kare, s.get("not"), yt, s.get("_not_y"))
        elif tip == "fiyat":
            v5.notlar(kare, {"tip": "fiyat", "ekran": s.get("fiyat") or ""}, yt, (W / 2, H * 0.55), "")
        return kare

    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                           "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast" if a.hizli else "medium",
                           "-crf", "23" if a.hizli else "19", "-pix_fmt", "yuv420p", os.path.join(tmp, "video.mp4")], stdin=subprocess.PIPE)
    son_sahne = len(sahneler) - 1
    for k in range(int(math.ceil(toplam * FPS))):
        t = k / FPS
        if t < KAPAK_SN:
            ff.stdin.write(kapak_im.tobytes()); continue
        i = max(j for j in range(len(sahneler)) if baslar[j] <= t + 1e-6)
        kare = sahne_karesi(i, t - baslar[i])
        if i == 0 and t - baslar[0] < GECIS:
            kare = Image.blend(kapak_rgba.convert("RGB"), kare.convert("RGB"), kolay((t - baslar[0]) / GECIS)).convert("RGBA")
        if i > 0 and t - baslar[i] < GECIS:
            p = kolay((t - baslar[i]) / GECIS)
            kare = Image.blend(sahne_karesi(i - 1, t - baslar[i - 1]).convert("RGB"), kare.convert("RGB"), p).convert("RGBA")
        tp = kolay_geri((t - KAPAK_SN - 0.4) / 0.5)
        if tp > 0:
            nabiz = 1 + (0.03 * math.sin((t - baslar[son_sahne]) * 6.5) if i == son_sahne else 0)
            tk = tel if nabiz == 1 else v5.telefon_kutusu(nabiz)
            kare.alpha_composite(tk, (int((W - tk.width) / 2), int(H - 290 + (1 - tp) * 260)))
        ff.stdin.write(kare.convert("RGB").tobytes())
    ff.stdin.close(); ff.wait()
    if ff.returncode: sys.exit("ffmpeg video hatası")
    calistir(["ffmpeg", "-y", "-loglevel", "error", "-i", os.path.join(tmp, "video.mp4"), "-i", ses_cikis,
              "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", a.cikis])
    print(json.dumps({"tamam": True, "cikis": a.cikis, "kapak": kapak_yolu, "sure_sn": round(toplam, 1), "sablon": "v6",
                      "sahneler": [{"tip": s["tip"], "sure": round(s["_sure"], 2)} for s in sahneler]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
