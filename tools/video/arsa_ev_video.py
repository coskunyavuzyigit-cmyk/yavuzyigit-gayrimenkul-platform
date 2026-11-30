#!/usr/bin/env python3
"""Arsa + ev videosu (~30 sn): önce gerçek arsa fotoğrafları (v6 şablonu), sonra aynı arsaya ev yapılışı
(insaat_sureci.py: boş arsa → 5 aşama → anahtar teslim). Tamamen ücretsiz: seslendirme ses arşivinden
(ses_arsiv/), çizim Pillow + FFmpeg. Aşama görselleri iş klasöründe hazır olmalı (asamalar/asama_0..6);
yoksa bu araç durur, görsel üretmez (ücret çıkmasın).

İş klasörü (birlesik_kuyruk/<ad>/):
  girdi.json
    {"ilan_id": "...", "konum": "Kaynarca / Arifağa", "kadraj": "tam",
     "marka": {"telefon": "...", "site": "..."},                        (yoksa marka.json)
     "arsa": [{"foto": "fotolar/1.jpg", "soz": "...", "baslik": "...", "not": "...", "hareket": "yaklas"}, ...],
     "insaat_sesler": [{"soz": "...", "sahne": 1..6 | "kapanis", "gecikme": 0.3}, ...]}
  fotolar/...                 gerçek arsa fotoğrafları
  asamalar/asama_0.jpg        gerçek boş arsa (drone); asama_1..6 hazırsa kullanılır, yoksa
                              girdi.json "noktalar" (3 nokta, 0-1 oran) ile ev ÜCRETSİZ yerleştirilir
Her "soz" ses arşivinde kayıtlı olmalı (yanlış/eksik cümle videoya girmesin).

Kullanım: python arsa_ev_video.py --is birlesik_kuyruk/<ad> [--muzik muzik.mp3]
Çıktı:    <is>/arsa-ev.mp4, <is>/arsa-ev-kapak.jpg
"""
import argparse, json, os, shutil, subprocess, sys, tempfile

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import ses_manus  # noqa: E402  (ses arşivi anahtarı)


def ses_yolu(soz):
    yol = os.path.join(V, "ses_arsiv", ses_manus.anahtar(soz) + ".mp3")
    if not os.path.exists(yol): sys.exit(f"Ses arşivinde yok: {soz}")
    return yol


