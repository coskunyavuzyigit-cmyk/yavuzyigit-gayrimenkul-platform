"""Drone video bölümünü dikey Reels karelerine çevirir (açık kaynak: ffmpeg + OpenCV).

Her bölüm için sırasıyla:
  1. Hazır kurgu videoda yazısız temiz bant kesilir (drone.py "bant").
  2. Sarsıntı giderme: vid.stab (iki geçiş) — yalnız ölçülen sarsıntı varsa.
  3. Ufuk düzeltme: ölçülen eğim 0,8°'den büyükse görüntü döndürülür (kenarlar kırpılarak).
  4. Gürültü giderme (hqdn3d), uyarlamalı keskinlik (cas), doğal canlılık + kontrast (eq).
  5. Ağır çekim (hız < 1): kareler harmanlanarak akıcı yavaşlatma (framerate); drone asla hızlandırılmaz.
  6. Dikey kadraj (Python, kare kare):
       "kirp"   — 9:16 tam ekran, pencere odak_x'e oturur; yörünge/yana harekette pencere hareketi
                  yumuşakça takip eder (sabit kırpma konuyu kaçırmasın).
       "tam"    — görüntünün TAMAMI ortada, arkası aynı görüntünün bulanık hali (geniş arazi).
       "acilim" — bölüm görüntünün tamamıyla başlar, kamera içine dalar ve tam ekran dikeyde biter
                  (fotoğraflardaki açılımın video hali; dar açıyı önler).
Çıktı: klasöre d0001.jpg ... (şablonun beklediği biçim).
"""
import math, os, subprocess, tempfile
import numpy as np
import renk
from PIL import Image, ImageFilter

W, H, FPS = 1080, 1920, 30
RENK = "hqdn3d=1.2:1.2:5:5,cas=0.35,eq=saturation=1.15:contrast=1.06:brightness=0.015:gamma=0.98"


