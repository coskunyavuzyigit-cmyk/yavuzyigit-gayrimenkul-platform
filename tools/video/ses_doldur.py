#!/usr/bin/env python3
"""Ses arşivini önceden doldurur: verilen cümleleri Manus'a 20'şer gönderir, Whisper ile dinleyip ses_arsiv'e koyar.

Amaç: günlük/ilan videoları çalışırken Manus'u beklememek ve kredi harcamamak. Arşivde olan cümle atlanır,
yarıda kalırsa aynı komut kaldığı yerden devam eder. Eksik okunan ses arşive girmez, o cümle tekrar istenir.

Kullanım:
  python ses_doldur.py --gunluk              # günlük video akışının bütün cümleleri (gunluk_cumleler.py)
  python ses_doldur.py --dosya eksik.json    # kendi listen (cümle dizisi)
  python ses_doldur.py --gunluk --en-fazla 40   # bu çalışmada en çok 40 cümle hazırla
"""
import argparse, json, os, shutil, sys, time

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import ses_manus  # noqa: E402

ARSIV = os.path.join(V, "ses_arsiv")
LISTE = os.path.join(ARSIV, "cumleler.json")
GRUP = 20          # n8n tarafı tek görevde en çok 20 cümle alıyor


def arsivde(soz):
    y = os.path.join(ARSIV, ses_manus.anahtar(soz) + ".mp3")
    return os.path.exists(y) and os.path.getsize(y) > 1000


def arsive_koy(soz, yol):
    shutil.copyfile(yol, os.path.join(ARSIV, ses_manus.anahtar(soz) + ".mp3"))
    liste = json.load(open(LISTE)) if os.path.exists(LISTE) else {}
    liste[ses_manus.anahtar(soz)] = soz
    json.dump(liste, open(LISTE, "w"), ensure_ascii=False, indent=1)


def doldur(cumleler, en_fazla=None, gecici="/tmp/ses_doldur"):
    os.makedirs(ARSIV, exist_ok=True); os.makedirs(gecici, exist_ok=True)
    kalan = [s for s in dict.fromkeys(cumleler) if s.strip() and not arsivde(s)]
    if en_fazla: kalan = kalan[:en_fazla]
    print(f"{len(cumleler)} cümle verildi, {len(kalan)} tanesi arşivde yok", flush=True)
    eklenen, basarisiz = 0, []
    for i in range(0, len(kalan), GRUP):
        grup = kalan[i:i + GRUP]
        istek = [{"no": n + 1, "soz": s} for n, s in enumerate(grup)]
        print(f"--- grup {i // GRUP + 1}: {len(grup)} cümle", flush=True)
        for tur in range(1, 4):
            try:
                gelen = ses_manus._manus_iste(istek, f"ses arşivi {i // GRUP + 1}.{tur}")
            except SystemExit as e:
                print("Manus hatası:", e, flush=True)
                print(f"DURDU — {eklenen} ses eklendi. Manus düzelince aynı komutu çalıştır, kaldığı yerden devam eder.")
                return eklenen, [m["soz"] for m in istek] + kalan[i + GRUP:]
            tekrar = []
            for m in istek:
                yol = os.path.join(gecici, f"{m['no']}.mp3")
                if not ses_manus._indir(gelen.get(m["no"], ""), yol):
                    tekrar.append(m); continue
                sorun = ses_manus._dinle(yol, m["soz"])
                if sorun:
                    print(f"  eksik okunmuş ({sorun}): {m['soz'][:60]}", flush=True)
                    tekrar.append(m); continue
                arsive_koy(m["soz"], yol); eklenen += 1
            if not tekrar:
                break
            istek = tekrar
            print(f"  {len(tekrar)} cümle tekrar istenecek", flush=True)
        else:
            basarisiz += [m["soz"] for m in istek]
        time.sleep(5)
    print(f"BİTTİ — arşive {eklenen} yeni ses eklendi; {len(basarisiz)} cümle 3 denemede de olmadı", flush=True)
    return eklenen, basarisiz


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--gunluk", action="store_true", help="günlük video akışının bütün cümleleri")
    ap.add_argument("--dosya", help="cümle listesi (JSON dizi)")
    ap.add_argument("--en-fazla", type=int, default=None)
    a = ap.parse_args()
    c = []
    if a.gunluk:
        import gunluk_cumleler
        for r in gunluk_cumleler.ilanlar(): c += gunluk_cumleler.cumleler(r)
    if a.dosya:
        c += json.load(open(a.dosya))
    if not c: sys.exit("cümle yok: --gunluk ya da --dosya ver")
    eklenen, kalan = doldur(c, a.en_fazla)
    if kalan: json.dump(kalan, open("/tmp/ses_kalan.json", "w"), ensure_ascii=False, indent=1)