def calistir(komut):
    print("$", " ".join(str(x) for x in komut[:4]), "...", flush=True)
    subprocess.run(komut, check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--is", dest="klasor", required=True)
    ap.add_argument("--muzik", default=os.path.join(V, "muzik.mp3"))
    a = ap.parse_args()
    k = os.path.abspath(a.klasor)
    g = json.load(open(os.path.join(k, "girdi.json"), encoding="utf-8"))
    def eksik_asamalar():
        return [n for n in range(7) if not any(os.path.exists(os.path.join(k, "asamalar", f"asama_{n}.{u}")) for u in ("jpg", "png", "jpeg"))]
    eksik = eksik_asamalar()
    if eksik and 0 not in eksik and g.get("noktalar"):
        # ÜCRETSİZ yerleştirme: hazır ev kütüphanesinden (Kozluk aşamaları) ev, işaretlenen 3 noktaya oturtulur
        import insaat_yerlestir
        asama0 = next(os.path.join(k, "asamalar", f"asama_0.{u}") for u in ("jpg", "png", "jpeg")
                      if os.path.exists(os.path.join(k, "asamalar", f"asama_0.{u}")))
        insaat_yerlestir.yerlestir(asama0, g["noktalar"], os.path.join(k, "asamalar"))
        eksik = eksik_asamalar()
    if eksik: sys.exit(f"Eksik aşama görseli: {eksik} (asamalar/asama_N.jpg ya da girdi.json 'noktalar'). Bu araç ücretli görsel üretmez.")
    if not g.get("arsa"): sys.exit("girdi.json 'arsa' listesi boş")
    marka = g.get("marka") or json.load(open(os.path.join(V, "marka.json"), encoding="utf-8"))
    tmp = tempfile.mkdtemp(prefix="arsa_ev_")
    muzik = ["--muzik", a.muzik] if a.muzik and os.path.exists(a.muzik) else ["--muzik", ""]

    # 1) arsa bölümü: v6 şablonu, yalnız fotoğraf sahneleri (kapanış insaat bölümünde)
    sahneler = []
    for i, s in enumerate(g["arsa"], 1):
        foto = s["foto"] if os.path.isabs(s["foto"]) else os.path.join(k, s["foto"])
        sahneler.append({"no": i, "tip": "foto", "foto_no": i, "foto": foto, "islemler": [],
                         "hareket": s.get("hareket", "yaklas"), "kadraj": "acilim", "gecis": "kesme",
                         "soz": s["soz"], "ses": ses_yolu(s["soz"]), "baslik": s.get("baslik", ""),
                         "not": s.get("not", ""), "yer": "", "m2": s.get("m2", "")})
    is_v6 = {"ilan_id": g.get("ilan_id", "arsa-ev"), "ilan": g.get("ilan", {"category": "arsa"}),
             "kapak_foto": sahneler[0]["foto"], "parsel": None, "galeri": [s["foto"] for s in sahneler],
             "drone": None, "sahneler": sahneler, "marka": marka}
    json.dump(is_v6, open(os.path.join(tmp, "is.json"), "w"), ensure_ascii=False)
    calistir([sys.executable, os.path.join(V, "sablon_v6.py"), "--is", os.path.join(tmp, "is.json"),
              "--cikis", os.path.join(tmp, "arsa.mp4")] + muzik)

    # 2) ev bölümü: insaat_sureci.py, hazır aşamalarla (ücretli çağrı yapılmaz)
    ik = os.path.join(tmp, "insaat"); os.makedirs(ik)
    shutil.copytree(os.path.join(k, "asamalar"), os.path.join(ik, "asamalar"))
    ig = {"ilan_id": g.get("ilan_id"), "konum": g.get("konum", ""), "kadraj": g.get("kadraj", "tam"),
          "sesler": g.get("insaat_sesler", [])}
    for anahtar in ("odak", "yakinlik", "yakinlik_bas", "yazisiz", "acilis", "kapanis"):   # insaat_sureci.py ayarları
        if g.get(anahtar) not in (None, ""): ig[anahtar] = g[anahtar]
    json.dump(ig, open(os.path.join(ik, "girdi.json"), "w"), ensure_ascii=False)
    os.environ.pop("REPLICATE_API_TOKEN", None)          # aşamalar hazır; yanlışlıkla üretim olmasın
    calistir([sys.executable, os.path.join(V, "insaat_sureci.py"), "--is", ik] + (muzik if muzik[1] else []))

    # 3) birleştir (ses biçimleri farklı olabilir: filtreyle eşitlenir; sesi olmayan bölüme sessizlik eklenir)
    parcalar = []
    for ad, yol in (("arsa", os.path.join(tmp, "arsa.mp4")), ("insaat", os.path.join(ik, "insaat-sureci.mp4"))):
        ses_var = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                                  "-of", "csv=p=0", yol], capture_output=True, text=True).stdout.strip()
        if not ses_var:
            sessiz = os.path.join(tmp, f"{ad}-sesli.mp4")
            calistir(["ffmpeg", "-y", "-loglevel", "error", "-i", yol, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
                      "-shortest", "-c:v", "copy", "-c:a", "aac", sessiz])
            yol = sessiz
        parcalar.append(yol)
    cikis = os.path.join(k, "arsa-ev.mp4")
    calistir(["ffmpeg", "-y", "-loglevel", "error", "-i", parcalar[0], "-i", parcalar[1],
              "-filter_complex",
              "[0:v]fps=30,scale=1080:1920,setsar=1[v0];[1:v]fps=30,scale=1080:1920,setsar=1[v1];"
              "[0:a]aresample=44100,aformat=channel_layouts=stereo[a0];[1:a]aresample=44100,aformat=channel_layouts=stereo[a1];"
              "[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]",
              "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
              "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", cikis])
    kapak = os.path.join(ik, "insaat-sureci-kapak.jpg")
    if os.path.exists(kapak): shutil.copy(kapak, os.path.join(k, "arsa-ev-kapak.jpg"))
    sure = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", cikis]).strip())
    print(json.dumps({"tamam": True, "cikis": cikis, "sure_sn": round(sure, 1)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