def _kolay(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def _calistir(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def segment_kareleri(video, bas, hedef_sure, klasor, kadraj="acilim", odak_x=0.5, hiz=1.0, egim=None,
                     bant=None, sarsinti=0.0, video_suresi=None, hareket=None):
    """Kaynak videodan [bas, bas + hedef_sure*hiz] aralığını hedef_sure saniyelik dikey kareler olarak yazar."""
    os.makedirs(klasor, exist_ok=True)
    hiz = max(0.55, min(1.0, float(hiz or 1.0)))
    kaynak_sure = hedef_sure * hiz
    if video_suresi:                                   # video sonunu aşma: gerekirse başlangıcı geri çek
        bas = max(0.0, min(float(bas), float(video_suresi) - kaynak_sure - 0.05))
        if kaynak_sure > video_suresi: kaynak_sure = float(video_suresi); hiz = kaynak_sure / hedef_sure
    on = []
    if bant: on.append(f"crop=iw:{int(bant[1]) - int(bant[0])}:0:{int(bant[0])}")
    tmp = tempfile.mkdtemp(prefix="dk_")
    # 2) sarsıntı giderme (yalnız gerekiyorsa; temiz gimbal görüntüsünü bozmasın)
    if sarsinti and sarsinti > 0.45:
        trf = os.path.join(tmp, "t.trf")
        try:
            _calistir(["ffmpeg", "-v", "error", "-y", "-ss", str(bas), "-t", str(kaynak_sure + 0.2), "-i", video,
                       "-vf", ",".join(on + [f"vidstabdetect=shakiness=5:accuracy=12:result={trf}"]), "-f", "null", "-"])
            on.append(f"vidstabtransform=input={trf}:smoothing=24:zoom=2:optzoom=0")
        except Exception:
            pass
    # 3) ufuk düzeltme
    if egim is not None and 0.8 <= abs(float(egim)) <= 8:
        a = -float(egim) * math.pi / 180
        k = 1 + abs(math.sin(a)) * 1.9                 # dönme sonrası boş köşe kalmasın
        on.append(f"rotate={a:.5f}:bilinear=1,scale=iw*{k:.4f}:ih*{k:.4f},crop=iw/{k:.4f}:ih/{k:.4f}")
    on.append(RENK); on += renk.ffmpeg_filtreleri(video)   # marka tonu + beyaz dengesi (bütün şablonlarda aynı)
    # 5) ağır çekim: kareler harmanlanır (titreme yok)
    if hiz < 0.97: on.append(f"setpts=PTS/{hiz:.4f},framerate=fps={FPS}")
    else: on.append(f"fps={FPS}")
    # kaynak çözünürlük: dikey kırpmada piksel kaybı olmasın diye yükseklik 1920'ye (4K ise doğal çözünürlük)
    pr = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                         "-of", "csv=p=0", video], capture_output=True, text=True).stdout.strip().split(",")
    vw, vh = int(pr[0]), int(pr[1])
    if bant: vh = int(bant[1]) - int(bant[0])
    sw = int(round(vw * H / vh / 2)) * 2               # çıkış genişliği AÇIKÇA verilir (yuvarlama farkı kareyi kaydırmasın)
    on.append(f"scale={sw}:{H}:flags=lanczos,setsar=1")
    n = int(round(hedef_sure * FPS)) + 2
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", str(bas), "-t", str(kaynak_sure + 0.3), "-i", video,
                          "-vf", ",".join(on), "-frames:v", str(n), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    yollar, i = [], 0
    arka_onbellek = None
    while i < n:
        buf = p.stdout.read(sw * H * 3)
        if len(buf) < sw * H * 3: break
        kare = np.frombuffer(buf, np.uint8).reshape(H, sw, 3)
        t = i / FPS
        im = _kadrajla(kare, t, hedef_sure, kadraj, odak_x, hareket, arka_onbellek)
        if kadraj in ("tam", "acilim") and (i % 6 == 0 or arka_onbellek is None):
            arka_onbellek = _arka(kare)
        yol = os.path.join(klasor, f"d{i + 1:04d}.jpg")
        im.save(yol, quality=90)
        yollar.append(yol); i += 1
    p.stdout.close(); p.wait()
    while yollar and len(yollar) < n:                  # kaynak erken biterse son kare tutulur
        yol = os.path.join(klasor, f"d{len(yollar) + 1:04d}.jpg")
        Image.open(yollar[-1]).save(yol, quality=90); yollar.append(yol)
    return yollar


