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


def yedek_sesle(eksik, klasor, baslik="video"):
    """Arşivde olmayan cümleler için otomatik ses: önce nova (sitenin OpenAI kapısı; kredi yoksa düşer), olmazsa
    ücretsiz Edge sesi (ses_edge, tr-TR-EmelNeural). Döner: ({no: "ses/<no>.mp3"}, sesi çıkmayan cümleler).
    Hiçbir hata programı sonlandırmaz (ses_nova kota bitince SystemExit fırlatıyor; burada yakalanır)."""
    sonuc, kalan = {}, list(eksik)
    for ad in ("nova", "edge"):
        if not kalan:
            break
        try:
            if ad == "nova":
                import ses_nova
                r = ses_nova.sesle([{"no": m["no"], "soz": m["soz"]} for m in kalan], klasor, baslik)
            else:
                import ses_edge
                r = {}
                for m in kalan:      # Edge cümle cümle: biri düşerse ötekiler yine okunur
                    try:
                        r.update(ses_edge.sesle([{"no": m["no"], "soz": m["soz"]}], klasor))
                    except BaseException as e:  # noqa: BLE001
                        if isinstance(e, KeyboardInterrupt): raise
                        log(f"edge sesi üretilemedi ({str(e)[:100]}): {m['soz']}")
        except BaseException as e:  # noqa: BLE001
            if isinstance(e, KeyboardInterrupt): raise
            log(f"{ad} sesi kullanılamadı: {str(e)[:160]}")
            continue
        for no, goreli in r.items():
            y = os.path.join(klasor, goreli)
            if os.path.exists(y) and os.path.getsize(y) > 1000:
                sonuc[int(no)] = goreli
        once = len(kalan)
        kalan = [m for m in kalan if int(m["no"]) not in sonuc]
        log(f"{ad}: {once - len(kalan)} cümle seslendirildi, kalan {len(kalan)}")
    return sonuc, kalan


def sesle(sahneler, klasor, baslik="video"):
    # Varsayılan ses Manus (arşivdeki sesler). OpenAI "nova" denendi, beğenilmedi; istenirse SES_MOTORU=nova.
    if os.environ.get("SES_MOTORU", "manus") == "nova":
        yedek, kalan = yedek_sesle([{"no": int(s["no"]), "soz": str(s.get("soz") or "").strip()} for s in sahneler
                                    if str(s.get("soz") or "").strip()], klasor, baslik)
        if not kalan:
            return yedek
        log(f"nova/Edge {len(kalan)} cümleyi okuyamadı; Manus arşivine bakılıyor")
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
    log(f"önbellekten {len(sonuc)} ses alındı, eksik {len(eksik)} cümle")
    if not eksik:
        return sonuc
    # n8n kapandı (Kasım 2026): Manus'a otomatik görev gönderilemiyor. Eksik cümleler listelenir;
    # Coşkun Bey Manus'ta seslendirtip verir, ses_arsiv'e eklenir (ses_ekle.py), iş yeniden çalıştırılır.
    if os.environ.get("MANUS_N8N") != "1":
        json.dump(eksik, open(os.path.join(klasor, "eksik_sesler.json"), "w"), ensure_ascii=False, indent=1)
        ozet = os.environ.get("GITHUB_STEP_SUMMARY")
        metin = "\n".join(f"{i}. {m['soz']}" for i, m in enumerate(eksik, 1))
        if ozet:
            open(ozet, "a").write(f"## Eksik Manus sesleri ({len(eksik)})\n\n{metin}\n")
        print("EKSİK MANUS SESLERİ:\n" + metin, flush=True)
        # Video durmasın (Kasım 2026'da günlük video bir hafta bu yüzden durdu): eksikler nova/Edge ile okunur.
        # Liste yine yazılır; Manus'ta seslendirilip arşive eklenince sonraki videolar Manus sesiyle çıkar.
        yedek, kalan = yedek_sesle(eksik, klasor, baslik)
        sonuc.update(yedek)
        if kalan:
            raise SystemExit(f"EKSİK SES: {len(kalan)} cümle ne arşivde ne de otomatik seslendirilebildi (eksik_sesler.json)")
        log(f"eksik {len(eksik)} cümle yedek sesle okundu (nova/Edge); video Manus dışı ses içerir")
        return sonuc
    # Manus bazen cümlenin başını/sonunu kesiyor: her yeni ses Whisper ile dinlenir (ses_kontrol), eksik okunan
    # cümle arşive GİRMEZ ve yalnız o cümleler tekrar istenir (en çok 3 tur).
    for tur in range(1, 4):
        gelen = _manus_iste(eksik, f"{baslik} (tur {tur})")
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
