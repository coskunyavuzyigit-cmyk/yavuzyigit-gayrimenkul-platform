#!/usr/bin/env python3
"""İlan bilgilerinden seslendirmeli dikey (1080x1920) video + paylaşım yazısı üretir.

Kullanım: make_video.py --id <ilan_id> --voice tr-TR-AhmetNeural --out out/
Gerekenler: ffmpeg, edge-tts, pillow, DejaVu yazı tipi.
Yalnızca ilan kaydındaki bilgiyi söyler; kayıtta olmayan bilgi için cümle kurmaz.
"""
import argparse, asyncio, json, os, re, subprocess, sys, textwrap, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps

SUPA = os.environ.get("SUPABASE_URL", "https://jtguowhsagoihxdqqshf.supabase.co")
KEY = os.environ.get("SUPABASE_KEY", "sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0")
SITE = "https://karasukocaali.com"
PHONE_SHOW = "0532 627 61 94"
PHONE_SPOKEN = "sıfır beş yüz otuz iki, altı yüz yirmi yedi, altmış bir, doksan dört"
W, H, FPS = 1080, 1920, 30
FONT_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_R = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
UA = {"User-Agent": "Mozilla/5.0 (ilan-video)"}

# ---------- Türkçe sayı okuma ----------
ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"]
TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"]

def _below_1000(n):
    s = ""
    h, r = divmod(n, 100)
    if h:
        s += ("" if h == 1 else ONES[h] + " ") + "yüz"
        if r: s += " "
    t, o = divmod(r, 10)
    s += TENS[t]
    if t and o: s += " "
    s += ONES[o]
    return s.strip()

def tr_number(n):
    n = int(n)
    if n == 0: return "sıfır"
    parts = []
    for div, name in ((10**9, "milyar"), (10**6, "milyon"), (1000, "bin")):
        q, n = divmod(n, div)
        if q:
            if name == "bin" and q == 1: parts.append("bin")
            else: parts.append(_below_1000(q) + " " + name)
    if n: parts.append(_below_1000(n))
    return " ".join(parts)

def speak_numbers(text):
    def rep(m):
        raw = m.group(0).replace(".", "").replace(",", ".")
        try:
            return tr_number(float(raw)) if "." not in raw else raw.replace(".", " virgül ")
        except ValueError:
            return m.group(0)
    return re.sub(r"\d[\d.]*\d|\d", rep, text)

def money(n):
    return f"{int(n):,}".replace(",", ".") + " TL"