def _arka(kare):
    """Bulanık arka plan (tam/açılım için): küçült-bulanıklaştır-büyüt, hafif karart."""
    im = Image.fromarray(kare)
    k = im.resize((max(1, im.width // 8), max(1, im.height // 8)))
    k = k.filter(ImageFilter.GaussianBlur(6))
    # 9:16 doldur
    r = max(W / k.width, H / k.height)
    k = k.resize((int(k.width * r) + 1, int(k.height * r) + 1), Image.BILINEAR)
    x0, y0 = (k.width - W) // 2, (k.height - H) // 2
    k = k.crop((x0, y0, x0 + W, y0 + H))
    return Image.blend(k, Image.new("RGB", (W, H), (8, 12, 20)), 0.35)


def _kadrajla(kare, t, sure, kadraj, odak_x, hareket, arka):
    sh, sw = kare.shape[:2]
    kw = int(sh * W / H)                               # tam ekran 9:16 pencere genişliği (kaynakta)
    odak = 0.5 if odak_x is None else float(odak_x)
    # yörünge / yana harekette pencere hafifçe akış yönüne kayar (konu ortada kalsın)
    kay = {"saga": 0.06, "sola": -0.06, "donus": 0.04}.get(hareket or "", 0.0)
    oc = odak + kay * (t / max(sure, 0.01) - 0.5)
    cx = min(max(oc * sw, kw / 2), sw - kw / 2)
    if kadraj == "kirp" or sw <= kw * 1.05:
        x0 = int(round(cx - kw / 2))
        return Image.fromarray(kare[:, x0:x0 + kw]).resize((W, H), Image.LANCZOS) if kw != W else Image.fromarray(kare[:, x0:x0 + kw])
    # kart düzeni: görüntü ekran genişliğinde (kenarda ince pay), dikeyde %58'de
    kart_w = int(W * 0.93); kart_h = int(sh * kart_w / sw)
    ky = int(H * 0.58 - kart_h / 2)
    if kadraj == "tam":
        tuval = (arka or _arka(kare)).copy()
        on = Image.fromarray(kare).resize((kart_w, kart_h), Image.LANCZOS)
        tuval.paste(on, ((W - kart_w) // 2, ky))
        return tuval
    # açılım: ilk %55'te karttan tam ekrana logaritmik dalış, sonra tam ekran kırpma (odakta)
    a = _kolay(min(1.0, t / max(sure * 0.55, 0.01)))
    if a >= 0.999:
        x0 = int(round(cx - kw / 2))
        return Image.fromarray(kare[:, x0:x0 + kw]).resize((W, H), Image.LANCZOS)
    # sanal tuval (kaynak ölçeğinde): kart = kaynağın tamamı; ekran penceresi karttan küçülerek odak penceresine iner
    olc = sw / kart_w                                   # tuval pikseli -> kaynak pikseli
    tw, th = int(W * olc), int(H * olc)
    kx0, ky0 = (tw - sw) // 2, int(th * 0.58 - sh / 2)
    w0, h0 = tw, th                                     # başlangıç penceresi: tüm tuval
    w1, h1 = kw, sh                                     # bitiş: odaktaki tam ekran pencere
    w_ = math.exp(math.log(w0) + (math.log(w1) - math.log(w0)) * a); h_ = w_ * H / W
    c0x, c0y = tw / 2, th / 2
    c1x, c1y = kx0 + cx, ky0 + sh / 2
    pcx, pcy = c0x + (c1x - c0x) * a, c0y + (c1y - c0y) * a
    x0, y0 = pcx - w_ / 2, pcy - h_ / 2
    # pencereyi ekrana çiz: arka plan + kaynağın pencereye düşen kısmı
    tuval = (arka or _arka(kare)).copy()
    s = W / w_                                          # tuval -> ekran ölçeği
    # kaynağın ekrandaki dikdörtgeni
    ex0, ey0 = (kx0 - x0) * s, (ky0 - y0) * s
    ew, eh = sw * s, sh * s
    # arka planı da aynı dalışla büyüt (derinlik hissi)
    bz = 1 + 0.25 * a
    if bz > 1.001:
        bw_, bh_ = int(W * bz), int(H * bz)
        b = tuval.resize((bw_, bh_), Image.BILINEAR)
        tuval = b.crop(((bw_ - W) // 2, (bh_ - H) // 2, (bw_ - W) // 2 + W, (bh_ - H) // 2 + H))
    # görünür kısmı kırp-ölçekle-yapıştır
    vx0, vy0 = max(0.0, ex0), max(0.0, ey0)
    vx1, vy1 = min(float(W), ex0 + ew), min(float(H), ey0 + eh)
    if vx1 - vx0 < 2 or vy1 - vy0 < 2: return tuval
    sx0, sy0 = (vx0 - ex0) / s, (vy0 - ey0) / s
    sx1, sy1 = (vx1 - ex0) / s, (vy1 - ey0) / s
    parca = Image.fromarray(kare).resize((int(vx1 - vx0), int(vy1 - vy0)), Image.BILINEAR, box=(sx0, sy0, sx1, sy1))
    tuval.paste(parca, (int(vx0), int(vy0)))
    return tuval


def kare_al(video, sn, yol, bant=None):
    """Kapak/galeri için iyileştirilmiş tek kare (yatay, tam çözünürlük)."""
    vf = ([f"crop=iw:{int(bant[1]) - int(bant[0])}:0:{int(bant[0])}"] if bant else []) + [RENK] + renk.ffmpeg_filtreleri(video)
    _calistir(["ffmpeg", "-v", "error", "-y", "-ss", str(sn), "-i", video, "-frames:v", "1", "-vf", ",".join(vf), "-q:v", "2", yol])
    return yol
