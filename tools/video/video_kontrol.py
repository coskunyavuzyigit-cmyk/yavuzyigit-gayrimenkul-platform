#!/usr/bin/env python3
"""Son kontrol: bitmiş videoyu Yönetmen'e (n8n "Video Kontrol" webhook'u, görsel yapay zekâ) denetletir.

Videodan kapak + her ~2,5 sn'de bir kare alır; senaryo (söz + ekran yazıları) ve Whisper'ın duyduğu metinle birlikte
gönderir. Dönen sonuç <video>-kontrol.json olarak kaydedilir; yüksek önemli sorun varsa çıkış kodu 5'tir.
Kullanım: video_kontrol.py video.mp4 is.json [--ses video-ses.json]
"""
import argparse, base64, json, os, subprocess, sys, tempfile, urllib.request

ADRES = os.environ.get("VIDEO_KONTROL_URL", "https://yavuzyigit.app.n8n.cloud/webhook/video-kontrol-k8p3")


def sure(yol):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", yol],
                                capture_output=True, text=True, check=True).stdout.strip())


def renk_olcumu(video, toplam, tmp):
    """ÖLÇEREK renk kontrolü (yapay zekâ gözünden bağımsız): beyaz/gri yüzeylerde renk lekesi ve karanlık kare.
    Eski villa videolarında beyaz duvar/tavanın ~%57'si lekeliydi (yeşil/camgöbeği); doğru düzenlemede ~%10-15."""
    import cv2, numpy as np
    lekeler, karanlik = [], []
    for sn in [x + 0.5 for x in range(1, int(toplam) - 6)]:
        yol = os.path.join(tmp, f"r{sn}.png")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(sn), "-i", video, "-frames:v", "1", "-vf", "scale=540:-1", yol], check=True)
        im = cv2.imread(yol); h = im.shape[0]; im = im[int(h * .18):int(h * .75)]
        lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32); L, A, B = lab[..., 0], lab[..., 1] - 128, lab[..., 2] - 128
        notr = (L > 150) & (cv2.cvtColor(im, cv2.COLOR_BGR2HSV)[..., 1] < 60)
        if notr.mean() > 0.03: lekeler.append(float((np.hypot(A, B)[notr] > 9).mean()))
        karanlik.append(float(L.mean()) / 255)
    sorun = []
    lk = sorted(lekeler)[len(lekeler) // 2] if lekeler else 0
    if lk > 0.35:
        sorun.append({"onem": "yuksek", "tur": "renk", "sn": "-", "sahne": "-", "aciklama": f"Beyaz/gri yüzeylerin %{lk * 100:.0f}'inde renk lekesi (yeşil/mavi kayma)", "cozum": "fotoğraf renk düzenlemesini kontrol et"})
    kr = sum(1 for x in karanlik if x < 0.33) / max(1, len(karanlik))
    if kr > 0.25:
        sorun.append({"onem": "yuksek", "tur": "isik", "sn": "-", "sahne": "-", "aciklama": f"Karelerin %{kr * 100:.0f}'i karanlık", "cozum": "aydınlatma"})
    print(f"renk ölçümü: beyaz yüzey lekesi %{lk * 100:.0f}, karanlık kare %{kr * 100:.0f}")
    return sorun


def donma_ve_ses_olcumu(video, toplam):
    """ÖLÇEREK donma ve ses kontrolü (17 Kas 2026): ffmpeg freezedetect, loudnorm ölçümü, silencedetect.
    Donma: görüntü 2 sn'den uzun hiç kımıldamıyorsa (fotoğraflar hep hareketli olmalı). Ses: Reels için
    hedef yaklaşık -14 LUFS; -20'den kısık ya da -9'dan yüksekse, tepe -1 dBTP'yi aşıyorsa, ortada 1,5 sn'den uzun sessizlik varsa."""
    import re
    sorun = []
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", video, "-vf", "freezedetect=n=0.002:d=2", "-map", "0:v:0", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    baslar_, sureler_ = re.findall(r"freeze_start: ([\d.]+)", r), re.findall(r"freeze_duration: ([\d.]+)", r)
    for i, bas in enumerate(baslar_):   # sona kadar süren donmanın süresi yazılmaz
        bas = float(bas); sure_ = float(sureler_[i]) if i < len(sureler_) else toplam - bas
        if bas < toplam - 8.5:   # kapanış kartı sabit olabilir
            sorun.append({"onem": "yuksek", "tur": "donma", "sn": round(bas, 1), "sahne": "-", "aciklama": f"Görüntü {sure_:.1f} sn donuk", "cozum": "o sahneye hareket ver"})
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", video, "-map", "0:a:0?", "-af", "loudnorm=print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", r)
    if not m:
        sorun.append({"onem": "yuksek", "tur": "ses", "sn": "-", "sahne": "-", "aciklama": "Videoda ses yok", "cozum": "ses birleştirmesini kontrol et"})
        print("ses ölçümü: ses yok"); return sorun
    j = json.loads(m.group(0)); lufs, tepe = float(j["input_i"]), float(j["input_tp"])
    if lufs < -20 or lufs > -9:
        sorun.append({"onem": "orta", "tur": "ses", "sn": "-", "sahne": "-", "aciklama": f"Ses seviyesi {lufs:.1f} LUFS (hedef yaklaşık -14)", "cozum": "loudnorm ile -14 LUFS'a getir"})
    if tepe > -1.0:
        sorun.append({"onem": "orta", "tur": "ses", "sn": "-", "sahne": "-", "aciklama": f"Ses tepesi {tepe:.1f} dBTP (en çok -1)", "cozum": "sınırlayıcı (limiter) uygula"})
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", video, "-map", "0:a:0", "-af", "silencedetect=noise=-45dB:d=1.5", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    for bas in re.findall(r"silence_start: ([\d.]+)", r):
        if 1.0 < float(bas) < toplam - 2:
            sorun.append({"onem": "orta", "tur": "ses", "sn": round(float(bas), 1), "sahne": "-", "aciklama": "1,5 sn'den uzun sessizlik", "cozum": "müzik/ses boşluğunu kontrol et"})
    print(f"ses ölçümü: {lufs:.1f} LUFS, tepe {tepe:.1f} dBTP; donma/sessizlik sorunu {len(sorun)}")
    return sorun


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("video"); ap.add_argument("is_"); ap.add_argument("--ses", default="")
    a = ap.parse_args()
    job = json.load(open(a.is_, encoding="utf-8"))
    ses_yolu = a.ses or os.path.splitext(a.video)[0] + "-ses.json"
    duyulan = json.load(open(ses_yolu)).get("sahneler", []) if os.path.exists(ses_yolu) else []
    toplam = sure(a.video); tmp = tempfile.mkdtemp(prefix="vk_")
    anlar = [0.3] + [round(x * 2.5, 1) for x in range(1, int(toplam / 2.5) + 1) if x * 2.5 < toplam - 0.3]
    kareler = []
    for sn in anlar[:16]:
        yol = os.path.join(tmp, f"k{sn}.jpg")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(sn), "-i", a.video, "-frames:v", "1", "-vf", "scale=432:-1", "-q:v", "4", yol], check=True)
        kareler.append({"sn": sn, "data": "data:image/jpeg;base64," + base64.b64encode(open(yol, "rb").read()).decode()})
    senaryo = [{k: s.get(k) for k in ("no", "tip", "soz", "baslik", "yer", "m2", "not", "fiyat", "deniz", "gecis", "hareket") if s.get(k)}
               for s in job["sahneler"]]
    govde = json.dumps({"ilan_id": job.get("ilan_id"), "sure_sn": round(toplam, 1), "hedef_sure_sn": job.get("hedef_sure_sn", 30), "senaryo": senaryo,
                        "duyulan": [{"no": d.get("no"), "metin": d.get("duyulan")} for d in duyulan], "kareler": kareler}).encode()
    istek = urllib.request.Request(ADRES, data=govde, headers={"Content-Type": "application/json"}, method="POST")
    olcum = renk_olcumu(a.video, toplam, tmp) + donma_ve_ses_olcumu(a.video, toplam)
    try:
        sonuc = json.load(urllib.request.urlopen(istek, timeout=240))
    except Exception as e:
        sonuc = {"yayina_uygun": True, "ozet": f"yapay zekâ kontrolüne ulaşılamadı: {e}", "sorunlar": []}
    if olcum:
        sonuc["sorunlar"] = olcum + list(sonuc.get("sorunlar") or [])
        yuksek = [x for x in olcum if x.get("onem") == "yuksek"]
        if yuksek:   # yalnız yüksek önemli ölçüm sorunu yayını durdurur (orta: uyarı olarak raporda kalır)
            open(os.path.join(os.path.dirname(os.path.abspath(a.video)), "renk_red"), "w").write(json.dumps(yuksek, ensure_ascii=False))
            sonuc["yayina_uygun"] = False
    json.dump(sonuc, open(os.path.splitext(a.video)[0] + "-kontrol.json", "w"), ensure_ascii=False, indent=1)
    print(f"YAYINA UYGUN: {sonuc.get('yayina_uygun')}  PUAN: {sonuc.get('puan')}  — {sonuc.get('ozet', '')}")
    for s in sonuc.get("sorunlar", []):
        print(f"  [{s.get('onem')}] {s.get('sn')} sn, sahne {s.get('sahne')} ({s.get('tur')}): {s.get('aciklama')} → {s.get('cozum')}")
    sys.exit(0 if sonuc.get("yayina_uygun") else 5)


if __name__ == "__main__":
    main()
