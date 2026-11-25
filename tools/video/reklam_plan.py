#!/usr/bin/env python3
"""Reklam planı: onaylı reklam senaryosundan (tools/video/reklam_senaryolari/<KOD>.json) kısa reklam videosu planı.

Kalıp plan / Yönetmen yanıtıyla aynı biçim (yanit.json). Farkları:
  - sözler senaryodan birebir gelir (Coşkun Bey'in onayladığı metin; yapay zekâ değiştirmez)
  - hedef süre 15–25 sn (reklam kesimi), kapanış WhatsApp çağrısı (yoruma ARSA yerine)
  - plan["reklam"] = kod → şablon kapanış ekranında "WhatsApp'tan yaz" gösterir
Fotoğrafları yine plan_isi.py seçer (görsel zekâ: estetik, çeşitlilik; afiş/plan/bulanık elenir).
Sesler ses_manus ile Manus'tan (arşivde olmayan cümle bir kez seslendirilir, sonra önbellekten).

Senaryo biçimi:
  {"kod": "K1", "ilan_id": "...", "stil": "enerjik", "hedef_sure_sn": 25,
   "sahneler": [{"tip": "kanca|harita|foto|drone|bilgi|ev|fiyat", "soz": "...", "oda": "", "baslik": ""}],
   "aciklama": "...", "hashtagler": ["#..."], "baslik": "..."}
Kullanım (kod içinden): reklam_plan.yap(ilan, fotolar, senaryo) -> yanit (dict)
"""
import json, os, re, subprocess

V = os.path.dirname(os.path.abspath(__file__))
KLASOR = os.path.join(V, "reklam_senaryolari")
KAPANIS_REKLAM = "WhatsApp'tan yazın, konumu ve detayları hemen gönderelim."
HAREKET = ["yaklas", "saga_kay", "uzaklas", "sola_kay", "yaklas", "yukari_kalk"]


def senaryo_oku(kod):
    return json.load(open(os.path.join(KLASOR, f"{kod.upper()}.json"), encoding="utf-8"))


def _video_var(url):
    """Drone videosu gerçekten açılıyor mu (görüntü akışı ve boyutu var mı)? Bozuk/erişilemez video reklamı durdurmasın."""
    if not url: return False
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                            "-of", "csv=p=0", url], capture_output=True, text=True, timeout=60).stdout.strip().split(",")
        return len(r) >= 2 and r[0].isdigit() and r[1].isdigit()
    except Exception:
        return False


def _tl(n):
    return f"{int(float(n)):,}".replace(",", ".") + " TL"


def yap(ilan, fotolar, senaryo):
    lp = ilan.get("listing_parcels"); lp = lp[0] if isinstance(lp, list) and lp else (lp or {})
    parsel_var = bool(lp.get("geojson")) and lp.get("status") == "ok"
    drone_var = _video_var(ilan.get("video_url"))   # açılmayan videoda drone yerine fotoğraf
    m2 = str(int(float(ilan.get("area_m2") or 0)) or "")
    yer = " / ".join(x for x in (str(ilan.get("region") or "").strip(), str(ilan.get("neighborhood") or "").replace("Mahallesi", "").strip()) if x)
    sahneler, drone_sayisi = [], 0
    for i, ss in enumerate(senaryo["sahneler"], 1):
        tip = ss.get("tip") or "foto"
        if tip == "kanca": tip = "drone" if (drone_var and ss.get("drone")) else "foto"
        if tip == "ev": tip = "bilgi"
        if tip == "harita" and not parsel_var: tip = "foto"
        if tip == "drone" and not drone_var: tip = "foto"
        if tip == "drone": drone_sayisi += 1
        s = {"no": i, "tip": tip, "perde": "merak" if i == 1 else ("odul" if tip == "fiyat" else "kesif"),
             "foto_no": None, "ikinci_foto_no": None, "hareket": HAREKET[(i - 1) % len(HAREKET)],
             "kadraj": "tam", "kadraj2": "", "gecis": "yumusak" if tip == "fiyat" else "kesme", "soz": ss["soz"].strip(),
             "baslik": ss.get("baslik", ""), "yer": "", "m2": "", "not": "", "imar": "", "deniz": "", "merkez": "", "fiyat": "",
             "oda": ss.get("oda", "")}
        if tip == "harita": s.update(m2=m2, yer=yer)
        if tip == "fiyat": s["fiyat"] = _tl(ilan.get("price") or 0)
        if re.search(r"[Dd]enize", s["soz"]) and ilan.get("sea_distance"): s["deniz"] = str(ilan["sea_distance"])
        sahneler.append(s)
    sahneler.append({"no": len(sahneler) + 1, "tip": "kapanis", "foto_no": None, "soz": senaryo.get("kapanis") or KAPANIS_REKLAM, "gecis": "yumusak"})
    kod = senaryo["kod"].upper()
    plan = {
        "kalip": False, "reklam": kod, "stil": senaryo.get("stil", "enerjik"),
        "hedef_sure_sn": max(15, min(25, int(senaryo.get("hedef_sure_sn") or 25))),
        "sahneler": sahneler,
        "fotograflar": [{"no": i, "icerik": "", "kullan": True, "sinema": 6, "islemler": [], "neden": "reklam planı"} for i in range(1, len(fotolar) + 1)],
        # drone: ilk temiz bölüm 1–6 sn, ikinci drone sahnesi varsa 8–13 sn (plan_isi videonun süresine göre kırpar)
        "drone": ({"kullan": True, "baslangic_sn": 1, "bitis_sn": 6,
                   "ikinci_baslangic_sn": 8 if drone_sayisi > 1 else None, "ikinci_bitis_sn": 13 if drone_sayisi > 1 else None,
                   "neden": "reklam: gerçek havadan görüntü"} if drone_sayisi else
                  {"kullan": False, "baslangic_sn": 0, "bitis_sn": 0, "ikinci_baslangic_sn": None, "ikinci_bitis_sn": None, "neden": "reklam planı"}),
        "aciklama": senaryo.get("aciklama", ""), "hashtagler": senaryo.get("hashtagler") or [],
        "youtube_baslik": (senaryo.get("baslik") or str(ilan.get("title") or ""))[:95],
        "kalite": {"puan": 7, "gerekce": f"reklam senaryosu {kod} (onaylı metin)"},
        "uyarilar": [f"REKLAM {kod}: WhatsApp kapanışlı kısa reklam sürümü (organik paylaşım için değil)."],
        "eksik_cekimler": [], "yardimci_program_onerileri": [], "altyazi": True,
    }
    return {"plan": plan, "fotolar": fotolar, "ilan_id": ilan["id"], "bilgi": {}, "link": None}
