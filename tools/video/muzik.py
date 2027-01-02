#!/usr/bin/env python3
"""Müzik kütüphanesi + müzik ritmine kesme (Reel-E esinli).

Görevler
- muzik/katalog.json'daki parçalardan ilana uygun olanı seçer (konut -> sakin/lüks, arsa -> enerjik/ilham).
- Parçanın vuruşlarını bulur (numpy + ffmpeg; librosa gerekmez).
- Müziği, kapaktan ilk sahneye geçiş tam bir vuruşa düşecek şekilde başlatır.
- Her sahne geçişinin ORTASINI (çapraz geçişin görünen kesme anı) bir vuruşa ya da yarım vuruşa denk getirir.
  Sahneler yalnız UZATILIR (konuşma asla kesilmez); bir geçişte en çok MAKS_UZATMA sn, toplamda TOPLAM_SINIR sn.
- Her video için ölçülebilir rapor verir (geçiş başına vuruştan sapma, ms).

Komut satırı (video üretmez):
  python muzik.py analiz            -> katalogdaki her parçanın tempo, vuruş netliği, süre, ses seviyesi raporu
  python muzik.py analiz dosya.mp3  -> tek dosya
"""
import json, os, subprocess, sys, zlib

import numpy as np

BURADA = os.path.dirname(os.path.abspath(__file__))
KLASOR = os.path.join(BURADA, "muzik")
KATALOG = os.path.join(KLASOR, "katalog.json")

TEMPO_ARALIK = (70, 160)      # BPM
MIN_NETLIK = 1.6              # vuruş netliği (otokorelasyon tepe / ortalama); altı = ritmi belirsiz parça, kullanılmaz
MAKS_UZATMA = 0.45            # bir geçişte en çok uzatma (sn)
TOPLAM_SINIR = 2.0            # bir videoda ritim için eklenen toplam süre sınırı (sn)
TOLERANS = 0.04               # bu kadar yakınsa zaten vuruşta sayılır (sn) ~ 1 kare


# ---------------------------------------------------------------- vuruş bulma
def _ham_ses(yol, sure, sr=22050, bas=0.0):
    ham = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{bas:.3f}", "-stream_loop", "-1", "-i", yol, "-t", f"{sure:.1f}",
                          "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(ham, np.float32)


def baslangic_zarfi(x, sr=22050, hop=256, n=1024):
    """Vuruş başlangıç gücü (onset). Log aralıklı 36 frekans bandı, her bant eşit ağırlıkta (yüksek frekanslı
    zil/hi-hat bas davulu bastırmasın) + bas bandına (40–180 Hz, davul) ek ağırlık.
    -> (zarf, saniyedeki kare sayısı, zaman kayması sn)"""
    kare = np.lib.stride_tricks.sliding_window_view(x, n)[::hop] * np.hanning(n)
    guc = np.abs(np.fft.rfft(kare, axis=1)) ** 2
    f = np.fft.rfftfreq(n, 1 / sr)
    sinir = np.geomspace(35, min(11000, sr / 2 - 1), 37)
    bant = np.stack([guc[:, (f >= a) & (f < b)].sum(1) for a, b in zip(sinir[:-1], sinir[1:])], 1)
    logb = np.log1p(1000 * bant / (bant.max() + 1e-12))
    aki = np.maximum(0, np.diff(logb, axis=0))
    bas = (sinir[:-1] >= 40) & (sinir[:-1] < 180)
    z = aki.mean(1) + aki[:, bas].mean(1)
    z = (z - z.mean()) / (z.std() + 1e-9)
    # aki[i] = kare(i+1) - kare(i); darbe pencerenin ortasına girdiğinde en büyük -> zaman = (i+1)*hop/sr + n/(2*sr)
    return z, sr / hop, hop / sr + n / (2 * sr)


def vurus_analizi(yol, sure=60.0):
    """-> dict(bpm, donem_sn, vuruslar[sn], netlik). Bantlı başlangıç zarfı + otokorelasyonla tempo + en güçlü faz."""
    sr = 22050
    x = _ham_ses(yol, sure, sr)
    if len(x) < sr * 4:
        return {"bpm": 0, "donem_sn": 0, "vuruslar": [], "netlik": 0}
    aki, fps, kayma = baslangic_zarfi(x, sr)
    ac = np.correlate(aki, aki, "full")[len(aki) - 1:]
    lo, hi = int(fps * 60 / TEMPO_ARALIK[1]), int(fps * 60 / TEMPO_ARALIK[0])
    d0 = lo + int(np.argmax(ac[lo:hi]))
    netlik = float(ac[d0] / (np.abs(ac[lo:hi]).mean() + 1e-9))
    en, en_p, en_f = -1e9, float(d0), 0.0
    for p_ in np.arange(d0 - 1.5, d0 + 1.5, 0.02):            # kesirli dönem: uzun videoda ızgara kaymasın
        k_ = np.arange(int(len(aki) / p_))
        for f_ in np.arange(0, p_, 0.5):
            idx = np.round(f_ + k_ * p_).astype(int); idx = idx[idx < len(aki)]
            t_ = aki[idx].sum()
            if t_ > en:
                en, en_p, en_f = t_, p_, f_
    vur = [float(max(0.0, (en_f + k * en_p) / fps + kayma)) for k in range(int((len(aki) - en_f) / en_p) + 1)]
    return {"bpm": round(60 * fps / en_p, 1), "donem_sn": en_p / fps, "vuruslar": vur, "netlik": round(netlik, 2)}


def vurus_zamanlari(yol, sure):
    """Geriye uyum: eski sablon çağrısı."""
    return vurus_analizi(yol, sure)["vuruslar"]


