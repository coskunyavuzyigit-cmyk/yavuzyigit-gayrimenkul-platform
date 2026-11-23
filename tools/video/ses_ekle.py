#!/usr/bin/env python3
"""Manus'ta elle seslendirilen cümleleri ses arşivine (ses_arsiv/) ekler.

n8n kapandığı için (Kasım 2026) Manus'a otomatik görev gidemiyor. Video işi eksik cümleleri listeler
(eksik_sesler.json, iş özeti); Coşkun Bey bunları Manus'ta seslendirtir, dosyalar buraya eklenir ve
aynı iş kimliğiyle video yeniden çalıştırılır (plan korunur, sesler arşivden gelir).

Kullanım:
  python ses_ekle.py --liste eksik_sesler.json 1.mp3 2.mp3 ...   # dosyalar listedeki sırayla
  python ses_ekle.py --cumle "Fiyatı beş milyon lira." ses.mp3     # tek cümle
Her ses Whisper ile dinlenir (kurulu ise); eksik okunan uyarı verir ama --zorla ile yine eklenir.
"""
import argparse, json, os, sys

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import ses_manus  # noqa: E402
from ses_doldur import arsive_koy  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--liste")
    ap.add_argument("--cumle")
    ap.add_argument("--zorla", action="store_true")
    ap.add_argument("dosyalar", nargs="+")
    a = ap.parse_args()
    if a.liste:
        cumleler = [m["soz"] if isinstance(m, dict) else str(m) for m in json.load(open(a.liste))]
    elif a.cumle:
        cumleler = [a.cumle]
    else:
        sys.exit("--liste ya da --cumle ver")
    if len(cumleler) != len(a.dosyalar):
        sys.exit(f"{len(cumleler)} cümle ama {len(a.dosyalar)} dosya")
    for soz, yol in zip(cumleler, a.dosyalar):
        sorun = ses_manus._dinle(yol, soz)
        if sorun and not a.zorla:
            print(f"ATLANDI (eksik okunmuş: {sorun}): {soz}")
            continue
        arsive_koy(soz, yol)
        print(f"eklendi: {ses_manus.anahtar(soz)}.mp3  {soz}")


if __name__ == "__main__":
    main()
