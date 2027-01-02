#!/usr/bin/env python3
"""Müzik ritmine kesme — video üretmeden doğrulama.

1) Bilinen tempoda (84 / 100 / 120 BPM) yapay davul parçası üretir, vuruş bulucunun tempoyu ve vuruş zamanlarını
   doğru bulduğunu ölçer.
2) Gerçekçi 30 sn'lik bir plan (kapak + 7 sahne) üzerinde hizalamayı çalıştırır: her görünen kesme vuruşa ya da
   yarım vuruşa düşmeli, eklenen toplam süre <= 2 sn olmalı.
3) Şablonun kullandığı ffmpeg komutuyla (-ss + -stream_loop) yalnız SES karışımı yapar ve kapak -> ilk sahne anında
   (0,8 sn) gerçekten vuruş olduğunu ölçer.
Katalogda gerçek parça varsa aynı kontroller onlarla da yapılır.
Kullanım: python ritim_test.py   (çıkış kodu 0 = hepsi geçti)
"""
import os, subprocess, sys, tempfile, wave

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import muzik as mz

KAPAK_SN, GECIS, SR = 0.8, 0.30, 44100
tmp = tempfile.mkdtemp(prefix="ritim_")
hatalar = []


def davul(bpm, sure=40.0, faz=0.137, trampet=False):
    """Kick her vuruşta, hi-hat yarım vuruşta, altta yumuşak akor; trampet=True ise 2. ve 4. vuruşta yüksek trampet
    (pop müzikteki gibi — bulucu yine vuruşa kilitlenmeli, ara vuruşa değil). Vuruşlar faz + k*60/bpm."""
    n = int(SR * sure); t = np.arange(n) / SR; x = 0.08 * np.sin(2 * np.pi * 220 * t) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.25 * t))
    d = 60.0 / bpm; vur = np.arange(faz, sure, d)
    for v in vur:
        i = int(v * SR); k = np.arange(min(int(0.25 * SR), n - i)) / SR
        x[i:i + len(k)] += 0.9 * np.sin(2 * np.pi * (60 + 90 * np.exp(-k * 30)) * k) * np.exp(-k * 14)
        j = int((v + d / 2) * SR); h = np.arange(min(int(0.05 * SR), max(0, n - j))) / SR
        if len(h): x[j:j + len(h)] += 0.15 * np.random.default_rng(int(v * 1000)).standard_normal(len(h)) * np.exp(-h * 80)
        if trampet and int(round((v - faz) / d)) % 2 == 1:
            m = np.arange(min(int(0.15 * SR), n - i)) / SR
            x[i:i + len(m)] += 0.7 * np.random.default_rng(int(v * 7)).standard_normal(len(m)) * np.exp(-m * 25)
    yol = os.path.join(tmp, f"davul_{bpm}{'_t' if trampet else ''}.wav")
    with wave.open(yol, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32000).astype(np.int16).tobytes())
    return yol, vur


def kontrol(ad, kosul, ayrinti):
    print(("GEÇTİ " if kosul else "HATA  ") + ad + " — " + ayrinti)
    if not kosul: hatalar.append(ad)


def plan_testi(yol, ad):
    """30 sn'lik örnek plan: kanca, harita, 2 foto, bilgi, fiyat, kapanış (konuşma süreleri + PAY)."""
    sureler = [3.4, 6.0, 3.1, 2.7, 4.2, 3.3, 5.5]
    ana = mz.vurus_analizi(yol, 60)
    bas = mz.baslangic_bul(ana["vuruslar"], KAPAK_SN)
    vur = [v - bas for v in ana["vuruslar"] if v - bas >= 0]
    yeni, r = mz.ritme_hizala(sureler, vur, KAPAK_SN, GECIS)
    v = np.array(vur); yarim = np.sort(np.concatenate([v, v[:-1] + r["donem_sn"] / 2]))
    sapmalar = [float(np.min(np.abs(yarim - g["kesme_sn"]))) * 1000 for g in r["gecisler"]]
    kontrol(f"{ad}: kesmeler ritimde", max(sapmalar) <= 45,
            f"{r['vurusta']}/{r['toplam_gecis']} tam vuruşta, {r['yarim_vurusta']} yarım vuruşta, en büyük sapma {max(sapmalar):.0f} ms")
    kontrol(f"{ad}: süre sınırı", r["eklenen_sn"] <= mz.TOPLAM_SINIR and all(a >= b for a, b in zip(yeni, sureler)),
            f"+{r['eklenen_sn']} sn eklendi, hiçbir sahne kısalmadı")
    # şablonla aynı ffmpeg girişi: -stream_loop -1 -ss <bas> ; kapak anında vuruş var mı?
    cikis = os.path.join(tmp, f"karisim_{ad}.wav")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-stream_loop", "-1", "-ss", f"{bas:.3f}", "-i", yol,
                    "-t", "12", "-ac", "1", "-ar", "22050", cikis], check=True)
    ana2 = mz.vurus_analizi(cikis, 12)
    yakin = min(abs(x - KAPAK_SN) for x in ana2["vuruslar"]) * 1000 if ana2["vuruslar"] else 9999
    kontrol(f"{ad}: kapak geçişi vuruşta", yakin <= 45, f"müzik {bas} sn'den başlıyor, 0,8 sn'ye en yakın vuruş {yakin:.0f} ms")


for bpm, tr in ((84, False), (100, False), (120, False), (96, True), (124, True)):
    yol, gercek = davul(bpm, trampet=tr)
    a = mz.vurus_analizi(yol, 40)
    kontrol(f"{bpm} BPM tempo", abs(a["bpm"] - bpm) <= 1.5, f"bulunan {a['bpm']} BPM, netlik {a['netlik']}")
    hata_ms = np.median([np.min(np.abs(np.array(a["vuruslar"]) - g)) for g in gercek[2:-2]]) * 1000
    kontrol(f"{bpm} BPM vuruş zamanı", hata_ms <= 30, f"ortanca sapma {hata_ms:.0f} ms")
    plan_testi(yol, f"{bpm}bpm{'+trampet' if tr else ''}")

for p in mz.katalog():
    plan_testi(os.path.join(mz.KLASOR, p["dosya"]), p["dosya"])
if not mz.katalog():
    print("BİLGİ  katalogda gerçek müzik yok (tools/video/muzik/katalog.json) — yalnız yapay parçalarla test edildi")

print("\nSONUÇ:", "HEPSİ GEÇTİ" if not hatalar else f"{len(hatalar)} HATA: {', '.join(hatalar)}")
sys.exit(1 if hatalar else 0)
