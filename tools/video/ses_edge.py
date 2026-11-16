#!/usr/bin/env python3
"""Ücretsiz seslendirme (Microsoft Edge sinir ağı sesi, tr-TR-EmelNeural): Manus yerine.

Her sahnenin sözünü ayrı MP3 yapar; aynı söz daha önce yapıldıysa (aynı klasörde ya da ortak önbellekte)
yeniden üretmez. Anahtar, kredi, hesap gerekmez.
Kullanım (kod içinden): ses_edge.sesle(sahneler, klasor) -> {no: "ses/<no>.mp3"}  (klasöre göre göreli yol)
Komut satırı: python ses_edge.py plan.json klasor   (plan.json: {"plan": {"sahneler": [...]}} ya da sahne listesi)
"""
import asyncio, hashlib, json, os, shutil, ssl, sys

SES = os.environ.get("EDGE_SES", "tr-TR-EmelNeural")
HIZ = os.environ.get("EDGE_HIZ", "-5%")          # Manus sesi gibi sakin, acelesiz
ONBELLEK = os.environ.get("SES_ONBELLEK", os.path.expanduser("~/.cache/ses_onbellek"))


def _ssl_ayarla():
    """Kurumsal/vekil sunucu sertifikası varsa edge-tts'e tanıt (GitHub'da gerek yok)."""
    import edge_tts.communicate as c
    for yol in (os.environ.get("SSL_CERT_FILE", ""), os.path.expanduser("~/.ccr/ca-bundle.crt")):
        if yol and os.path.exists(yol):
            c._SSL_CTX = ssl.create_default_context(cafile=yol)
            return


def anahtar(metin):
    return hashlib.sha256(f"{SES}|{HIZ}|{' '.join(str(metin).split())}".encode()).hexdigest()[:24]


async def _uret(metin, hedef):
    import edge_tts
    for deneme in range(4):
        try:
            await edge_tts.Communicate(metin, SES, rate=HIZ).save(hedef + ".tmp")
            if os.path.getsize(hedef + ".tmp") > 2000:
                os.replace(hedef + ".tmp", hedef)
                return
        except Exception as e:  # ağ kesintisi: bekle, tekrar dene
            print("edge-tts hata", deneme + 1, e, file=sys.stderr)
        await asyncio.sleep(3 * (deneme + 1))
    raise RuntimeError("Seslendirme yapılamadı: " + metin[:60])


def sesle(sahneler, klasor):
    _ssl_ayarla()
    os.makedirs(os.path.join(klasor, "ses"), exist_ok=True); os.makedirs(ONBELLEK, exist_ok=True)
    sonuc = {}

    async def hepsi():
        for s in sahneler:
            no, metin = int(s["no"]), str(s.get("soz") or "").strip()
            if not metin:
                continue
            goreli = f"ses/{no}.mp3"; hedef = os.path.join(klasor, goreli)
            ortak = os.path.join(ONBELLEK, anahtar(metin) + ".mp3")
            if not os.path.exists(ortak):
                await _uret(metin, ortak)
            shutil.copyfile(ortak, hedef)
            sonuc[no] = goreli
    asyncio.run(hepsi())
    return sonuc


if __name__ == "__main__":
    p = json.load(open(sys.argv[1])); p = p.get("plan", p) if isinstance(p, dict) else p
    sahneler = p["sahneler"] if isinstance(p, dict) else p
    print(json.dumps(sesle(sahneler, sys.argv[2]), ensure_ascii=False))