def ses_seviyesi(yol):
    out = subprocess.run(["ffmpeg", "-i", yol, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    ort = next((float(l.split(":")[1].split()[0]) for l in out.splitlines() if "mean_volume" in l), None)
    return ort


def sure_sn(yol):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", yol]).strip())


# ---------------------------------------------------------------- katalog ve seçim
def katalog():
    if not os.path.exists(KATALOG):
        return []
    try:
        liste = json.load(open(KATALOG, encoding="utf-8")).get("parcalar", [])
    except Exception as e:
        print("müzik kataloğu okunamadı:", e); return []
    return [p for p in liste if p.get("dosya") and os.path.exists(os.path.join(KLASOR, p["dosya"])) and p.get("aktif", True)]


def stil_bul(ilan, plan_stil=None):
    """Yönetmen bir stil seçtiyse o; yoksa mülk türünden: konut/villa -> sakin + lüks, arsa -> enerjik + ilham."""
    if plan_stil:
        return [plan_stil]
    konut = bool(ilan.get("alt_tur")) or ilan.get("category") in ("ev", "arsa-ev", "daire", "villa")
    return ["luks", "sakin"] if konut else ["enerjik", "ilham"]


def sec(ilan, plan_stil=None, anahtar=""):
    """Uygun parçalardan birini seçer; aynı ilan hep aynı parçayı alır, farklı ilanlar farklı parçalara dağılır."""
    parcalar = katalog()
    if not parcalar:
        return None
    stiller = stil_bul(ilan, plan_stil)
    uygun = [p for p in parcalar if set(p.get("stil", [])) & set(stiller)] or parcalar
    uygun.sort(key=lambda p: p["dosya"])
    p = uygun[zlib.crc32(str(anahtar or ilan.get("id") or "").encode()) % len(uygun)]
    return dict(p, yol=os.path.join(KLASOR, p["dosya"]))


# ---------------------------------------------------------------- ritme hizalama
def baslangic_bul(vuruslar, kapak_sn):
    """Müziği nereden başlatalım ki kapak -> ilk sahne geçişi (kapak_sn) tam bir vuruşa düşsün."""
    aday = [v for v in vuruslar if v >= kapak_sn]
    return round(aday[0] - kapak_sn, 3) if aday else 0.0


def ritme_hizala(sureler, vuruslar, kapak_sn, gecis, maks=MAKS_UZATMA, toplam_sinir=TOPLAM_SINIR):
    """sureler: sahne süreleri (sn). vuruslar: video zamanına çevrilmiş vuruşlar (müzik başlangıcı düşülmüş).
    Görünen kesme anı = sonraki sahnenin başı + gecis/2. Önce tam vuruş, olmazsa yarım vuruş hedeflenir.
    -> (yeni_sureler, rapor)"""
    s = list(sureler)
    if len(vuruslar) < 4:
        return s, {"durum": "vurus_yok", "gecisler": []}
    v = np.array(vuruslar)
    donem = float(np.median(np.diff(v)))
    yarim = np.sort(np.concatenate([v, v[:-1] + donem / 2]))
    eklenen, rapor = 0.0, []
    for i in range(1, len(s)):
        kesme = kapak_sn + sum(x - gecis for x in s[:i]) + gecis / 2
        hedef, tur = None, None
        tam = v[v >= kesme - TOLERANS]
        if len(tam) and tam[0] - kesme <= maks:
            hedef, tur = float(tam[0]), "vurus"
        else:
            yv = yarim[yarim >= kesme - TOLERANS]
            if len(yv) and yv[0] - kesme <= maks:
                hedef, tur = float(yv[0]), "yarim"
        ek = max(0.0, (hedef - kesme)) if hedef is not None else 0.0
        if hedef is not None and eklenen + ek > toplam_sinir:
            hedef, tur, ek = None, "sinir", 0.0
        s[i - 1] += ek; eklenen += ek
        yeni = kesme + ek
        sapma = float(np.min(np.abs(v - yeni)))
        rapor.append({"gecis": i, "kesme_sn": round(yeni, 3), "tur": tur or "kacti", "uzatma_ms": int(ek * 1000),
                      "vurustan_sapma_ms": int(sapma * 1000)})
    tam_sayi = sum(1 for r in rapor if r["vurustan_sapma_ms"] <= TOLERANS * 1000)
    yarim_sayi = sum(1 for r in rapor if r["tur"] == "yarim")
    return s, {"durum": "tamam", "donem_sn": round(donem, 3), "eklenen_sn": round(eklenen, 2),
               "vurusta": tam_sayi, "yarim_vurusta": yarim_sayi, "toplam_gecis": len(rapor), "gecisler": rapor}


# ---------------------------------------------------------------- komut satırı
def analiz(dosyalar=None):
    if dosyalar:
        hedef = [{"dosya": os.path.basename(d), "yol": d} for d in dosyalar]
    else:
        hedef = [dict(p, yol=os.path.join(KLASOR, p["dosya"])) for p in katalog()]
        if not hedef:
            print(f"Katalogda parça yok: {KATALOG}"); return 1
    hata = 0
    for p in hedef:
        a = vurus_analizi(p["yol"])
        d, db = sure_sn(p["yol"]), ses_seviyesi(p["yol"])
        ok = TEMPO_ARALIK[0] <= a["bpm"] <= TEMPO_ARALIK[1] and a["netlik"] >= MIN_NETLIK and d >= 30
        hata += 0 if ok else 1
        print(f"{'UYGUN ' if ok else 'RED   '} {p['dosya']:<40} {a['bpm']:>6} BPM  netlik {a['netlik']:>5}  "
              f"{d:>5.1f} sn  ort. ses {db} dB  stil {p.get('stil', '-')}")
    return 1 if hata else 0


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "analiz":
        sys.exit(analiz(sys.argv[2:]))
    print(__doc__)
