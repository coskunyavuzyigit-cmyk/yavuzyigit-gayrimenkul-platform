#!/usr/bin/env python3
"""360° sanal turdan dikey Reels (1080x1920) — yapay zekâsız, ücretsiz; ses YALNIZ Manus arşivinden.

Kurgu (emlak Reels'inde iyi çalışan kalıp):
  0) KANCA (ilk ~2,5 sn): en iyi oda (salon önce) + kanca cümlesi + fiyat/m² şeridi
  1) ODALAR: her oda 3,5–5 sn; kamera panoramada yavaş döner (≈15–20°/sn) ve hafifçe yaklaşır; sol üstte oda adı;
     o odanın kayıtlı cümlesi ("Geniş ve aydınlık salon." …)
  2) GEÇİŞ: "kapıdan girer gibi" ileri yaklaşma + çapraz geçiş (0,5 sn)
  3) FİYAT: son odada fiyat kartı + "Satış fiyatı / Fiyatı …" cümlesi
  4) KAPANIŞ: logo, QR (ilan), telefon, "yoruma EV yazın" cümlesi
Kelime kelime altyazı, müzik (konuşmada kısılır), -14 LUFS, döngü sonu ve 4:5 sürüm (son_isler).
Panorama dikey bandı darsa (telefon ana kamerası) görüş açısı banda göre daraltılır: siyah/uydurma alan görünmez.

Kullanım: python tur_video.py is.json cikis.mp4
  is.json: {"ilan": {...ilan satırı...}, "odalar": [{"ad": "Salon", "panorama": "salon.jpg", "pano_data": {...},
            "baslangic_yaw": 0}], "muzik": "muzik.mp3" (isteğe bağlı)}
"""
import json, math, os, subprocess, sys, tempfile

import cv2
import numpy as np
from PIL import Image, ImageDraw

T = os.path.dirname(os.path.abspath(__file__)); VID = os.path.join(os.path.dirname(T), "video")
sys.path.insert(0, T); sys.path.insert(0, VID)
import tur_motor as tm  # noqa: E402
import sablon_v4 as v4, sablon_v5 as v5  # noqa: E402
import cumle_bankasi as cb, kalip_plan as kp, ses_manus, ses_isle, son_isler  # noqa: E402

W, H, FPS = 1080, 1920, 30
GECIS = 0.5
ODA_ESLE = [("salon", "salon"), ("oturma", "salon"), ("mutfak", "mutfak"), ("yatak", "yatak odası"), ("çocuk", "yatak odası"),
            ("ebeveyn", "yatak odası"), ("banyo", "banyo"), ("wc", "banyo"), ("balkon", "balkon"), ("teras", "teras"), ("bahçe", "bahçe")]
SIRA = ["salon", "mutfak", "yatak odası", "banyo", "balkon", "teras", "bahçe"]


def kolay(x): x = min(1.0, max(0.0, x)); return x * x * (3 - 2 * x)


def oda_turu(ad):
    a = ad.lower()
    return next((t for k, t in ODA_ESLE if k in a), None)


def ses_yolu(soz):
    p = os.path.join(VID, "ses_arsiv", ses_manus.anahtar(soz) + ".mp3")
    return p if os.path.exists(p) else None


def sure(p):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p],
                                capture_output=True, text=True).stdout.strip() or 0)


def tam_eq(yol, pano_data):
    """Bant panoramayı tam 2:1 tuvale yerleştirir; dikey kapsamayı (derece) döndürür."""
    bant = cv2.cvtColor(cv2.imread(yol), cv2.COLOR_BGR2RGB)
    if not pano_data:
        return bant, 180.0, 0.0
    Wf, Hf = pano_data["fullWidth"], pano_data["fullHeight"]
    s = bant.shape[1] / Wf
    Wf, Hf = bant.shape[1], int(round(Hf * s))
    y0 = int(round(pano_data["croppedY"] * s))
    eq = np.zeros((Hf, Wf, 3), np.uint8); eq[y0:y0 + bant.shape[0]] = bant[: Hf - y0]
    ust = 90 - y0 / Hf * 180; alt = 90 - (y0 + bant.shape[0]) / Hf * 180
    return eq, ust - alt, (ust + alt) / 2                       # dikey kapsama, bandın orta enlemi


