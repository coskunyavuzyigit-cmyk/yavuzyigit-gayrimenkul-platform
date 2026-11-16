#!/usr/bin/env python3
"""Bekleyen tek Manus seslendirme görevini (ses_arsiv/bekleyen_manus*.json) alıp ses arşivine koyar.

Coşkun Bey Manus'ta görevi tamamlatınca çalıştırılır:  python ses_al.py
Her ses Whisper ile dinlenir (ses_manus._dinle); eksik okunan arşive girmez, listesi ses_arsiv/ses_al_eksik.json'a yazılır.
Görev henüz bitmediyse hiçbir şey değiştirmez, kaç sesin geldiğini söyler.
"""
import json, os, sys, urllib.request

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import ses_manus  # noqa: E402
from ses_doldur import arsive_koy, arsivde  # noqa: E402

import glob
BEKLEYENLER = sorted(glob.glob(os.path.join(V, "ses_arsiv", "bekleyen_manus*.json")))


def main():
    for yol in BEKLEYENLER:
        al(json.load(open(yol)), os.path.basename(yol))


def al(b, ad):
    d = json.load(urllib.request.urlopen(ses_manus.N8N + "video-yonetmen-ses-k8p3?task=" + b["task_id"], timeout=120))
    gelen = {int(k): v for k, v in (d.get("sesler") or {}).items()}
    print(f"görev {b['task_id']}: durum {d.get('durum')}, {len(gelen)}/{len(b['metinler'])} ses geldi")
    if d.get("hata"):
        print("Manus görevi hata verdi"); return
    os.makedirs("/tmp/ses_al", exist_ok=True)
    eklenen, eksik = 0, []
    for m in b["metinler"]:
        if arsivde(m["soz"]):
            continue
        url = gelen.get(m["no"])
        yol = f"/tmp/ses_al/{m['no']}.mp3"
        if not url or not ses_manus._indir(url, yol):
            eksik.append(m); continue
        sorun = ses_manus._dinle(yol, m["soz"])
        if sorun:
            print(f"  eksik okunmuş ({sorun}): {m['soz'][:70]}"); eksik.append(m); continue
        arsive_koy(m["soz"], yol); eklenen += 1
    json.dump(eksik, open(os.path.join(V, "ses_arsiv", "ses_al_eksik_" + ad), "w"), ensure_ascii=False, indent=1)
    print(f"arşive {eklenen} ses eklendi; {len(eksik)} cümle eksik/gelmedi (ses_arsiv/ses_al_eksik_" + ad + ")")


if __name__ == "__main__":
    main()
