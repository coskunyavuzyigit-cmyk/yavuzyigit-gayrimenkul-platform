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
    sonuc = json.load(urllib.request.urlopen(istek, timeout=240))
    json.dump(sonuc, open(os.path.splitext(a.video)[0] + "-kontrol.json", "w"), ensure_ascii=False, indent=1)
    print(f"YAYINA UYGUN: {sonuc.get('yayina_uygun')}  PUAN: {sonuc.get('puan')}  — {sonuc.get('ozet', '')}")
    for s in sonuc.get("sorunlar", []):
        print(f"  [{s.get('onem')}] {s.get('sn')} sn, sahne {s.get('sahne')} ({s.get('tur')}): {s.get('aciklama')} → {s.get('cozum')}")
    sys.exit(0 if sonuc.get("yayina_uygun") else 5)


if __name__ == "__main__":
    main()