def senaryo(is_):
    """Odaları sıraya koyar ve sözleri (yalnız arşivdekiler) belirler."""
    ilan = is_.get("ilan") or {}
    odalar = sorted(is_["odalar"], key=lambda o: SIRA.index(oda_turu(o["ad"])) if oda_turu(o["ad"]) in SIRA else 99)
    oda_soz = dict(kp.ODA_CUMLE)
    kanca = next((c for c in cb.kanca_cumleleri(ilan) if cb.arsivde(c)), None) if ilan else None
    if not kanca and ilan:
        kanca = next((c for c in cb.ilan_cumleleri(ilan) if cb.arsivde(c) and not c.startswith(("Fiyatı", "Denize"))), None)
    fiyat = None
    if ilan:
        tum = cb.ilan_cumleleri(ilan)
        f = next((c for c in tum if c.startswith("Fiyatı")), None)
        fiyat = f if f and cb.arsivde(f) else next((x for c in tum for x in cb.arsiv_karsiligi(c, ilan) if x.startswith("Satış fiyatı")), None)
    sahneler = []
    for i, o in enumerate(odalar):
        t = oda_turu(o["ad"]); soz = oda_soz.get(t) if t else None
        if i == 0 and kanca: soz = kanca                          # kanca ilk odada (en iyi oda)
        sahneler.append({"tip": "oda", "oda": o, "soz": soz if soz and ses_yolu(soz) else None})
    if fiyat and ses_yolu(fiyat):
        sahneler.append({"tip": "fiyat", "oda": odalar[0], "soz": fiyat})
    evli = True
    kapanis = kp.KAPANIS_EV if evli else kp.KAPANIS_ARSA
    sahneler.append({"tip": "kapanis", "oda": odalar[-1], "soz": kapanis if ses_yolu(kapanis) else None})
    return sahneler


