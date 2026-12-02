#!/usr/bin/env python3
"""Paneldeki "İnşaat süreci videosu" işinden uçtan uca video (ücretsiz yol, yapay zekâ çağrısı yok).

Girdi (GET /api/public/insaat-isleri → isler[i]):
  {"id", "is_id": "insaat-...", "listing_id": "..."|null, "foto_url": "https://...jpg",
   "noktalar": [[x,y],[x,y],[x,y]]   # 0-1 oran: bahçe çitinin sol ucu, yol köşesi, sağ ucu
   "ayar": {"konum": "Kaynarca / Arifağa", "yazisiz": true, "acilis": "...", "kapanis": "...",
            "sesler": ["cümle", ...]},  # en çok 4; YALNIZ Manus arşivi; eksik varsa video üretilmez (liste yazılır)
   "bilgi": {"baslik": "...", "ilan_linki": "..."}}
Adımlar: fotoğrafı indir (uzun kenar ≤1920) → insaat_yerlestir ile 6 aşama → kamera (odak + yakınlık otomatik)
→ sesler → insaat_sureci.py → klasor/video.mp4, video-kapak.jpg, kayit.json (gunluk-yukle için).

Kullanım: python insaat_is_hazirla.py is.json klasor
"""
import io, json, os, shutil, subprocess, sys, time, urllib.request

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
from PIL import Image, ImageOps  # noqa: E402
import insaat_yerlestir  # noqa: E402

log = lambda *a: print(time.strftime("%H:%M:%S"), *a, flush=True)
UA = {"User-Agent": "yavuzyigit-video"}
# kaç cümle varsa hangi sahnelere düşer (sahne, gecikme sn)
YERLESIM = {
    1: [("acilis", 0.3)],
    2: [("acilis", 0.3), ("kapanis", 0.1)],
    3: [("acilis", 0.3), (3, 0.4), ("kapanis", 0.1)],
    4: [("acilis", 0.3), (2, 0.6), (5, 0.4), ("kapanis", 0.1)],
}


def indir(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()


def sesleri_hazirla(sozler, klasor):
    """Ses YALNIZ Manus arşivinden (ses_arsiv/; Coşkun Bey'in kuralı, Aralık 2026): otomatik nova/Edge sesi yok.
    Arşivde olmayan cümle varsa liste eksik_sesler.json'a ve iş özetine yazılır, video üretilmez; cümleler
    Manus'ta seslendirilip yatay/ses_bol.py ile arşive eklenince iş panelden yeniden onaylanır."""
    import ses_manus
    sozler = [s.strip() for s in sozler if s and s.strip()][:4]
    if not sozler:
        return []
    out, eksik = [], []
    for (sahne, gecikme), soz in zip(YERLESIM[len(sozler)], sozler):
        arsiv = os.path.join(V, "ses_arsiv", ses_manus.anahtar(soz) + ".mp3")
        if os.path.exists(arsiv) and os.path.getsize(arsiv) > 1000:
            out.append({"soz": soz, "dosya": arsiv, "sahne": sahne, "gecikme": gecikme})
        else:
            eksik.append(soz)
    if eksik:
        json.dump(eksik, open(os.path.join(klasor, "eksik_sesler.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        metin = "\n".join(f"{i}. {s}" for i, s in enumerate(eksik, 1))
        ozet = os.environ.get("GITHUB_STEP_SUMMARY")
        if ozet:
            open(ozet, "a", encoding="utf-8").write(f"## Eksik Manus sesleri ({len(eksik)})\n\n{metin}\n")
        print("EKSİK MANUS SESLERİ:\n" + metin, flush=True)
        raise SystemExit(f"EKSİK SES: {len(eksik)} cümle arşivde yok; Manus'ta seslendirilip arşive eklenmeli")
    return out


def main(girdi_yolu, klasor):
    j = json.load(open(girdi_yolu, encoding="utf-8"))
    ayar, bilgi = j.get("ayar") or {}, j.get("bilgi") or {}
    os.makedirs(os.path.join(klasor, "asamalar"), exist_ok=True)

    log("fotoğraf:", j["foto_url"])
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(indir(j["foto_url"])))).convert("RGB")
    im.thumbnail((1920, 1920), Image.LANCZOS)
    arsa = os.path.join(klasor, "asamalar", "asama_0.jpg"); im.save(arsa, quality=93)

    noktalar = [tuple(p) for p in j["noktalar"]]
    insaat_yerlestir.yerlestir(arsa, noktalar, os.path.join(klasor, "asamalar"))
    kadraj = "tam" if im.width >= im.height else "kirp"
    odak, z_bas, z_son = insaat_yerlestir.kamera_ayari(noktalar, im.width, im.height, kadraj)
    log(f"kadraj {kadraj}, odak {odak[0]:.3f},{odak[1]:.3f}, yakınlık {z_bas} → {z_son}")

    girdi = {
        "ilan_id": j.get("listing_id") or "",
        "konum": ayar.get("konum") or "",
        "kadraj": kadraj,
        "odak": f"{odak[0]:.4f},{odak[1]:.4f}",
        "yakinlik_bas": z_bas, "yakinlik": z_son,
        "yazisiz": bool(ayar.get("yazisiz")),
        "sesler": sesleri_hazirla(ayar.get("sesler") or [], klasor),
    }
    for k in ("acilis", "kapanis"):
        if (ayar.get(k) or "").strip(): girdi[k] = ayar[k].strip()
    json.dump(girdi, open(os.path.join(klasor, "girdi.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    subprocess.run([sys.executable, os.path.join(V, "insaat_sureci.py"), "--is", klasor], check=True)
    shutil.copyfile(os.path.join(klasor, "insaat-sureci.mp4"), os.path.join(klasor, "video.mp4"))
    shutil.copyfile(os.path.join(klasor, "insaat-sureci-kapak.jpg"), os.path.join(klasor, "video-kapak.jpg"))
    import son_isler                                     # Reels döngüsü + Instagram akışı için 4:5 sürüm
    son_isler.dongu(os.path.join(klasor, "video.mp4"))
    son_isler.dikey_45(os.path.join(klasor, "video.mp4"), os.path.join(klasor, "video-45.mp4"))

    sure = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                                 os.path.join(klasor, "video.mp4")], capture_output=True, text=True).stdout.strip() or 0)
    baslik = (bilgi.get("baslik") or "").strip()
    yer = (ayar.get("konum") or "").strip()
    aciklama = " ".join(x for x in [
        f"{baslik}." if baslik else "",
        f"{yer} arsasında evinizin temelden anahtar teslime yükselişi." if yer else "Arsadan anahtar teslim eve: inşaat süreci.",
        "Görüntüler temsilî canlandırmadır.",
        "Detaylar için WhatsApp'tan yazın.",
    ] if x)
    etiket = ["#anahtarteslim", "#müstakilev", "#arsa", "#emlak"]
    if yer:
        etiket += ["#" + p.strip().replace(" ", "").lower() for p in yer.split("/") if p.strip()]
    json.dump({"ilan_id": j.get("listing_id") or "", "baslik": baslik or "İnşaat süreci", "aciklama": aciklama,
               "hashtagler": etiket[:8], "kapak": True, "sure_sn": round(sure, 1), "sablon": "insaat", "uyarilar": [],
               "kanca": next((x for x in ayar.get("sesler") or [] if x and x.strip()), "")},
              open(os.path.join(klasor, "kayit.json"), "w", encoding="utf-8"), ensure_ascii=False)
    log("hazır:", os.path.join(klasor, "video.mp4"), f"{sure:.1f} sn")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
