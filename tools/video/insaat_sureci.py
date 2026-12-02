#!/usr/bin/env python3
"""İnşaat süreci videosu (anahtar teslim ilanlar): boş arsa → 6 aşamada ev → anahtar teslim.

Gerçek arsa fotoğrafı (tercihen drone) başlangıç karesidir. Aşama görselleri yapay zekâ ile AYNI kamera açısında
üretilir (Replicate, flux-kontext; Drone Stüdyo ile aynı servis), geçişler ve yazılar burada ücretsiz yapılır
(Pillow + ffmpeg). Her aşama kampanyadaki bir taksite karşılık gelir: "1. AŞAMA · 1. TAKSİT" ... "ANAHTAR TESLİM".

Üretim sırası GERİYE doğrudur: önce bitmiş ev arsaya yerleştirilir (ev projesi görseli verildiyse ona benzer),
sonra her aşama bir sonrakinden "geri alınarak" üretilir. Böylece evin yeri, boyu ve yönü bütün aşamalarda aynı kalır.

Üretilen görseller <cikis>/asamalar/ klasörüne kaydedilir; yeniden çalıştırmada var olan görsel için ÜCRET ÖDENMEZ.
Beğenilmeyen aşamayı silip yeniden çalıştırmak yeterli (yalnız o aşama yeniden üretilir).
Video yanıltıcı olmasın diye her karede "Temsilî canlandırmadır" yazar.

Kullanım:
  REPLICATE_API_TOKEN=... python insaat_sureci.py --arsa arsa.jpg --cikis is/ [--ev ev_projesi.jpg]
      [--ev-tarifi "2 katlı, kiremit çatılı, beyaz cepheli müstakil ev"] [--konum "Kocaali / Alandere"]
      [--kadraj kirp|tam] [--muzik muzik.mp3] [--kuru]
Seslendirme: girdi.json "sesler" listesi, Manus ses arşivindeki (ses_arsiv/) hazır cümlelerle; kapanış sığmazsa uzar.
  --kuru    : hiçbir ücretli çağrı yapmaz; kaç görsel üretileceğini yazar.
Çıktı: <cikis>/insaat-sureci.mp4, <cikis>/insaat-sureci-kapak.jpg, <cikis>/asamalar/asama_0..6.jpg
İş klasörüyle: python insaat_sureci.py --is insaat_kuyruk/<ad>   (girdi.json + asamalar/; hazır asama_6 varsa ev üretilmez)
Ortam: REPLICATE_API_TOKEN (zorunlu, görsel üretilecekse), INSAAT_MODEL (varsayılan flux-kontext-pro),
       INSAAT_COKLU_MODEL (ev projesi görseliyle: flux-kontext-apps/multi-image-kontext-pro).
"""
import argparse, base64, io, json, math, os, subprocess, sys, time, urllib.request

from PIL import Image, ImageDraw, ImageFilter, ImageOps

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import sablon_v5 as v5  # noqa: E402  (logo, telefon kutusu, yazı tipleri: diğer videolarla aynı görsel dil)

W, H, FPS = 1080, 1920, 30
ALTIN = (212, 175, 55)
BEYAZ = (255, 255, 255)
log = lambda *a: print(time.strftime("%H:%M:%S"), *a, flush=True)

ORTAK = ("Keep the exact same camera position, angle, framing, lighting, terrain, trees, roads and surroundings. "
         "The house stays at exactly the same position, size and orientation. Photorealistic aerial drone photograph, "
         "no text, no labels, no watermark.")