def etiket(metin, boy=54):
    f = v4.font("Black", boy)
    d = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    w = int(d.textlength(metin, font=f)) + 56
    im = Image.new("RGBA", (w, boy + 40), (0, 0, 0, 0)); dd = ImageDraw.Draw(im)
    dd.rounded_rectangle([0, 0, w - 1, boy + 39], 26, fill=(0, 0, 0, 150))
    dd.text((28, (boy + 40) // 2), metin, font=f, fill=(255, 255, 255, 255), anchor="lm")
    return im


def fiyat_karti(ilan):
    fy = int(float(ilan.get("price") or 0))
    if not fy: return None
    f1 = v4.font("Black", 92); f2 = v4.font("Bold", 40)
    metin = f"{fy:,}".replace(",", ".") + " TL"
    d = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    w = int(d.textlength(metin, font=f1)) + 90
    im = Image.new("RGBA", (w, 200), (0, 0, 0, 0)); dd = ImageDraw.Draw(im)
    dd.rounded_rectangle([0, 0, w - 1, 199], 36, fill=(250, 204, 21, 245))
    dd.text((w // 2, 60), "SATIŞ FİYATI", font=f2, fill=(20, 28, 40, 255), anchor="mm")
    dd.text((w // 2, 135), metin, font=f1, fill=(20, 28, 40, 255), anchor="mm")
    return im


def main(is_yolu, cikis):
    is_ = json.load(open(is_yolu, encoding="utf-8")); kok = os.path.dirname(os.path.abspath(is_yolu))
    ilan = is_.get("ilan") or {}
    sahneler = senaryo(is_)
    tmp = tempfile.mkdtemp(prefix="turv_")
    # panoramalar
    onb = {}
    for s in sahneler:
        o = s["oda"]; yol = o["panorama"] if os.path.isabs(o["panorama"]) else os.path.join(kok, o["panorama"])
        if yol not in onb: onb[yol] = tam_eq(yol, o.get("pano_data"))
        s["_eq"], s["_vkap"], s["_vorta"] = onb[yol]
    # süreler: sesin süresi + pay; oda en az 3,5 sn
    t = 0.0
    for s in sahneler:
        s["_ses"] = ses_yolu(s["soz"]) if s["soz"] else None
        konus = sure(s["_ses"]) if s["_ses"] else 0
        s["_sure"] = max(3.5 if s["tip"] == "oda" else 3.0, konus + 0.9)
        if s["tip"] == "kapanis": s["_sure"] = max(s["_sure"], 4.5)
        s["_bas"] = t; t += s["_sure"] - (GECIS if s is not sahneler[-1] else 0)
    toplam = t
    print(f"tur videosu: {len(sahneler)} sahne, {toplam:.1f} sn")
    # sabit katmanlar
    logo = v5.logo_rozeti(150); buyuk_logo = v5.logo_rozeti(300); tel = v5.telefon_kutusu(0.86)
    fk = fiyat_karti(ilan)
    qr = son_isler.qr_karti(son_isler.ilan_linki(ilan.get("id")), 230)
    etiketler = {id(s): etiket(s["oda"]["ad"]) for s in sahneler if s["tip"] == "oda"}
    kanca_bant = None
    if ilan.get("price") and ilan.get("area_m2"):
        kanca_bant = etiket(f"{int(float(ilan['area_m2']))} m²  •  " + f"{int(float(ilan['price'])):,}".replace(",", ".") + " TL", 50)
    # kelime kelime altyazı
    import altyazi
    grp = altyazi.gruplar([(s["_ses"], s["_bas"] + 0.25, sure(s["_ses"]), s["soz"]) for s in sahneler if s["_ses"]])
    f_alt = v4.font("Black", 58)

    def kamera(s, yerel, p):
        """Sahnedeki kamera: yaw yavaş döner, görüş açısı hafif daralır; dikey bant dışına taşmaz."""
        o = s["oda"]; y0 = float(o.get("baslangic_yaw", 0))
        vmax = max(20.0, s["_vkap"] * 0.94)                     # dikey görüş açısı sınırı (bant)
        hf_bant = math.degrees(2 * math.atan(math.tan(math.radians(vmax / 2)) * W / H))
        hf = min(62.0, hf_bant)
        sp = min(18.0, 70.0 / max(1.0, s["_sure"]))             # derece/sn
        if s["tip"] == "oda":
            yaw = y0 - sp * s["_sure"] / 2 + sp * yerel
            hf = hf * (1 - 0.06 * kolay(p))
        elif s["tip"] == "fiyat":
            yaw = y0 + 40 + 8 * yerel; hf = hf * 0.92
        else:
            yaw = y0 + 80 + 6 * yerel
        return yaw, s["_vorta"], hf

    KART_HF = 80.0                                               # kart görünümünde yatay görüş açısı (oda geniş görünür)
    def ham_kare(s, yerel):
        p = yerel / max(0.01, s["_sure"])
        yaw, pitch, hf = kamera(s, yerel, p)
        if hf >= 45:                                             # bant yeterince geniş: tam ekran dikey görüntü
            return tm.perspektif(s["_eq"], yaw, pitch, 0, hf, W, H)
        # DAR BANT (telefon ana kamerası): oda 80° genişlikte "kart" olarak ortada, arkası aynı görüntünün bulanık hali
        vmax = max(20.0, s["_vkap"] * 0.94)
        hfk = KART_HF * (hf / max(1e-3, kamera(s, 0, 0)[2]))     # sahnedeki yaklaşma kartta da sürsün
        hk = int(W * math.tan(math.radians(vmax / 2)) / math.tan(math.radians(hfk / 2))) // 2 * 2
        hk = max(360, min(H, hk))
        kart = tm.perspektif(s["_eq"], yaw, pitch, 0, hfk, W, hk)
        arka = cv2.resize(cv2.GaussianBlur(cv2.resize(kart, (W // 6, int(hk / 6))), (0, 0), 6), (W, H))
        arka = (arka.astype(np.float32) * 0.55 + np.array([8, 12, 20]) * 0.45).astype(np.uint8)
        y = int(H * 0.47 - hk / 2)
        arka[y:y + hk] = kart
        return arka

    ses_cikis = os.path.join(tmp, "ses.m4a")
    girdi, filtre, etk = [], [], []
    for i, s in enumerate([x for x in sahneler if x["_ses"]]):
        ms = int((s["_bas"] + 0.25) * 1000); girdi += ["-i", s["_ses"]]
        filtre.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo{ses_isle.temiz()},adelay={ms}|{ms}[a{i}]"); etk.append(f"[a{i}]")
    filtre.append("".join(etk) + f"amix=inputs={len(etk)}:normalize=0,apad,atrim=0:{toplam:.2f}[ses]")
    son = "[ses]"
    muzik = is_.get("muzik") or os.path.join(VID, "muzik.mp3")
    if os.path.exists(muzik):
        mi = len(etk); girdi += ["-stream_loop", "-1", "-i", muzik]
        filtre.append(f"[{mi}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.16,atrim=0:{toplam:.2f},afade=t=out:st={max(0, toplam - 1.5):.2f}:d=1.5[m]")
        filtre.append("[ses]asplit=2[sx][sk];[m][sk]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[md];[sx][md]amix=inputs=2:normalize=0[son]")
        son = "[son]"
    filtre.append(f"{son}{ses_isle.SON},aresample=44100[sonl]")
    subprocess.run(["ffmpeg", "-y", "-v", "error", *girdi, "-filter_complex", ";".join(filtre), "-map", "[sonl]", "-c:a", "aac", "-b:a", "192k", ses_cikis], check=True)

    vid = os.path.join(tmp, "v.mp4")
    ff = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", vid], stdin=subprocess.PIPE)
    n = int(math.ceil(toplam * FPS))
    for k in range(n):
        tt = k / FPS
        i = max(j for j, s in enumerate(sahneler) if s["_bas"] <= tt + 1e-6)
        s = sahneler[i]; yerel = tt - s["_bas"]
        kare = ham_kare(s, yerel)
        if i + 1 < len(sahneler) and tt > sahneler[i + 1]["_bas"] - 1e-6:
            pass
        # geçiş: sonraki sahne başlamışsa (örtüşme) — "kapıdan girme": önceki ileri yaklaşır, yenisi belirir
        if i > 0 and yerel < GECIS:
            onceki = sahneler[i - 1]; py = tt - onceki["_bas"]
            q = kolay(yerel / GECIS)
            yaw, pitch, hf = kamera(onceki, py, 1.0)
            ileri = tm.perspektif(onceki["_eq"], yaw, pitch, 0, hf * (1 - 0.35 * q), W, H)
            kare = cv2.addWeighted(ileri, 1 - q, kare, q, 0)
        im = Image.fromarray(kare).convert("RGBA")
        # katmanlar
        if s["tip"] == "oda":
            e = etiketler[id(s)]; a = kolay((yerel - 0.2) / 0.4)
            if a > 0: im.alpha_composite(e if a >= 0.99 else Image.fromarray((np.asarray(e) * [1, 1, 1, a]).astype(np.uint8)), (50, 230))
        if i == 0 and kanca_bant is not None and yerel < 3.0:
            im.alpha_composite(kanca_bant, ((W - kanca_bant.width) // 2, 340))
        if s["tip"] == "fiyat" and fk is not None:
            a = kolay((yerel - 0.15) / 0.4); y = int(H * 0.40 + (1 - a) * 60)
            if a > 0: im.alpha_composite(fk, ((W - fk.width) // 2, y))
        if s["tip"] == "kapanis":
            kar = Image.new("RGBA", (W, H), (6, 12, 24, int(140 * kolay(yerel / 0.5)))); im.alpha_composite(kar)
            if yerel > 0.3: im.alpha_composite(buyuk_logo, ((W - buyuk_logo.width) // 2, int(H * 0.30)))
            if qr is not None and yerel > 0.6: im.alpha_composite(qr, (W - qr.width - 56, 150))
        else:
            im.alpha_composite(logo, (W - logo.width + 40, -40))
        g_ = next((x for x in grp if x[0] <= tt < x[1]), None)
        if g_:
            kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
            metin = " ".join(w for w, _ in g_[2]); ym = int(H * 0.74)
            x0, y0, x1, y1 = d.textbbox((W // 2, ym), metin, font=f_alt, anchor="mm")
            d.rounded_rectangle([x0 - 26, y0 - 16, x1 + 26, y1 + 18], 22, fill=(0, 0, 0, 150))
            x = x0; bos = d.textlength(" ", font=f_alt)
            for j, (w_, tb) in enumerate(g_[2]):
                sn = g_[2][j + 1][1] if j + 1 < len(g_[2]) else g_[1]
                d.text((x, ym), w_, font=f_alt, fill=(255, 214, 0, 255) if tb <= tt < sn else (255, 255, 255, 255), anchor="lm")
                x += d.textlength(w_, font=f_alt) + bos
            im.alpha_composite(kat)
        im.alpha_composite(tel, ((W - tel.width) // 2, H - tel.height - 110))
        ff.stdin.write(im.convert("RGB").tobytes())
    ff.stdin.close(); ff.wait()
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", vid, "-i", ses_cikis, "-c:v", "copy", "-c:a", "copy", "-shortest",
                    "-movflags", "+faststart", cikis], check=True)
    son_isler.dongu(cikis)
    son_isler.dikey_45(cikis, os.path.splitext(cikis)[0] + "-45.mp4")
    print("hazır:", cikis, f"{sure(cikis):.1f} sn")


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
