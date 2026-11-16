#!/usr/bin/env python3
"""Manus seslendirme, ÖNBELLEKLİ: aynı cümle bir daha Manus'a gitmez (kredi boşa gitmesin).

Her sahnenin sözü için anahtar = sha256(söz). Ses önce depodaki ses_arsiv/ klasöründe (önceden Manus'a
yaptırılmış sesler), sonra önbellek klasöründe aranır (SES_ONBELLEK,
varsayılan ~/.cache/ses_manus; GitHub'da actions/cache ile çalışmalar arasında korunur).
Yalnız önbellekte OLMAYAN cümleler tek bir Manus görevinde (n8n manus-ses-k8p3) seslendirilir; gelen sesler
önbelleğe yazılır. Video hata verip yeniden çalışırsa, ya da yalnız bir cümle değişirse, Manus'a yalnız
o değişen cümle gider.

Kullanım: ses_manus.sesle(sahneler, klasor, baslik) -> {no: "ses/<no>.mp3"} (klasöre göre göreli)
"""
import hashlib, json, os, shutil, sys, time, urllib.request

N8N = "https://yavuzyigit.app.n8n.cloud/webhook/"
ONBELLEK = os.environ.get("SES_ONBELLEK", os.path.expanduser("~/.cache/ses_manus"))
ARSIV = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ses_arsiv")   # depoda kalıcı: önceden Manus'a yaptırılmış sesler
UA = {"User-Agent": "yavuzyigit-video"}


def log(*a):
    print(time.strftime("%H:%M:%S"), "[ses]", *a, file=sys.stderr, flush=True)


def anahtar(metin):
    return hashlib.sha256(" ".join(str(metin).split()).encode()).hexdigest()[:32]


def _indir(url, hedef, deneme=4):
    for i in range(deneme):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r, open(hedef, "wb") as f:
                f.write(r.read())
            if os.path.getsize(hedef) > 1000:
                return True
        except Exception as e:
            if getattr(e, "code", None) == 404:
                return False
            log("indirme hata", i + 1, e)
        time.sleep(3 * (i + 1))
    return False


def _dinle(yol, soz):
    """Ses metnin tamamını okuyor mu? Sorun varsa kısa açıklama, yoksa None. Whisper yoksa denetim atlanır."""
    try:
        import ses_kontrol
    except Exception:
        return None
    try:
        r = ses_kontrol.sahne_denetle(yol, soz)
    except Exception as e:
        log("ses denetlenemedi", e); return None
    # arşive girecek ses için sıkı ölçü: tek kelime bile duyulmuyorsa (genelde kesilen ilk/son kelime) kabul edilmez
    kotu = ses_kontrol.sorunlu_mu(r) or bool(r["eksik"]) or r["benzerlik"] < 0.85
    return (f"duyulmayan {r['eksik']}, benzerlik {r['benzerlik']}") if kotu else None


def _manus_iste(eksik, baslik):
    req = urllib.request.Request(N8N + "manus-ses-k8p3", data=json.dumps({"baslik": baslik, "metinler": eksik}).encode(),
                                 headers={"Content-Type": "application/json"})
    task = json.load(urllib.request.urlopen(req, timeout=120))["manus_task_id"]
    log("Manus görevi", task, len(eksik), "cümle")
    for _ in range(120):                       # en çok 40 dk
        time.sleep(20)
        try:
            d = json.load(urllib.request.urlopen(N8N + "video-yonetmen-ses-k8p3?task=" + task, timeout=60))
        except Exception as e:
            log("durum sorgu hata", e); continue
        gelen = {int(k): v for k, v in (d.get("sesler") or {}).items()}
        if d.get("hata"):
            raise SystemExit("Manus seslendirme hata verdi (kredi bitmiş olabilir)")
        if all(m["no"] in gelen for m in eksik) and d.get("bitti", True):
            return gelen
    raise SystemExit("Manus sesleri gelmedi")


def sesle(sahneler, klasor, baslik="video"):
    os.makedirs(os.path.join(klasor, "ses"), exist_ok=True); os.makedirs(ONBELLEK, exist_ok=True)
    sonuc, eksik = {}, []
    for s in sahneler:
        no, soz = int(s["no"]), str(s.get("soz") or "").strip()
        if not soz:
            continue
        goreli = f"ses/{no}.mp3"
        ortak = next((p for p in (os.path.join(ARSIV, anahtar(soz) + ".mp3"), os.path.join(ONBELLEK, anahtar(soz) + ".mp3"))
                      if os.path.exists(p) and os.path.getsize(p) > 1000), None)
        if ortak:
            shutil.copyfile(ortak, os.path.join(klasor, goreli)); sonuc[no] = goreli
        else:
            eksik.append({"no": no, "soz": soz})
    log(f"önbellekten {len(sonuc)} ses alındı, Manus'a giden {len(eksik)} cümle")
    if not eksik:
        return sonuc
    # Manus bazen cümlenin başını/sonunu kesiyor: her yeni ses Whisper ile dinlenir (ses_kontrol), eksik okunan
    # cümle arşive GİRMEZ ve yalnız o cümleler tekrar istenir (en çok 3 tur).
    for tur in range(1, 4):
        try:
            gelen = _manus_iste(eksik, f"{baslik} (tur {tur})")
        except (Exception, SystemExit) as e:   # Manus kapalı/kredi bitti/500: ücretsiz Edge sesine geç
            log("Manus çalışmadı (%s); %d cümle ücretsiz Edge sesiyle yapılıyor" % (e, len(eksik)))
            import ses_edge
            e_ses = ses_edge.sesle(eksik, klasor)
            for m in eksik:
                sonuc[m["no"]] = e_ses[m["no"]]
            return sonuc
        kalan = []
        for m in eksik:
            goreli = f"ses/{m['no']}.mp3"; yol = os.path.join(klasor, goreli)
            if not _indir(gelen[m["no"]], yol):
                kalan.append(m); continue
            sorun = _dinle(yol, m["soz"])
            if sorun:
                log(f"sahne {m['no']} eksik okunmuş ({sorun}), tekrar istenecek"); kalan.append(m); continue
            shutil.copyfile(yol, os.path.join(ONBELLEK, anahtar(m["soz"]) + ".mp3"))
            sonuc[m["no"]] = goreli
        if not kalan:
            break
        eksik = kalan
    else:
        raise SystemExit("Manus şu cümleleri 3 denemede de eksiksiz okumadı: " + " | ".join(m["soz"] for m in eksik))
    return sonuc


if __name__ == "__main__":
    p = json.load(open(sys.argv[1])); p = p.get("plan", p) if isinstance(p, dict) else p
    print(json.dumps(sesle(p["sahneler"] if isinstance(p, dict) else p, sys.argv[2]), ensure_ascii=False))