# (dosya no, ekran başlığı, alt yazı, bir SONRAKİ aşamadan bu aşamayı üreten talimat)
ASAMALAR = [
    (1, "1. AŞAMA · 1. TAKSİT", "Hafriyat ve temel",
     "Show this same plot at the foundation stage: remove the whole building. At exactly the footprint of the house there is "
     "a freshly poured reinforced concrete foundation slab with protruding steel rebar, formwork edges, a small excavator and "
     "a few workers. Bare soil around it."),
    (2, "2. AŞAMA · 2. TAKSİT", "Betonarme karkas",
     "Show the same house at the structural frame stage: remove all walls, windows, roof and paint. Only the grey reinforced "
     "concrete skeleton remains: columns, beams and floor slabs of every storey, rebar sticking out on top, timber formwork "
     "and props. Construction site soil around."),
    (3, "3. AŞAMA · 3. TAKSİT", "Duvarlar örüldü",
     "Show the same house at an earlier stage: remove the roof completely (flat concrete top slab visible), the walls are "
     "unplastered red clay brick between the grey concrete columns and beams, empty window and door openings, no glass, "
     "metal scaffolding on one side. Construction site soil around."),
    (4, "4. AŞAMA · 4. TAKSİT", "Çatı kapandı",
     "Show the same house at an earlier stage: keep the finished roof, but the walls are unplastered red clay brick with "
     "grey concrete columns, empty window openings without frames or glass, metal scaffolding around the facade, "
     "construction site soil around, no garden."),
    (5, "5. AŞAMA · 5. TAKSİT", "Doğrama, sıva, cephe",
     "Show the same house at an earlier stage: windows and doors are installed, the facade is plastered but not yet painted "
     "(plain grey plaster), some scaffolding still on one side, no landscaping, bare levelled soil around, a few building "
     "material pallets."),
]
BITMIS = (6, "ANAHTAR TESLİM", "Eviniz oturuma hazır")