# ---------- veri ----------
def http_json(url):
    req = urllib.request.Request(url, headers={"apikey": KEY, **UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

def load_listing(lid):
    q = urllib.parse.urlencode({"id": f"eq.{lid}", "select": "*", "limit": "1"})
    rows = http_json(f"{SUPA}/rest/v1/listings?{q}")
    if not rows: sys.exit(f"İlan bulunamadı: {lid}")
    return rows[0]

def image_urls(row):
    urls = []
    for x in (row.get("images") or []):
        u = x if isinstance(x, str) else (x.get("url") or x.get("src") or "")
        if u.startswith("http"): urls.append(u)
    if not urls and str(row.get("image") or "").startswith("http"):
        urls = [row["image"]]
    return urls

def fetch_image(url, path):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r, open(path, "wb") as f:
        f.write(r.read())
    return path

def tr_lower(s):
    return str(s).replace("İ", "i").replace("I", "ı").lower()

def clean(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()

def tidy_title(t):
    return clean(t).replace("m²", "m²")

# ---------- anlatım sahneleri ----------
def build_scenes(row):
    title = clean(row.get("title"))
    place = " ".join(x for x in [clean(row.get("region")), clean(row.get("neighborhood")).replace("Mahallesi", "").strip()] if x)
    area = clean(row.get("area_m2"))
    price = int(float(re.sub(r"[^\d.]", "", str(row.get("price") or "0")) or 0))
    imar = clean(row.get("imar_status"))
    sea = clean(row.get("sea_distance"))
    infra = clean(row.get("infrastructure"))
    cat = clean(row.get("category"))

    kind = {"arsa": "arsa", "ev": "ev", "arsa-ev": "arsa ve ev"}.get(cat, "arsa")
    say_title = speak_numbers(tr_lower(title).replace("m²", "metrekare").replace("+", " artı "))
    scenes = []
    # 1 kanca (ilk 3 saniye): bölge + ana özellik
    hook_screen = [place.upper(), f"{area} m² {kind.upper()}"] if area else [place.upper(), kind.upper()]
    say_place = speak_numbers(tr_lower(place))
    say_area = speak_numbers(area) if area else ""
    say_price = speak_numbers(str(price)) if price else ""
    size = f"{say_area} metrekare {kind}" if area else kind
    HOOKS = [
        f"Dikkat! {say_place} bölgesinde {size} arıyorsanız, bu videoyu sonuna kadar izleyin!",
        f"{say_place} bölgesinde {size}, satılık! Böyle bir fırsat çok sık çıkmaz, kaçırmayın!",
        f"Yatırım için yer mi arıyorsunuz? {say_place} bölgesinde {size} sizi bekliyor!",
        f"Bir dakika, kaydırmayın! {say_place} bölgesinde {size} satılık!",
        f"Doğru yeri mi arıyorsunuz? {say_place} bölgesindeki bu {size} tam size göre olabilir!",
    ]
    h = sum(ord(c) for c in str(row.get("id")))
    hook_say = HOOKS[h % len(HOOKS)]
    scenes.append({"say": hook_say, "cap": f"{title} · Satılık", "big": hook_screen, "small": "SATILIK", "photo": 0, "theme": "hook"})
    # 2 özellikler
    feats, feats_say = [], []
    if imar and len(imar) <= 40 and not re.search(r"garanti|hakediş", imar, re.I):
        if tr_lower(imar) in ("imarlı", "imarli"):
            feats.append("İmarlı"); feats_say.append("İmarlı")
        else:
            feats.append(f"İmar: {imar}"); feats_say.append("İmar durumu " + speak_numbers(tr_lower(imar).replace("%", "yüzde ")))
    if sea and not re.search(r"dakika", sea, re.I):
        feats.append(f"Denize: {tr_lower(sea)}"); feats_say.append("Denize " + speak_numbers(tr_lower(sea)).replace(" km", " kilometre").replace(" m", " metre") if False else "Denize " + re.sub(r"\bkm\b", "kilometre", speak_numbers(tr_lower(sea))))
    if infra and len(infra) <= 60 and infra.lower() not in ("var", "var bağlı"):
        feats.append(infra); feats_say.append(speak_numbers(tr_lower(infra)))
    elif infra:
        feats.append("Altyapı: var"); feats_say.append("Altyapı mevcut")
    if feats:
        scenes.append({"say": "Gelelim özelliklerine. " + ". ".join(feats_say) + ". Hem yaşamak hem değerlendirmek isteyenler için dikkat çekici bir seçenek.", "cap": " · ".join(feats[:3]), "big": feats[:3], "small": "ÖZELLİKLER", "photo": 1, "theme": "feat"})
    # 3 fiyat
    if price > 0:
        scenes.append({"say": [f"Peki fiyatı ne kadar? Sadece {speak_numbers(str(price))} lira!", f"Fiyatı mı? {speak_numbers(str(price))} lira. Kaçırmayın!", f"Ve fiyat: {speak_numbers(str(price))} lira. Şimdi arayın, fırsat varken görün!"][h % 3], "cap": f"Fiyat: {money(price)}", "big": [money(price)], "small": "FİYAT", "photo": 2, "theme": "price"})
    # 4 kapanış
    scenes.append({"say": f"Yerinde birlikte gezelim, sorularınızı cevaplayalım. Hemen arayın ya da WhatsApp'tan yazın. Yavuzyiğit Gayrimenkul. {PHONE_SPOKEN}. Tekrar ediyorum, {PHONE_SPOKEN}.",
                   "cap": "", "big": ["Yerinde görelim", PHONE_SHOW], "small": "HEMEN ARAYIN", "photo": 3, "cta": True, "theme": "cta"})
    return scenes

# ---------- görsel ----------
def cover(img, w, h):
    return ImageOps.fit(img, (w, h), Image.LANCZOS, centering=(0.5, 0.5))

def wrap(draw, text, font, maxw):
    words, lines, cur = text.split(), [], ""
    for w_ in words:
        t = (cur + " " + w_).strip()
        if draw.textlength(t, font=font) <= maxw: cur = t
        else:
            if cur: lines.append(cur)
            cur = w_
    if cur: lines.append(cur)
    return lines

THEMES = {"hook": (255, 138, 0), "feat": (0, 190, 165), "price": (34, 197, 94), "cta": (37, 211, 102)}

def pill(d, xy, fill, r=44):
    d.rounded_rectangle(xy, r, fill=fill)

def overlay_png(scene, path, brand):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    acc = THEMES.get(scene.get("theme"), (255, 138, 0))
    # üst-alt karartma
    for y in range(H):
        a_top = max(0, int(170 * (1 - y / 460))) if y < 460 else 0
        a_bot = max(0, int(240 * ((y - 820) / 1100))) if y > 820 else 0
        a = max(a_top, a_bot)
        if a: d.line([(0, y), (W, y)], fill=(6, 10, 22, a))
    # marka etiketi
    f_s = ImageFont.truetype(FONT_B, 40)
    bw = d.textlength(brand, font=f_s) + 140
    pill(d, [56, 64, 56 + bw, 144], (255, 255, 255, 245), 40)
    d.ellipse([78, 88, 108, 118], fill=acc)
    d.text((124, 84), brand, font=f_s, fill=(18, 24, 38, 255))
    y = 1010
    # etiket şeridi (kırmızı SATILIK / renkli)
    tag = scene["small"]
    f_t = ImageFont.truetype(FONT_B, 44)
    tag_col = (225, 29, 72) if tag == "SATILIK" else acc
    tw = d.textlength(tag, font=f_t) + 56
    pill(d, [64, y, 64 + tw, y + 76], tag_col, 38)
    d.text((92, y + 12), tag, font=f_t, fill=(255, 255, 255, 255))
    y += 110
    big = scene["big"]
    th = scene.get("theme")
    if th == "feat":
        f = ImageFont.truetype(FONT_B, 62)
        for line in big:
            tw_ = d.textlength(line, font=f) + 150
            pill(d, [64, y, 64 + tw_, y + 104], (acc[0], acc[1], acc[2], 235), 52)
            cx, cy = 118, y + 52          # onay işareti
            d.ellipse([cx - 28, cy - 28, cx + 28, cy + 28], fill=(255, 255, 255, 255))
            d.line([(cx - 13, cy + 1), (cx - 3, cy + 12), (cx + 14, cy - 11)], fill=acc, width=9, joint="curve")
            d.text((170, y + 16), line, font=f, fill=(255, 255, 255, 255))
            y += 124
    elif th == "price":
        f = ImageFont.truetype(FONT_B, 124)
        txt = big[0]
        tw_ = d.textlength(txt, font=f) + 90
        pill(d, [64, y, 64 + tw_, y + 190], (acc[0], acc[1], acc[2], 245), 60)
        d.text((64 + 45, y + 24), txt, font=f, fill=(255, 255, 255, 255))
        y += 230
    elif th == "cta":
        f1 = ImageFont.truetype(FONT_B, 84)
        d.text((64 + 3, y + 3), big[0], font=f1, fill=(0, 0, 0, 200)); d.text((64, y), big[0], font=f1, fill=(255, 255, 255, 255))
        y += 130
        f2 = ImageFont.truetype(FONT_B, 80)
        tw_ = d.textlength(big[1], font=f2) + 190
        pill(d, [64, y, 64 + tw_, y + 160], (acc[0], acc[1], acc[2], 255), 80)
        cx, cy = 150, y + 80                # telefon simgesi (yuvarlak + ahize)
        d.ellipse([cx - 40, cy - 40, cx + 40, cy + 40], fill=(255, 255, 255, 255))
        d.line([(cx - 16, cy - 16), (cx - 16, cy + 8), (cx + 6, cy + 16), (cx + 18, cy + 16)], fill=acc, width=12, joint="curve")
        d.text((210, y + 34), big[1], font=f2, fill=(255, 255, 255, 255))
        y += 190
        f3 = ImageFont.truetype(FONT_B, 46)
        d.text((68, y + 10), "Arayın ya da WhatsApp'tan yazın", font=f3, fill=(255, 226, 120, 255))
    else:  # kanca: renkli ana başlık
        for i, line in enumerate(big):
            size = 104 if i == 0 else 84
            f = ImageFont.truetype(FONT_B, size)
            col = (255, 255, 255, 255) if i == 0 else (acc[0], acc[1], acc[2], 255)
            for sub in wrap(d, line, f, W - 130):
                d.text((64 + 4, y + 4), sub, font=f, fill=(0, 0, 0, 210))
                d.text((64, y), sub, font=f, fill=col)
                y += size + 12
            y += 6
        d.rounded_rectangle([64, y + 6, 64 + 220, y + 20], 7, fill=acc)
    # altyazı
    cap = scene.get("cap", scene["say"]).rstrip(".")
    if cap:
        f_c = ImageFont.truetype(FONT_R, 40)
        if len(cap) > 120: cap = cap[:117].rsplit(" ", 1)[0] + "…"
        ly = 1750
        for sub in wrap(d, cap, f_c, W - 140)[:3]:
            d.text((64, ly), sub, font=f_c, fill=(240, 240, 240, 255)); ly += 52
    im.save(path)

def cta_background(img):
    bg = cover(img, W, H).filter(ImageFilter.GaussianBlur(28))
    return Image.blend(bg, Image.new("RGB", (W, H), (8, 12, 20)), 0.55)

# ---------- ses ----------
# OpenAI sesi yalnız TTS_URL verilirse kullanılır; varsayılan ses edge-tts.
TTS_URL = os.environ.get("TTS_URL", "")

def tts_openai(text, voice, path):
    if not TTS_URL:
        sys.exit("OpenAI sesi için TTS_URL tanımlı değil; edge-tts sesi seçin.")
    q = urllib.parse.urlencode({"voice": voice, "text": text})
    last = None
    for _ in range(3):
        try:
            req = urllib.request.Request(f"{TTS_URL}?{q}", headers=UA)
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            if len(data) < 2000: raise RuntimeError("ses boş geldi")
            open(path, "wb").write(data); return
        except Exception as e:
            last = e
    sys.exit(f"OpenAI sesi alınamadı: {last}")

async def tts(text, voice, path, rate):
    if voice.startswith("openai-"):
        return tts_openai(text, voice[7:], path)
    import edge_tts
    await edge_tts.Communicate(text, voice, rate=rate).save(path)

def dur(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path])
    return float(out.strip())

def run(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

# ---------- paylaşım yazısı ----------
def build_caption(row):
    title = clean(row.get("title"))
    region = clean(row.get("region")); nb = clean(row.get("neighborhood")).replace("Mahallesi", "").strip()
    area = clean(row.get("area_m2")); cat = clean(row.get("category"))
    price = int(float(re.sub(r"[^\d.]", "", str(row.get("price") or "0")) or 0))
    sea = clean(row.get("sea_distance")); imar = clean(row.get("imar_status"))
    slug = clean(row.get("slug")) or clean(row.get("id"))
    kind = {"arsa": "arsa", "ev": "ev", "arsa-ev": "arsa ve ev"}.get(cat, "arsa")
    hook = f"{region} {nb}: {area} m² {kind}"
    if sea and not re.search(r"dakika", sea, re.I): hook += f", denize {tr_lower(sea)}"
    if price: hook += f" – {money(price)}"
    hook = hook[:120]
    lines = [hook, ""]
    lines.append(f"📍 {region} / {nb}")
    if area: lines.append(f"📐 {area} m²")
    if imar and len(imar) <= 40 and not re.search(r"garanti|hakediş", imar, re.I): lines.append("📄 İmarlı" if tr_lower(imar) == "imarlı" else f"📄 İmar: {imar}")
    if price: lines.append(f"💰 {money(price)}")
    lines += ["", "Yerinde görmek ve detaylı bilgi için: DM ya da WhatsApp 📲 " + PHONE_SHOW,
              "🔖 Kaydet, alıcı arayan tanıdığına gönder.",
              f"💬 Sizce bu bölge yatırım için doğru mu? Yorumlara yazın.", "",
              f"🌐 {SITE}/ilan/{slug}", ""]
    tags = ["#kocaali", "#sakarya", "#satılıkarsa" if cat != "ev" else "#satılıkvilla", "#karasu", "#yatırım"]
    if region.lower() == "karasu": tags[0] = "#karasu"; tags[3] = "#kocaali"
    lines.append(" ".join(tags))
    return "\n".join(lines)

# ---------- ana akış ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", required=True); ap.add_argument("--voice", default="tr-TR-AhmetNeural")
    ap.add_argument("--out", default="out"); ap.add_argument("--rate", default="+6%")
    ap.add_argument("--brand", default="YAVUZYİĞİT GAYRİMENKUL")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    work = os.path.join(a.out, "_work"); os.makedirs(work, exist_ok=True)

    row = load_listing(a.id)
    urls = image_urls(row)
    if not urls: sys.exit("İlanda fotoğraf yok")
    imgs = []
    for i, u in enumerate(urls[:12]):
        try: imgs.append(Image.open(fetch_image(u, os.path.join(work, f"p{i}.jpg"))).convert("RGB"))
        except Exception as e: print("foto atlandı", u, e)
    if not imgs: sys.exit("Fotoğraf indirilemedi")
    # sahnelere dağıt: farklı fotoğraf, yoksa aynı fotoğraf farklı yakınlaşma
    scenes = build_scenes(row)
    step = max(1, len(imgs) // len(scenes))
    clips, audios = [], []
    for i, sc in enumerate(scenes):
        img = imgs[min(len(imgs) - 1, (i * step) % len(imgs))] if len(imgs) > 1 else imgs[0]
        bg = cta_background(img) if sc.get("cta") else cover(img, int(W * 1.5), int(H * 1.5))
        bgp = os.path.join(work, f"bg{i}.jpg"); bg.save(bgp, quality=92)
        ovp = os.path.join(work, f"ov{i}.png"); overlay_png(sc, ovp, a.brand)
        ap_ = os.path.join(work, f"a{i}.mp3")
        asyncio.run(tts(sc["say"], a.voice, ap_, a.rate))
        d = dur(ap_) + 0.35
        n = int(d * FPS)
        clip = os.path.join(work, f"c{i}.mp4")
        if sc.get("cta"):
            fil = ("[0:v]scale=1080:1920,setsar=1[bg];[1:v]format=rgba,fade=t=in:st=0.05:d=0.45:alpha=1[ov];"
                   "[bg][ov]overlay=x=0:y='if(lt(t,0.5),(0.5-t)*120,0)':shortest=1,format=yuv420p[v]")
            cmd = ["ffmpeg", "-y", "-loop", "1", "-framerate", str(FPS), "-t", f"{d:.2f}", "-i", bgp, "-loop", "1", "-framerate", str(FPS), "-i", ovp,
                   "-filter_complex", fil, "-map", "[v]", "-r", str(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", clip]
        else:
            zoom = "min(zoom+0.0007,1.18)" if i % 2 == 0 else "if(eq(on,1),1.18,max(zoom-0.0007,1.0))"
            fil = (f"[0:v]zoompan=z='{zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={n}:s=1080x1920:fps={FPS}[bg];"
                   "[1:v]format=rgba,fade=t=in:st=0.05:d=0.45:alpha=1[ov];"
                   "[bg][ov]overlay=x=0:y='if(lt(t,0.5),(0.5-t)*120,0)':shortest=1,format=yuv420p[v]")
            cmd = ["ffmpeg", "-y", "-i", bgp, "-loop", "1", "-framerate", str(FPS), "-i", ovp, "-filter_complex", fil, "-map", "[v]",
                   "-t", f"{d:.2f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", clip]
        run(cmd); clips.append(clip)
        # sese sessiz pay ekle
        padded = os.path.join(work, f"ap{i}.wav")
        run(["ffmpeg", "-y", "-i", ap_, "-af", "apad", "-t", f"{d:.2f}", "-ar", "44100", "-ac", "2", padded])
        audios.append(padded)

    lst = os.path.join(work, "v.txt"); open(lst, "w").write("".join(f"file '{os.path.abspath(c)}'\n" for c in clips))
    lsa = os.path.join(work, "a.txt"); open(lsa, "w").write("".join(f"file '{os.path.abspath(c)}'\n" for c in audios))
    vid = os.path.join(work, "v.mp4"); aud = os.path.join(work, "a.wav")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", vid])
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", lsa, "-c", "copy", aud])
    final = os.path.join(a.out, f"{a.id}_{a.voice}.mp4")
    run(["ffmpeg", "-y", "-i", vid, "-i", aud, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest",
         "-movflags", "+faststart", final])
    open(os.path.join(a.out, f"{a.id}_aciklama.txt"), "w", encoding="utf-8").write(build_caption(row))
    json.dump({"id": a.id, "voice": a.voice, "sure_sn": round(dur(final), 1), "sahneler": [s["say"] for s in scenes]},
              open(os.path.join(a.out, f"{a.id}_{a.voice}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("TAMAM", final, round(dur(final), 1), "sn")

if __name__ == "__main__":
    main()
