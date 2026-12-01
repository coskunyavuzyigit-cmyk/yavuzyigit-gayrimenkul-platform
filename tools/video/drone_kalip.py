#!/usr/bin/env python3
"""Drone videosu için kalıp plan: yapay zekâsız (Yönetmen yok), ücretsiz — Drone Yönetmen yanıtıyla aynı biçimde.

Sözler kalip_plan / cumle_bankasi'ndan gelir: YALNIZ Manus sesi ses_arsiv'de kayıtlı cümleler söylenir
(kaydı olmayan cümle atlanır, uyarılara yazılır). Kurgu drone analizinin aday bölümlerinden (drone.bolumler):
en yüksek puanlı bölümler seçilir, videodaki sırasıyla sahnelere dağıtılır. Harita (parsel varsa) ve kapanış
sahnesi video bölümü kullanmaz.
Kullanım (kod içinden): drone_kalip.yap(bilgi, analiz, parsel_var, is_id) -> {"plan": {...}}
"""
import os, sys

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import kalip_plan  # noqa: E402

SAHNE_SN = 4.5          # bir sahnenin en uzun video süresi (ses uzunsa şablon yavaşlatır/uzatır)


def ilan_gibi(b, is_id, parsel_var):
    """Paneldeki drone işi bilgisini (bilgi{}) cümle bankasının beklediği ilan satırına çevirir."""
    konut = bool(b.get("alt_tur"))
    metin = f"{b.get('imar') or ''} {b.get('notlar') or ''} {b.get('ruhsat') or ''}".lower()
    ruhsat = "ruhsat" if ("ruhsat" in metin or "inşaat izni" in metin) else ("proje" if "proje hazır" in metin else "")
    return {
        "id": is_id, "title": b.get("baslik") or "", "summary": b.get("notlar") or "",
        "category": "ev" if konut else "arsa", "alt_tur": b.get("alt_tur") or None,
        "region": b.get("bolge") or "", "neighborhood": b.get("mahalle") or "",
        "area_m2": b.get("m2"), "price": b.get("fiyat"), "sea_distance": b.get("deniz"),
        "imar_status": b.get("imar") or "", "tapu_status": b.get("tapu_turu") or "",
        "konut": {"oda": b.get("oda") or "", "brut_m2": b.get("ev_m2") or ""},
        "arsa": {"tapu_turu": b.get("tapu_turu") or "", "ruhsat": ruhsat},
        "listing_parcels": [{"geojson": True, "status": "ok"}] if parsel_var else [],
    }


def _parcalar(an, gerek):
    """Videodan `gerek` adet [bas, bit] bölüm: en iyi aday bölümler, videodaki sırasıyla; yetmezse uzun bölümler bölünür."""
    sure = float(an.get("sure") or 0)
    aday = sorted(an.get("bolumler") or [], key=lambda x: -x.get("puan", 0))
    parca = []
    for bo in aday:                                   # her aday bölümden SAHNE_SN'lik dilimler (en iyi bölüm önce)
        t = float(bo["bas"])
        while t + 2.0 <= float(bo["bit"]) and len(parca) < gerek * 2:
            parca.append((bo.get("puan", 0), [round(t, 1), round(min(float(bo["bit"]), t + SAHNE_SN), 1)]))
            t += SAHNE_SN
    secilen = []                                      # aynı görüntü iki sahnede tekrar etmesin: üst üste binen dilim atlanır
    for _, p in sorted(parca, key=lambda x: -x[0]):
        if len(secilen) < gerek and all(p[1] <= q[0] or p[0] >= q[1] for q in secilen): secilen.append(p)
    parca = secilen
    if len(parca) < gerek and sure > 2:               # aday yoksa/azsa videonun %10–%90'ı eşit bölünür
        adim = (sure * 0.8) / gerek
        parca = [[round(sure * 0.1 + i * adim, 1), round(min(sure, sure * 0.1 + i * adim + min(SAHNE_SN, adim)), 1)] for i in range(gerek)]
    return sorted(parca, key=lambda x: x[0])


def yap(b, an, parsel_var, is_id):
    y = kalip_plan.yap(ilan_gibi(b, is_id, parsel_var), [], None)
    plan = y["plan"]
    sahneler = plan["sahneler"]
    videolu = [s for s in sahneler if s["tip"] not in ("harita", "kapanis")]
    bolumler = _parcalar(an, len(videolu))
    for i, s in enumerate(videolu):
        s["video_bolum"] = bolumler[i] if i < len(bolumler) else None
        s["kadraj"] = "tam"; s["hiz"] = 0.8 if i else 0.7
        s["odak_x"] = 0.5
        for k in ("foto_no", "ikinci_foto_no", "hareket", "kadraj2"): s.pop(k, None)
    for s in sahneler:
        if s["tip"] in ("harita", "kapanis"): s["video_bolum"] = None
    plan.pop("fotograflar", None); plan.pop("drone", None)
    plan["kalite"] = {"puan": 6, "gerekce": "kalıp plan (yapay zekâsız): en iyi drone bölümleri + arşivdeki Manus cümleleri"}
    return {"plan": plan}


def eksikleri_yaz(plan):
    """Arşivde Manus sesi olmadığı için atlanan cümleler iş özetine yazılır (Manus'ta seslendirilip arşive eklensin)."""
    eksik = [u.split(": ", 1)[1] for u in plan.get("uyarilar") or [] if u.startswith("Manus sesi olmadığı")]
    ozet = os.environ.get("GITHUB_STEP_SUMMARY")
    if eksik and ozet:
        open(ozet, "a", encoding="utf-8").write(f"## Söylenemeyen cümleler (Manus arşivinde yok, {len(eksik)})\n\n"
                                               + "\n".join(f"{i}. {c}" for i, c in enumerate(eksik, 1)) + "\n")
    return eksik
