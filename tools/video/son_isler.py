#!/usr/bin/env python3
"""Bitmiş videoya son dokunuşlar (bütün şablonlar):

  ilan_linki(ilan_id)        sitenin kısa bağlantısı: https://yavuzyigitgayrimenkul.com/i/<kod>?k=qr (kod = shortKey)
  qr_karti(link, boy)        kapanışta gösterilen QR kartı (beyaz zemin, "İlanı açın" yazısı); segno yoksa None
  dongu(video)               son 0,45 sn ilk kareye yumuşakça geçer: Reels yeniden başlarken kesinti hissedilmez
  dikey_45(video, cikis)     Instagram akışı için 1080x1350 (4:5) sürüm: video bütün olarak ortada, arkası bulanık kendisi
  srt_yaz(gruplar, yol)      altyazı dosyası (YouTube'a ayrı yüklemek için; arama görünürlüğü)
Kapatmak için: DONGU=0, DIKEY45=0, QR=0.
"""
import os, subprocess

SITE = "https://yavuzyigitgayrimenkul.com"
FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts")


def _sure(yol):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", yol],
                                capture_output=True, text=True).stdout.strip() or 0)


def kisa_kod(ilan_id):
    """Sitenin shortKey'i (src/lib/share-links.ts): alt çizgiden sonraki son parça, en çok son 6 karakter."""
    son = str(ilan_id).split("_")[-1]
    return son[-6:] if len(son) > 6 else son


def ilan_linki(ilan_id, kanal="qr"):
    return f"{SITE}/i/{kisa_kod(ilan_id)}?k={kanal}" if ilan_id else ""


def qr_karti(link, boy=230):
    if not link or os.environ.get("QR", "1") == "0": return None
    try:
        import segno
    except Exception:
        print("QR atlandı: segno kurulu değil", flush=True); return None
    from PIL import Image, ImageDraw, ImageFont
    q = segno.make(link, error="m")
    m = q.matrix; n = len(m) + 4                       # 2 modül sessiz kenar
    hucre = max(2, boy // n)
    im = Image.new("L", (n * hucre, n * hucre), 255); d = ImageDraw.Draw(im)
    for y, sat in enumerate(m):
        for x, v in enumerate(sat):
            if v: d.rectangle([(x + 2) * hucre, (y + 2) * hucre, (x + 3) * hucre - 1, (y + 3) * hucre - 1], fill=0)
    qr = im.convert("RGBA")
    f = ImageFont.truetype(os.path.join(FONTS, "Montserrat-Black.ttf"), 26)
    w, h = qr.width + 24, qr.height + 64
    kart = Image.new("RGBA", (w, h), (0, 0, 0, 0)); dk = ImageDraw.Draw(kart)
    dk.rounded_rectangle([0, 0, w - 1, h - 1], 22, fill=(255, 255, 255, 245))
    kart.alpha_composite(qr, (12, 12))
    dk.text((w // 2, h - 28), "İlanı açın", font=f, fill=(20, 28, 40, 255), anchor="mm")
    return kart


def dongu(video, sn=0.45):
    if os.environ.get("DONGU", "1") == "0": return video
    d = _sure(video)
    if d < 4: return video
    tmp = video + ".dongu.mp4"; ilk = video + ".ilk.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video, "-frames:v", "1", ilk], check=True)
    fps = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", video],
                         capture_output=True, text=True).stdout.strip() or "30/1"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video, "-loop", "1", "-framerate", fps, "-t", f"{sn + 0.1:.2f}", "-i", ilk,
                    "-filter_complex", f"[1:v]format=yuv420p,setsar=1,fps={fps},settb=AVTB[i];[0:v]format=yuv420p,setsar=1,fps={fps},settb=AVTB[v];[v][i]xfade=transition=fade:duration={sn}:offset={d - sn:.3f},format=yuv420p[o]",
                    "-map", "[o]", "-map", "0:a?", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-c:a", "copy",
                    "-t", f"{d:.3f}", "-movflags", "+faststart", tmp], check=True)
    os.replace(tmp, video); os.remove(ilk)
    return video


def dikey_45(video, cikis):
    if os.environ.get("DIKEY45", "1") == "0": return None
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video, "-filter_complex",
                    "[0:v]split=2[a][b];[a]scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350,boxblur=36:2,eq=brightness=-0.10[bg];"
                    "[b]scale=-2:1350[fg];[bg][fg]overlay=(W-w)/2:0,format=yuv420p[v]",
                    "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-c:a", "copy",
                    "-movflags", "+faststart", cikis], check=True)
    return cikis


def _srt_ts(t):
    t = max(0.0, t); ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def srt_yaz(gruplar, yol):
    """gruplar: altyazi.gruplar() çıktısı [(baş, bit, [(kelime, sn)])]."""
    with open(yol, "w", encoding="utf-8") as f:
        for i, (b, e, g) in enumerate(gruplar, 1):
            f.write(f"{i}\n{_srt_ts(b)} --> {_srt_ts(e)}\n{' '.join(k for k, _ in g)}\n\n")
    return yol
