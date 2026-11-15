#!/usr/bin/env python3
"""Seslendirme denetimi (açık kaynak: faster-whisper, MIT lisansı).

Her sahne sesini yazıya çevirir, senaryodaki sözle karşılaştırır:
  - atlanan / yanlış okunan kelime ve sayıları bulur
  - kelime zamanlarını verir (şablondaki altyazı tam sesle eşzamanlı akar)

Kullanım (komut satırı):  ses_kontrol.py is.json [--cikis ses_kontrol.json]
Kod içinden:              sahne_denetle(mp3_yolu, soz) -> {"duyulan", "benzerlik", "eksik", "kelimeler"}
Model: WHISPER_MODEL ortam değişkeni (varsayılan "small"; CPU'da int8).
"""
import difflib, json, os, re, sys, unicodedata

_model = None


def model():
    global _model
    if _model is None:
        from faster_whisper import WhisperModel
        _model = WhisperModel(os.environ.get("WHISPER_MODEL", "small"), device="cpu", compute_type="int8")
    return _model


def sade(metin):
    """Karşılaştırma için: küçük harf, noktalama yok, Türkçe harfler korunur."""
    m = unicodedata.normalize("NFC", metin).replace("I", "ı").replace("İ", "i").lower()
    return [k for k in re.split(r"[^\wçğıöşü]+", m) if k]


BIR = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"]
ON = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"]


def _uc(n):
    y, o, b = n // 100, (n % 100) // 10, n % 10
    return " ".join(x for x in [("yüz" if y == 1 else (BIR[y] + " yüz" if y else "")), ON[o], BIR[b]] if x)


def sayi_yaz(n):
    """Tam sayıyı Türkçe okunuşuna çevirir (Whisper rakam yazar, senaryo yazıyla)."""
    if n == 0: return "sıfır"
    p = []
    for bolen, ad in ((10 ** 9, "milyar"), (10 ** 6, "milyon"), (1000, "bin")):
        k, n = divmod(n, bolen)
        if k: p.append("bin" if (ad == "bin" and k == 1) else f"{_uc(k)} {ad}")
    if n: p.append(_uc(n))
    return " ".join(p)


def rakamlari_yaz(metin):
    metin = re.sub(r"%\s*(\d)", r"yüzde \1", metin)          # "%40" -> "yüzde 40"
    # Whisper bazen binlik ayracını boşlukla yazar: "2 .900 .000" -> "2.900.000"
    metin = re.sub(r"(?<=\d)\s*[.,]\s*(?=\d{3}(?!\d))", ".", metin)
    metin = re.sub(r"(?<=\d)\s+(?=\d{3}(?!\d))", ".", metin)
    return re.sub(r"\d[\d.]*", lambda m: " " + sayi_yaz(int(m.group(0).replace(".", ""))) + " ", metin)


def ses_oku(yol):
    """ffmpeg ile 16 kHz tek kanal (PyAV sürüm bağımlılığı olmasın)."""
    import subprocess, numpy as np
    ham = subprocess.run(["ffmpeg", "-v", "error", "-i", yol, "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(ham, np.int16).astype(np.float32) / 32768.0


def sahne_denetle(yol, soz):
    # senaryo ipucu olarak VERİLMEZ: amaç Manus'un gerçekte ne okuduğunu tarafsız duymak
    parcalar, _ = model().transcribe(ses_oku(yol), language="tr", word_timestamps=True, beam_size=5, vad_filter=False)
    kelimeler = []
    for p in parcalar:
        for w in (p.words or []):
            kelimeler.append({"w": w.word.strip(), "b": round(float(w.start), 3), "e": round(float(w.end), 3)})
    duyulan = " ".join(k["w"] for k in kelimeler).strip()
    # karşılaştırma harf düzeyinde: Whisper'ın kelime bölme/birleştirme ve küçük yazım farkları sorun sayılmaz
    a, b = sade(rakamlari_yaz(soz)), sade(rakamlari_yaz(duyulan))   # senaryoda da rakam olabilir ("430 metrekare")
    ha, hb = "".join(a), "".join(b)
    benzerlik = difflib.SequenceMatcher(None, ha, hb).ratio()
    eksik = []; agir = []
    for k in a:
        if len(k) < 3 or k in hb: continue
        en_iyi = max((difflib.SequenceMatcher(None, k, hb[i:i + len(k)]).ratio() for i in range(max(1, len(hb) - len(k) + 1))), default=0)
        if en_iyi < (0.66 if len(k) <= 4 else 0.7): eksik.append(k)   # kısa kelimede tek harf farkı (cam/can) Whisper hatasıdır
        if en_iyi < 0.6: agir.append(k)                               # gerçekten okunmamış kelime (karasu/karısı gibi yakın duyumlar değil)
    # senaryodaki kelimeleri (doğru yazımıyla) Whisper zamanlarına yay → altyazı için
    zaman = []
    ks = soz.split()
    if kelimeler and ks:
        for i, k in enumerate(ks):
            j = min(len(kelimeler) - 1, int(i * len(kelimeler) / len(ks)))
            j2 = min(len(kelimeler) - 1, int((i + 1) * len(kelimeler) / len(ks)) - 1)
            zaman.append({"w": k, "b": kelimeler[j]["b"], "e": kelimeler[max(j, j2)]["e"]})
    return {"duyulan": duyulan, "benzerlik": round(benzerlik, 3), "eksik": eksik, "agir_eksik": agir, "kelimeler": zaman}


def sorunlu_mu(r):
    """Gerçek eksik: harf benzerliği düşük ya da senaryodan en az 2 kelime duyulmamış."""
    # Hiçbir kelime eksik değilse benzerlik sınırı esnek (0.70): Whisper'ın yazım farkı tek başına hata sayılmaz
    sinir = 0.70 if not r["eksik"] else 0.80
    return r["benzerlik"] < sinir or len(r.get("agir_eksik", r["eksik"])) >= 2 or len(r["eksik"]) >= 4


def main():
    import argparse, urllib.request, tempfile
    ap = argparse.ArgumentParser(); ap.add_argument("is_"); ap.add_argument("--cikis", default="")
    a = ap.parse_args()
    job = json.load(open(a.is_, encoding="utf-8"))
    tmp = tempfile.mkdtemp(prefix="sesk_"); sonuc = []
    for s in job["sahneler"]:
        yol = s["ses"]
        if yol.startswith("http"):
            yerel = os.path.join(tmp, f"s{s['no']}.mp3"); urllib.request.urlretrieve(yol, yerel); yol = yerel
        r = sahne_denetle(yol, s["soz"]); r["no"] = s["no"]; r["soz"] = s["soz"]
        sonuc.append(r)
        print(f"{s['no']}: benzerlik {r['benzerlik']:.2f} eksik={r['eksik']} | {r['duyulan']}")
    sorunlu = [r["no"] for r in sonuc if sorunlu_mu(r)]
    cikti = {"sahneler": sonuc, "sorunlu": sorunlu}
    if a.cikis: json.dump(cikti, open(a.cikis, "w"), ensure_ascii=False, indent=1)
    print("SORUNLU SAHNELER:", sorunlu or "yok")
    sys.exit(4 if sorunlu else 0)


if __name__ == "__main__":
    main()