# ---------------------------------------------------------------- yapay zekâ (Replicate)
def _data_url(im, en_fazla=1600):
    im = im.convert("RGB"); im.thumbnail((en_fazla, en_fazla), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


def _istek(yol, veri=None, token=""):
    req = urllib.request.Request(yol, data=json.dumps(veri).encode() if veri is not None else None,
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                                          "Prefer": "wait=60"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def uret(model, girdi, token):
    """Replicate tahmini başlatır, bitene kadar bekler, görseli döndürür."""
    j = _istek(f"https://api.replicate.com/v1/models/{model}/predictions", {"input": girdi}, token)
    bas = time.time()
    while j.get("status") not in ("succeeded", "failed", "canceled"):
        if time.time() - bas > 600: raise RuntimeError("Model 10 dakikada yanıt vermedi")
        time.sleep(3); j = _istek(f"https://api.replicate.com/v1/predictions/{j['id']}", token=token)
    if j["status"] != "succeeded": raise RuntimeError(f"Model hatası: {j.get('error')}")
    out = j["output"][0] if isinstance(j["output"], list) else j["output"]
    with urllib.request.urlopen(out, timeout=120) as r:
        return Image.open(io.BytesIO(r.read())).convert("RGB")


def bitmis_talimat(ev_tarifi, ev_gorseli_var):
    ev = ("the house shown in the second image (same architecture, facade, colours, roof and number of storeys)"
          if ev_gorseli_var else f"a new {ev_tarifi or 'two-storey detached house with a red tiled hip roof and white facade'}")
    return ((f"Using the first image (aerial drone photo of an empty plot) " if ev_gorseli_var else "") +
            f"Build {ev} in the middle of this empty plot of land, realistically scaled to the plot, sitting naturally on "
            "the ground with correct shadows matching the sun direction. Add a neat finished garden: green lawn, a few "
            "young trees, a paved driveway and a low garden wall. " + ORTAK)


def asamalari_hazirla(arsa, klasor, ev_yolu, ev_tarifi, kuru=False):
    """asama_0 (boş arsa) .. asama_6 (bitmiş). Var olan dosyalar yeniden üretilmez."""
    os.makedirs(klasor, exist_ok=True)

    def yol(n):   # elle hazırlanmış .jpg (ör. ilandaki bitmiş ev görseli) varsa o kullanılır
        for uz in ("png", "jpg", "jpeg"):
            p = os.path.join(klasor, f"asama_{n}.{uz}")
            if os.path.exists(p): return p
        return os.path.join(klasor, f"asama_{n}.jpg")   # yeni üretilenler jpg (depoda küçük yer tutsun)
    if not os.path.exists(yol(0)): arsa.save(yol(0), quality=93)
    eksik = [n for n in range(1, 7) if not os.path.exists(yol(n))]
    log(f"Aşama görselleri: {6 - len(eksik)} hazır, {len(eksik)} üretilecek {eksik}")
    if kuru or not eksik: return [yol(n) for n in range(7)], len(eksik)
    token = os.environ.get("REPLICATE_API_TOKEN", "")
    if not token: sys.exit("REPLICATE_API_TOKEN tanımlı değil (aşama görselleri üretilemez). --kuru ile maliyeti görebilirsiniz.")
    tek = os.environ.get("INSAAT_MODEL", "black-forest-labs/flux-kontext-pro")
    coklu = os.environ.get("INSAAT_COKLU_MODEL", "flux-kontext-apps/multi-image-kontext-pro")
    ortak = {"aspect_ratio": "match_input_image", "output_format": "png", "safety_tolerance": 2}
    if not os.path.exists(yol(6)):
        log("6: bitmiş ev arsaya yerleştiriliyor")
        if ev_yolu:
            im = uret(coklu, {**ortak, "prompt": bitmis_talimat(ev_tarifi, True), "input_image_1": _data_url(arsa),
                              "input_image_2": _data_url(Image.open(ev_yolu))}, token)
        else:
            im = uret(tek, {**ortak, "prompt": bitmis_talimat(ev_tarifi, False), "input_image": _data_url(arsa)}, token)
        im.resize(arsa.size, Image.LANCZOS).save(yol(6), quality=93)
    for n, _, ad, talimat in reversed(ASAMALAR):          # 5 → 1: her aşama bir sonrakinden geri alınır
        if os.path.exists(yol(n)): continue
        log(f"{n}: {ad}")
        im = uret(tek, {**ortak, "prompt": talimat + " " + ORTAK, "input_image": _data_url(Image.open(yol(n + 1)))}, token)
        im.resize(arsa.size, Image.LANCZOS).save(yol(n), quality=93)
    return [yol(n) for n in range(7)], len(eksik)


# ---------------------------------------------------------------- kurgu (ücretsiz)
def kolay(x): x = min(max(x, 0.0), 1.0); return x * x * (3 - 2 * x)


def dikey(im, kadraj, odak=(0.5, 0.5)):
    """Fotoğrafı 9:16 tuvale taşır (yakınlaşma payı 1.12). kirp: tam ekran ortadan; tam: görüntünün tamamı + bulanık
    arka plan. Döner: (tuval, odak noktasının tuvaldeki piksel konumu). odak: evin görüntüdeki yeri (0-1)."""
    im = im.convert("RGB"); cw, ch = int(W * 1.12), int(H * 1.12)
    if kadraj == "kirp":
        s = max(cw / im.width, ch / im.height)
        sol, ust = (im.width * s - cw) / 2, (im.height * s - ch) / 2
        return ImageOps.fit(im, (cw, ch), Image.LANCZOS), (odak[0] * im.width * s - sol, odak[1] * im.height * s - ust)
    arka = ImageOps.fit(im, (W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(40))
    arka = Image.blend(arka, Image.new("RGB", (W, H), (0, 0, 0)), 0.35)
    on = im.copy(); on.thumbnail((cw, ch), Image.LANCZOS)
    tuval = arka.resize((cw, ch))
    ox, oy = (cw - on.width) // 2, (ch - on.height) // 2
    tuval.paste(on, (ox, oy))
    return tuval, (ox + odak[0] * on.width, oy + odak[1] * on.height)


def kamera(im, p, odak_px=None, zmax=1.10, zbas=1.0):
    """Bütün video boyunca tek, yavaş yakınlaşma (sabit drone hissi; aşamalar arasında kadraj kaymaz).
    odak_px verildiyse kamera yavaşça o noktaya (evin yerine) doğru kayar ve zmax kadar yaklaşır."""
    q = kolay(p)
    z = zbas + (zmax - zbas) * q
    w, h = im.width / 1.12 / z, im.height / 1.12 / z
    cx, cy = im.width / 2, im.height / 2
    if odak_px:   # baştan yakınsa (zbas > 1) kamera en başından evin üstündedir
        w_ = q if zbas <= 1.0 else 1.0
        cx, cy = cx + (odak_px[0] - cx) * w_, cy + (odak_px[1] - cy) * w_
    x = min(max(cx - w / 2, 0), im.width - w); y = min(max(cy - h / 2, 0), im.height - h)
    return im.resize((W, H), Image.BILINEAR, box=(x, y, x + w, y + h))


def insa_gecisi(a, b, p):
    """Aşağıdan yukarı yumuşak kenarlı 'inşa' silmesi (bina yükseliyormuş gibi) + hafif çapraz geçiş."""
    p = kolay(p)
    maske = Image.linear_gradient("L").resize((W, H))                # üst 0 → alt 255
    esik = int(255 * (1 - p))
    maske = maske.point(lambda v: 255 if v >= esik + 60 else (0 if v < esik - 60 else int((v - esik + 60) * 255 / 120)))
    c = Image.composite(b, a, maske)
    return Image.blend(c, b, p * 0.35)


def rozet(baslik, alt, p):
    """Üstte aşama rozeti: altın kapsül + beyaz alt yazı (soldan kayarak gelir)."""
    f1, f2 = v5.font("ExtraBold", 58), v5.font("Bold", 46)
    d0 = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    w1 = int(d0.textlength(baslik, font=f1)) + 80
    w2 = int(d0.textlength(alt, font=f2)) + 60
    im = Image.new("RGBA", (max(w1, w2) + 40, 230), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    g = Image.new("RGBA", im.size, (0, 0, 0, 0)); ImageDraw.Draw(g).rounded_rectangle([10, 16, w1 + 10, 116], 50, fill=(0, 0, 0, 120))
    im.alpha_composite(g.filter(ImageFilter.GaussianBlur(8)))
    d.rounded_rectangle([4, 4, w1 + 4, 104], 50, fill=ALTIN + (255,))
    d.text((44, 20), baslik, font=f1, fill=(20, 20, 20, 255))
    alt_k = v5.yazi_katmani([alt], f2)
    im.alpha_composite(alt_k, (24, 120))
    a = kolay(p / 0.35)
    im.putalpha(im.getchannel("A").point(lambda v: int(v * a)))
    return im, int((1 - a) * -120)


def ilerleme(kare, n, p):
    """Altta 6 bölmeli ilerleme çubuğu (taksit sayacı)."""
    d = ImageDraw.Draw(kare)
    x0, y0, bw, bh, ara = 90, H - 300, (W - 180 - 5 * 14) / 6, 18, 14
    for i in range(6):
        x = x0 + i * (bw + ara)
        d.rounded_rectangle([x, y0, x + bw, y0 + bh], 9, fill=(255, 255, 255, 90))
        dol = 1.0 if i < n - 1 else (kolay(p / 0.5) if i == n - 1 else 0.0)
        if dol > 0: d.rounded_rectangle([x, y0, x + bw * dol, y0 + bh], 9, fill=ALTIN + (255,))


def ust_yazi(kare, satirlar, p, y=260, boy=78):
    """Ortalanmış başlık satırları (her satır ayrı ortalanır), aşağıdan süzülerek belirir."""
    a = kolay(p / 0.4); f = v5.font("Black", boy)
    for i, satir in enumerate(satirlar):
        k = v5.yazi_katmani([satir], f)
        k.putalpha(k.getchannel("A").point(lambda v: int(v * a)))
        kare.alpha_composite(k, ((W - k.width) // 2, y + int(i * boy * 1.15) + int((1 - a) * 40)))


def ses_suresi(yol):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", yol],
                       capture_output=True, text=True)
    return float(r.stdout.strip() or 0)


def altyazi_gruplari(sesler):
    import altyazi                                         # ortak modül (Whisper kelime zamanları; ALTYAZI=0 kapatır)
    return altyazi.gruplar(sesler)


def altyazi_ciz(kare, t, gruplar, fa):
    """KELİME KELİME ALTYAZI (sablon_v6 ile aynı görünüm): o an söylenen kelime sarı, diğerleri beyaz."""
    g = next((x for x in gruplar if x[0] <= t < x[1]), None)
    if not g: return
    kat = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(kat)
    metin = " ".join(k for k, _ in g[2]); f = fa; boy = 58
    while boy > 36 and d.textlength(metin, font=f) > W - 140:
        boy -= 4; f = v5.font("Black", boy)
    ym = int(H * 0.70)
    x0, y0, x1, y1 = d.textbbox((W // 2, ym), metin, font=f, anchor="mm")
    d.rounded_rectangle([x0 - 26, y0 - 16, x1 + 26, y1 + 18], 22, fill=(0, 0, 0, 150))
    x = x0; bosluk = d.textlength(" ", font=f)
    for i, (k, tb) in enumerate(g[2]):
        sonraki = g[2][i + 1][1] if i + 1 < len(g[2]) else g[1]
        d.text((x, ym), k, font=f, fill=(255, 214, 0, 255) if tb <= t < sonraki else (255, 255, 255, 255), anchor="lm")
        x += d.textlength(k, font=f) + bosluk
    kare.alpha_composite(kat)


def ses_yerlestir(sesler, plan):
    """girdi.json "sesler": [{"soz": "...", "sahne": "acilis" | 1..6 | "kapanis", "gecikme": 0.3}, ...]
    Ses dosyası Manus ses arşivinden (ses_arsiv/, anahtar = söz) ya da "dosya" alanından gelir; yoksa durur
    (bu araç ses üretmez, yanlış/eksik cümle videoya girmesin). Döner: [(dosya, başlangıç sn, süre, söz)]."""
    if not sesler: return []
    import ses_manus
    bas, t = {}, 0.0
    for tip, n, sure in plan:                       # her sahnenin başladığı an (aşama = geçişinin başı)
        k = "acilis" if tip == "acilis" else ("kapanis" if tip == "kapanis" else n)
        bas.setdefault(k, t); t += sure
    out, eksik = [], []
    for x in sesler:
        dosya = x.get("dosya") or os.path.join(V, "ses_arsiv", ses_manus.anahtar(x["soz"]) + ".mp3")
        if not os.path.exists(dosya): eksik.append(x.get("soz") or dosya); continue
        k = x.get("sahne", "acilis"); k = int(k) if str(k).isdigit() else k
        out.append((dosya, bas[k] + float(x.get("gecikme", 0.2)), ses_suresi(dosya), x.get("soz") or ""))
    if eksik: sys.exit("Ses arşivinde olmayan cümle(ler): " + " | ".join(eksik))
    out.sort(key=lambda x: x[1])
    for i in range(1, len(out)):                  # üst üste binen cümle öncekinin bitişinden 0,25 sn sonraya kayar
        d0, b0, s0, _ = out[i - 1]; d1_, b1_, s1_, z1_ = out[i]
        if b1_ < b0 + s0 + 0.25:
            log(f"ses {i + 1} kaydırıldı: {b1_:.1f} → {b0 + s0 + 0.25:.1f} sn (öncekiyle çakışıyordu)")
            out[i] = (d1_, b0 + s0 + 0.25, s1_, z1_)
    for d, b, s_, _ in out: log(f"ses {b:5.1f}-{b + s_:5.1f} sn  {os.path.basename(d)}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--is", dest="is_klasoru", help="iş klasörü (insaat_kuyruk/<ad>): girdi.json + asamalar/ okunur, çıktı da buraya yazılır")
    ap.add_argument("--arsa", help="boş arsanın fotoğrafı (tercihen drone, yukarıdan); --is verildiyse asamalar/asama_0")
    ap.add_argument("--cikis")
    ap.add_argument("--ev", help="ev projesi görseli (3D çizim / cephe / benzer ev fotoğrafı)")
    ap.add_argument("--ev-tarifi", default="", help="ev görseli yoksa: ör. '2 katlı, kiremit çatılı, beyaz cepheli müstakil ev' (İngilizce daha iyi sonuç verir)")
    ap.add_argument("--konum", default="", help="açılışta yazar, ör. 'Kocaali / Alandere'")
    ap.add_argument("--acilis", default="Bu arsaya evinizi yapıyoruz")
    ap.add_argument("--kapanis", default="Önce iş, sonra ödeme")
    ap.add_argument("--kadraj", choices=["kirp", "tam"], default="kirp")
    ap.add_argument("--odak", default="", help="evin görüntüdeki yeri 'x,y' (0-1), ör. '0.46,0.40': kamera oraya yaklaşır")
    ap.add_argument("--yakinlik", type=float, default=0.0, help="videonun sonundaki yakınlaşma (1.10 varsayılan; odak verilince 1.5)")
    ap.add_argument("--yakinlik-bas", dest="yakinlik_bas", type=float, default=1.0, help="videonun başındaki yakınlık (1 = bütün kare)")
    ap.add_argument("--yazisiz", action="store_true", help="aşama rozetleri, taksit çubuğu ve kapanıştaki kampanya cümleleri olmadan")
    ap.add_argument("--altyazisiz", action="store_true", help="seslendirmenin kelime kelime altyazısı olmadan")
    ap.add_argument("--muzik", help="arka plan müziği (mp3/m4a); yoksa sessiz")
    ap.add_argument("--markasiz", action="store_true", help="logo ve telefon olmadan")
    ap.add_argument("--kuru", action="store_true", help="ücretli çağrı yapma, yalnız maliyeti yaz")
    a = ap.parse_args()
    if a.is_klasoru:   # girdi.json: konum, kadraj, acilis, kapanis, ev_tarifi, ev (dosya adı, klasöre göre)
        g = json.load(open(os.path.join(a.is_klasoru, "girdi.json"), encoding="utf-8"))
        a.cikis = a.cikis or a.is_klasoru
        for k in ("konum", "kadraj", "acilis", "kapanis", "ev_tarifi", "odak", "yakinlik", "yakinlik_bas", "yazisiz", "altyazisiz"):
            if g.get(k) and getattr(a, k) == ap.get_default(k): setattr(a, k, g[k])
        if g.get("ev") and not a.ev: a.ev = os.path.join(a.is_klasoru, g["ev"])
        a.sesler = g.get("sesler") or []
        a.ilan_id = g.get("ilan_id") or ""
        if not a.arsa:
            a.arsa = next((os.path.join(a.is_klasoru, "asamalar", f"asama_0.{u}") for u in ("jpg", "png", "jpeg")
                           if os.path.exists(os.path.join(a.is_klasoru, "asamalar", f"asama_0.{u}"))), None)
    if not a.arsa or not a.cikis: ap.error("--arsa ve --cikis (ya da --is) gerekli")
    a.sesler = getattr(a, "sesler", []) or []

    os.makedirs(a.cikis, exist_ok=True)
    arsa = ImageOps.exif_transpose(Image.open(a.arsa)).convert("RGB")
    yollar, eksik = asamalari_hazirla(arsa, os.path.join(a.cikis, "asamalar"), a.ev, a.ev_tarifi, a.kuru)
    if a.kuru:
        log(f"KURU: {eksik} görsel üretilecekti (her biri Replicate'te ayrı ücretlendirilir). Video yapılmadı."); return

    odak = tuple(float(x) for x in str(a.odak).split(",")) if a.odak else (0.5, 0.5)
    zmax = a.yakinlik or (1.5 if a.odak else 1.10)
    hazir = [dikey(Image.open(y), a.kadraj, odak) for y in yollar]
    import numpy as np, renk                                # marka tonu + beyaz dengesi (arsa fotoğrafının kazancı hepsine)
    _k = renk.beyaz_kazanc(np.asarray(hazir[0][0].convert("RGB")))
    hazir = [(renk.pil(k_, kazanc=_k), o_) for k_, o_ in hazir]
    kareler = [k for k, _ in hazir]; odak_px = hazir[0][1] if a.odak else None
    logo = None if a.markasiz else v5.logo_rozeti(150)
    tel = None if a.markasiz else v5.telefon_kutusu(0.78)
    buyuk_logo = None if a.markasiz else v5.logo_rozeti(260)

    # zaman çizelgesi: açılış (boş arsa) → 5 aşama → bitmiş → kapanış
    ACILIS, GECIS, DURUS, BITIS, KAPANIS = 2.2, 0.9, 1.5, 2.4, 2.6
    plan = [("acilis", 0, ACILIS)]
    for i in range(1, 7):
        plan += [("gecis", i, GECIS), ("durus", i, BITIS if i == 6 else DURUS)]
    plan.append(("kapanis", 6, KAPANIS))
    sesler = ses_yerlestir(a.sesler, plan)                     # [(dosya, başlangıç sn, süre)]
    if sesler:
        son = max(b + d for _, b, d, _ in sesler) + 0.6
        bitis = sum(s_ for _, _, s_ in plan)
        if son > bitis:                                        # son cümle sığmıyorsa kapanış uzar
            plan[-1] = ("kapanis", 6, plan[-1][2] + son - bitis)
    toplam = sum(s for _, _, s in plan)
    log(f"Video: {toplam:.1f} sn, {int(toplam * FPS)} kare")

    vid = os.path.join(a.cikis, "insaat-sureci.mp4")
    sessiz = os.path.join(a.cikis, "_sessiz.mp4")
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                           "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "19",
                           "-pix_fmt", "yuv420p", "-movflags", "+faststart", sessiz], stdin=subprocess.PIPE)
    import son_isler                                       # kapanışta ilanın QR kodu (ilan bağlıysa)
    qr_kart = None if a.markasiz else son_isler.qr_karti(son_isler.ilan_linki(getattr(a, "ilan_id", "")))
    gruplar = altyazi_gruplari(sesler) if not getattr(a, "altyazisiz", False) else []
    f_alt = v5.font("Black", 58)
    f_not = v5.font("SemiBold", 30)
    temsili = v5.yazi_katmani(["Temsilî canlandırmadır"], f_not, renk=(235, 235, 235))
    kapak = None
    t_gen = 0.0
    for tip, n, sure in plan:
        for k in range(int(round(sure * FPS))):
            p = k / max(1, sure * FPS - 1)
            g = t_gen / toplam
            if tip == "gecis":
                taban = insa_gecisi(kamera(kareler[n - 1], g, odak_px, zmax, a.yakinlik_bas), kamera(kareler[n], g, odak_px, zmax, a.yakinlik_bas), p)
            else:
                taban = kamera(kareler[n], g, odak_px, zmax, a.yakinlik_bas)
            kare = taban.convert("RGBA")
            ust = Image.new("RGBA", (W, H), (0, 0, 0, 0)); du = ImageDraw.Draw(ust)   # okunurluk için üst/alt gölge
            for yy in range(0, 520, 8): du.rectangle([0, yy, W, yy + 8], fill=(0, 0, 0, int(120 * (1 - yy / 520))))
            for yy in range(0, 520, 8): du.rectangle([0, H - yy - 8, W, H - yy], fill=(0, 0, 0, int(140 * (1 - yy / 520))))
            kare.alpha_composite(ust)

            if tip == "acilis":
                ust_yazi(kare, [a.acilis], p, y=250, boy=70)
                if a.konum: ust_yazi(kare, [a.konum], max(0, p - 0.15), y=350, boy=54)
            elif tip == "kapanis":
                kar = Image.new("RGBA", (W, H), (0, 0, 0, int(110 * kolay(p / 0.4)))); kare.alpha_composite(kar)
                if not a.yazisiz:
                    ust_yazi(kare, ["6 aşamada", "anahtar teslim"], p, y=190, boy=96)
                    ust_yazi(kare, [a.kapanis], max(0, p - 0.2), y=430, boy=62)
                if buyuk_logo is not None and p > 0.25:
                    kare.alpha_composite(buyuk_logo, ((W - buyuk_logo.width) // 2, H - buyuk_logo.height - 230))  # ev ortada açık kalsın
                if qr_kart is not None and p > 0.3:
                    kare.alpha_composite(qr_kart, (W - qr_kart.width - 50, 200))
            elif not a.yazisiz:
                baslik, alt = (BITMIS[1], BITMIS[2]) if n == 6 else (ASAMALAR[n - 1][1], ASAMALAR[n - 1][2])
                rp = p if tip == "durus" else 0.0
                if tip == "durus":
                    r, dy = rozet(baslik, alt, rp)
                    kare.alpha_composite(r, (60, 230 + dy))
                ilerleme(kare, n, rp if tip == "durus" else 0.0) if tip == "durus" else ilerleme(kare, n - 1, 1.0)

            altyazi_ciz(kare, t_gen, gruplar, f_alt)
            if logo is not None and tip != "kapanis": kare.alpha_composite(logo, (W - logo.width + 40, -40))
            if tel is not None: kare.alpha_composite(tel, ((W - tel.width) // 2, H - tel.height - 110))
            kare.alpha_composite(temsili, (W - temsili.width - 30, H - temsili.height - 40))
            rgb = kare.convert("RGB")
            ff.stdin.write(rgb.tobytes())
            if tip == "durus" and n == 6 and kapak is None and p > 0.6: kapak = rgb
            t_gen += 1 / FPS
    ff.stdin.close(); ff.wait()
    if ff.returncode: sys.exit("ffmpeg kodlama hatası")

    if sesler or a.muzik:
        girdi, filtre, etiket = ["-i", sessiz], [], []
        for i, (dosya, bas, _, _) in enumerate(sesler, 1):
            girdi += ["-i", dosya]; ms = int(bas * 1000)
            import ses_isle
            filtre.append(f"[{i}:a]aresample=48000{ses_isle.temiz()},adelay={ms}|{ms}[s{i}]"); etiket.append(f"[s{i}]")
        if etiket:
            filtre.append("".join(etiket) + f"amix=inputs={len(etiket)}:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[ses]")
        if a.muzik:
            m = len(sesler) + 1; girdi += ["-stream_loop", "-1", "-i", a.muzik]
            filtre.append(f"[{m}:a]aresample=48000,volume={'0.12' if etiket else '0.8'},"
                          f"afade=t=out:st={toplam - 1.5:.2f}:d=1.5[muz]")
            filtre.append("[ses][muz]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]" if etiket else "[muz]anull[a]")
        else:
            filtre.append("[ses]anull[a]")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *girdi, "-filter_complex", ";".join(filtre),
                        "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
                        "-t", f"{toplam:.3f}", vid], check=True)
        os.remove(sessiz)
    else:
        os.replace(sessiz, vid)
    (kapak or Image.open(yollar[6]).convert("RGB")).save(os.path.join(a.cikis, "insaat-sureci-kapak.jpg"), quality=90)
    log("Hazır:", vid)


if __name__ == "__main__":
    main()
