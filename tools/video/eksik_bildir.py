#!/usr/bin/env python3
"""Manus arşivinde sesi olmadığı için söylenemeyen / videoyu durduran cümleleri panele bildirir
(panel → Video stüdyosu → "Eksik Manus sesleri"). GitHub OIDC kimlik belgesiyle (yalnız gunluk-video* iş akışları).

Kaynaklar (iş klasöründe): eksik_sesler.json (video durdu) + yanit.json plan.uyarilar
("Manus sesi olmadığı için söylenmedi: …", kalıp plan cümleyi atlayıp videoyu yine üretti).
Kullanım: python eksik_bildir.py <klasor> [is_id]      — hata olsa da 0 ile çıkar (videoyu engellemez)
"""
import glob, json, os, sys, urllib.request

ON = "Manus sesi olmadığı için söylenmedi: "


def topla(klasor):
    out = []
    for ad in ("eksik_sesler.json", "bozuk_sesler.json"):   # bozuk: kayıt var ama Whisper duyamadı, yeniden okutulmalı
        try: out += [str(x) for x in json.load(open(os.path.join(klasor, ad), encoding="utf-8"))]
        except Exception: pass
    for ad in ["yanit.json", "is.json"] + sorted(os.path.basename(x) for x in glob.glob(os.path.join(klasor, "yanit_hatali_*.json"))):
        try:
            j = json.load(open(os.path.join(klasor, ad), encoding="utf-8"))
            out += [u[len(ON):] for u in ((j.get("plan") or j).get("uyarilar") or []) if isinstance(u, str) and u.startswith(ON)]
        except Exception: pass
    return list(dict.fromkeys(s.strip() for s in out if s and s.strip()))


def bildir(sozler, is_id=""):
    u, t = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not (u and t and sozler): return False
    jeton = json.load(urllib.request.urlopen(urllib.request.Request(u + "&audience=gunluk-yukle", headers={"Authorization": "bearer " + t}), timeout=30))["value"]
    istek = urllib.request.Request(f"https://yavuzyigitgayrimenkul.com/api/public/gunluk-yukle?dosya=eksik-sesler&is={is_id}",
                                   data=json.dumps({"sozler": sozler}, ensure_ascii=False).encode(), method="POST",
                                   headers={"Authorization": "Bearer " + jeton, "content-type": "application/json", "User-Agent": "yavuzyigit-video"})
    return urllib.request.urlopen(istek, timeout=60).status == 200


if __name__ == "__main__":
    k = sys.argv[1] if len(sys.argv) > 1 else "."
    s = topla(k)
    print(f"eksik Manus cümlesi: {len(s)}", *[f"  - {x}" for x in s], sep="\n")
    try:
        if s: print("panele bildirildi" if bildir(s, sys.argv[2] if len(sys.argv) > 2 else "") else "bildirilemedi")
    except Exception as e:
        print("bildirilemedi:", e)
