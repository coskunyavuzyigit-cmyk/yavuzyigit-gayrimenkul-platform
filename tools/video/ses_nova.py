#!/usr/bin/env python3
"""Seslendirme: OpenAI "nova" sesi (Yönetmen kuralı 13), sitenin /api/public/seslendir kapısı üzerinden.

OpenAI anahtarı yalnız Cloudflare'de durur; burada GitHub OIDC kimlik belgesiyle istenir (iş akışında
`permissions: id-token: write` gerekir). Aynı cümle bir daha üretilmez: önbellek SES_ONBELLEK
(varsayılan ~/.cache/ses_nova; GitHub'da actions/cache ile korunur). Her yeni ses Whisper ile dinlenir
(ses_manus._dinle); eksik okunan cümle en çok 3 kez yeniden istenir.

Kullanım: ses_nova.sesle(sahneler, klasor, baslik) -> {no: "ses/<no>.mp3"} (klasöre göre göreli)
Komut satırı: python ses_nova.py is.json klasor
"""
import hashlib, json, os, shutil, sys, time, urllib.request

KAPI = os.environ.get("SESLENDIR_URL", "https://yavuzyigitgayrimenkul.com/api/public/seslendir")
SES = os.environ.get("NOVA_SES", "nova")
HIZ = float(os.environ.get("NOVA_HIZ", "1.0"))
TALIMAT = os.environ.get("NOVA_TALIMAT", "")          # boşsa sitedeki varsayılan talimat (samimi emlak danışmanı)
ONBELLEK = os.environ.get("SES_ONBELLEK", os.path.expanduser("~/.cache/ses_nova"))
_jeton = {"deger": None, "zaman": 0.0}


def log(*a):
    print(time.strftime("%H:%M:%S"), "[ses]", *a, file=sys.stderr, flush=True)


def anahtar(metin):
    return hashlib.sha256(f"{SES}|{HIZ}|{TALIMAT}|{' '.join(str(metin).split())}".encode()).hexdigest()[:32]


def _oidc():
    """GitHub OIDC kimlik belgesi (5 dk'da bir yenilenir)."""
    if _jeton["deger"] and time.time() - _jeton["zaman"] < 300:
        return _jeton["deger"]
    url, tok = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not url or not tok:
        raise SystemExit("Seslendirme için GitHub OIDC gerekli (iş akışında permissions: id-token: write)")
    req = urllib.request.Request(url + "&audience=gunluk-yukle", headers={"Authorization": "bearer " + tok})
    _jeton["deger"] = json.load(urllib.request.urlopen(req, timeout=30))["value"]; _jeton["zaman"] = time.time()
    return _jeton["deger"]


def _uret(metin, hedef):
    govde = {"metin": metin, "ses": SES, "hiz": HIZ}
    if TALIMAT:
        govde["talimat"] = TALIMAT
    for deneme in range(5):
        try:
            req = urllib.request.Request(KAPI, data=json.dumps(govde).encode(), method="POST", headers={
                "Authorization": "Bearer " + _oidc(), "Content-Type": "application/json", "User-Agent": "yavuzyigit-video"})
            with urllib.request.urlopen(req, timeout=120) as r, open(hedef + ".tmp", "wb") as f:
                f.write(r.read())
            if os.path.getsize(hedef + ".tmp") > 1000:
                os.replace(hedef + ".tmp", hedef); return
        except Exception as e:
            ayrinti = ""
            try: ayrinti = e.read().decode()[:200]  # type: ignore[attr-defined]
            except Exception: pass
            log("seslendirme hata", deneme + 1, e, ayrinti)
            if getattr(e, "code", None) in (400, 401, 403):
                break
        time.sleep(4 * (deneme + 1))
    raise SystemExit("Seslendirme yapılamadı: " + metin[:60])


def sesle(sahneler, klasor, baslik="video"):
    try:
        from ses_manus import _dinle
    except Exception:
        _dinle = lambda yol, soz: None  # noqa: E731
    os.makedirs(os.path.join(klasor, "ses"), exist_ok=True); os.makedirs(ONBELLEK, exist_ok=True)
    sonuc, yeni = {}, 0
    for s in sahneler:
        no, soz = int(s["no"]), str(s.get("soz") or "").strip()
        if not soz:
            continue
        goreli = f"ses/{no}.mp3"; hedef = os.path.join(klasor, goreli)
        ortak = os.path.join(ONBELLEK, anahtar(soz) + ".mp3")
        if not (os.path.exists(ortak) and os.path.getsize(ortak) > 1000):
            for tur in range(1, 4):
                _uret(soz, ortak + ".yeni")
                sorun = _dinle(ortak + ".yeni", soz)
                if not sorun:
                    os.replace(ortak + ".yeni", ortak); yeni += 1; break
                log(f"sahne {no} eksik okunmuş ({sorun}), tekrar (tur {tur})")
            else:
                os.replace(ortak + ".yeni", ortak)   # 3 turda da tam değilse son hali kullanılır; render ses kontrolü uyarır
                log(f"sahne {no}: 3 denemede tam okunmadı, son ses kullanıldı")
        shutil.copyfile(ortak, hedef); sonuc[no] = goreli
    log(f"{baslik}: {len(sonuc)} sahne sesi hazır ({yeni} yeni üretildi, ses: {SES})")
    return sonuc


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    p = json.load(open(sys.argv[1])); p = p.get("plan", p) if isinstance(p, dict) else p
    print(json.dumps(sesle(p["sahneler"] if isinstance(p, dict) else p, sys.argv[2]), ensure_ascii=False))
