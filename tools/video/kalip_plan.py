#!/usr/bin/env python3
"""Kalıp plan: yapay zekâsız (ücretsiz) ilan videosu planı — Yönetmen yanıtıyla aynı biçimde (yanit.json).

Sözler cümle bankasından (cumle_bankasi.py) gelir, hepsinin Manus sesi ses_arsiv'de kayıtlı.
Fotoğrafları plan_isi.py seçer (görsel zekâ: estetik, çeşitlilik, oda; afiş/plan/bulanık elenir).
Düzen:
  kanca (en güçlü avantaj: ruhsat > denize ≤1 km > havuz > imar; yer adıyla başlanmaz)
  → konum + m² (arsada parsel çizimi varsa harita) → özellikler (konut: oda/m², odalar; arsa: tapu/imar/altyapı)
  → denize uzaklık → (en az 5 konuşan sahne; eksikse genel cümle) → fiyat → kapanış (evli ilanda "EV")
Kullanım (kod içinden): kalip_plan.yap(ilan, fotolar, zeka) -> yanit (dict)
"""
import os, re, sys

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import cumle_bankasi as cb  # noqa: E402

KAPANIS_EV = "Detaylar için yoruma EV yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi."
KAPANIS_ARSA = "Detaylar için yoruma ARSA yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi."
ODA_CUMLE = [
    ("salon", "Geniş ve aydınlık salon."),
    ("mutfak", "Modern mutfak, ferah ve kullanışlı."),
    ("yatak odası", "Ferah yatak odaları."),
    ("banyo", "Bakımlı ve modern banyo."),
    ("balkon", "Geniş balkon, açık havanın keyfi."),
    ("teras", "Manzaralı teras."),
    ("bahçe", "Bakımlı bahçe, huzurlu yaşam."),
]
# Bilgisi az ilanı 5 sahneye tamamlayan, her ilana uyan kayıtlı cümleler
DOLGU = ["Doğayla iç içe, şehre yakın.", "Yatırım için doğru zaman."]
HAREKET = ["yaklas", "saga_kay", "uzaklas", "sola_kay", "yaklas", "yukari_kalk"]


def _tl(n):
    return f"{int(n):,}".replace(",", ".") + " TL"


def yap(ilan, fotolar, zeka=None, kisa=False):
    zliste = (zeka or {}).get("fotograflar") if isinstance(zeka, dict) else (zeka or [])
    odalar = {str(z.get("oda") or "").lower() for z in (zliste or []) if not z.get("kullanilamaz")}
    konut = ilan.get("category") == "ev" or bool(ilan.get("alt_tur"))
    # Yalnız Manus sesi arşivde olan cümleler: kaydı olmayan cümle videoyu durdurmaz, atlanır (sonra Manus listesine girer).
    tum = cb.ilan_cumleleri(ilan)
    cumleler, atlanan = [], []
    for c in tum:
        if cb.arsivde(c):
            cumleler.append(c); continue
        es = cb.arsiv_karsiligi(c, ilan)        # arşivde aynı bilgiyi söyleyen eski kayıt (ör. "Toplam … metrekare büyüklüğündedir.")
        if es:
            cumleler += [x for x in es if x not in cumleler]
        else:
            atlanan.append(c)
    fiyat = next((c for c in cumleler if c.startswith(("Fiyatı", "Satış fiyatı"))), None)
    deniz = next((c for c in cumleler if c.startswith("Denize")), None)
    geri = [c for c in cumleler if c not in (fiyat, deniz)]
    yer = f"{cb._ad(ilan.get('region'))} / {cb._ad(str(ilan.get('neighborhood') or '').replace('Mahallesi', ''))}".strip(" /")
    m2 = int(cb._sayi(ilan.get("area_m2")))
    lp = ilan.get("listing_parcels"); lp = lp[0] if isinstance(lp, list) and lp else (lp or {})
    parsel_var = bool(lp.get("geojson")) and lp.get("status") == "ok"

    # 1) KANCA: ilk cümle ilanın en güçlü gerçek avantajı (Yönetmen kuralı 7: yer adıyla başlanmaz).
    def bul(*desen):
        return next((c for c in cumleler if any(re.search(d, c) for d in desen)), None)
    yakin_deniz = deniz if deniz and re.search(r" metre\.$|^Denize bir kilometre", deniz) else None
    kanca = (bul(r"^Proje ruhsatı", r"^Ruhsatı hazır") or yakin_deniz or bul(r"^Özel havuzlu") or bul(r"konut imarlı"))
    # YENİ KANCA (hook-writer): soru/metrekare fiyatı/deniz kalıbı Manus arşivinde varsa ilk sahne odur; eski kanca
    # cümlesi o zaman özellikler arasında söylenir (deniz cümlesi kendi sahnesinde).
    yeni_kanca = next((c for c in cb.kanca_cumleleri(ilan) if cb.arsivde(c)), None)
    if yeni_kanca: kanca = None
    tum_kanca = [c for c in cb.kanca_cumleleri(ilan) if not cb.arsivde(c)]
    atlanan += tum_kanca[:1] if not yeni_kanca else []
    evli = konut or ilan.get("category") == "arsa-ev"
    konum = geri[0] if geri else None          # "X'de N metrekare arsa" / "X'de satılık villa"
    sozler = []   # (tip, soz, ek alanlar)
    if yeni_kanca: sozler.append(("foto", yeni_kanca, {"oda": "dış cephe"} if konut else {}))
    if kanca: sozler.append(("foto", kanca, {"oda": "dış cephe"} if konut else {}))
    if konum:
        if konut: sozler.append(("foto", konum, {"oda": "dış cephe"} if not kanca else {}))
        else: sozler.append(("harita" if parsel_var else "foto", konum, {"m2": str(m2) if m2 else "", "yer": yer}))
    # 2) ÖZELLİKLER: konutta oda + m², arsa m², bulunan odalar; arsada tapu/imar/altyapı/zemin/cephe
    for c in geri[1:]:
        if c in (kanca,): continue
        sozler.append(("foto", c, {"m2": str(m2)} if "artı" in c and m2 else {}))
    if konut and not cb.eski_ev(ilan):
        for oda, c in ODA_CUMLE:
            if len(sozler) >= 5: break
            if oda in odalar: sozler.append(("foto", c, {"oda": oda[:1].upper() + oda[1:]}))
    # 3) DENİZ (kancada söylenmediyse)
    if deniz and deniz != kanca: sozler.append(("bilgi", deniz, {"deniz": str(ilan.get("sea_distance") or "")}))
    # 4) EN AZ 5 KONUŞAN SAHNE: bilgi azsa kayıtlı genel cümlelerle tamamlanır (fiyat dahil sayılır)
    dolgu = (["Bahçe içinde müstakil ev."] if ilan.get("category") == "arsa-ev" else []) + DOLGU
    for c in [x for x in dolgu if cb.arsivde(x)]:
        if len(sozler) + (1 if fiyat else 0) >= 5: break
        if all(c != x[1] for x in sozler): sozler.append(("foto", c, {}))
    # 5) FİYAT sona doğru, 6) KAPANIŞ (üzerinde ev olan her ilanda "yoruma EV")
    if fiyat: sozler.append(("fiyat", fiyat, {"fiyat": _tl(cb._sayi(ilan.get("price")))}))
    kapanis = KAPANIS_EV if evli else KAPANIS_ARSA
    if kisa:
        # v7 (Aralık 2026): ~15-20 sn. Sıra: konum (+m², arsada uydu) → fiyat → en güçlü 2 özellik → denize.
        # Fiyat ekranda ilk kareden yazılı olduğu için "sizce kaç lira?" kancası ve dolgu cümleleri söylenmez.
        fy = [x for x in sozler if x[0] == "fiyat"][:1]
        dn = [x for x in sozler if x[0] == "bilgi"][:1]
        diger = [x for x in sozler if x[0] not in ("fiyat", "bilgi") and x[1] != yeni_kanca and x[1] not in dolgu]
        ilk = [x for x in diger if x[1] == konum][:1] or diger[:1]
        kalan = [x for x in diger if x not in ilk]
        def _onem(x):   # ruhsat/proje > oda+m² > altyapı > diğer (sıra korunur)
            c = x[1].lower()
            return 0 if re.search(r"ruhsat|proje", c) else 1 if re.search(r"artı|metrekare", c) else 2 if re.search(r"elektrik|asfalt|su ", c) else 3
        kalan = sorted(kalan, key=_onem)
        sozler = ilk + fy + kalan[:2] + dn
    # en fazla 7 konuşan sahne (≈ 30-40 sn)
    if len(sozler) > 7:
        fy = sozler[-1] if sozler and sozler[-1][0] == "fiyat" else None
        sozler = sozler[:6] + ([fy] if fy else sozler[6:7])

    sahneler = []
    for i, (tip, soz, ek) in enumerate(sozler, 1):
        s = {"no": i, "tip": tip, "perde": "merak" if i == 1 else ("odul" if tip == "fiyat" else "kesif"),
             "foto_no": None, "ikinci_foto_no": None, "hareket": HAREKET[(i - 1) % len(HAREKET)],
             "kadraj": "tam", "kadraj2": "", "gecis": "kesme" if i > 1 else "yumusak", "soz": soz,
             "baslik": "", "yer": "", "m2": "", "not": "", "imar": "", "deniz": "", "merkez": "", "fiyat": "", "oda": ""}
        s.update({k: v for k, v in ek.items() if v})
        sahneler.append(s)
    sahneler.append({"no": len(sahneler) + 1, "tip": "kapanis", "foto_no": None, "soz": kapanis, "gecis": "yumusak"})

    baslik = str(ilan.get("title") or "").strip()
    etiket = ["#satılıkev", "#müstakilev"] if evli else ["#satılıkarsa", "#arsa"]
    etiket += [f"#{re.sub(r'[^0-9a-zçğıöşü]', '', cb._ad(ilan.get('region')).lower())}", "#yavuzyiğitgayrimenkul", "#emlak", "#gayrimenkul"]
    aciklama = "\n".join([baslik, *[s["soz"] for s in sahneler if s["tip"] != "kapanis"], "",
                          "Detaylar için yoruma " + ("EV" if evli else "ARSA") + " yazın ya da hemen arayın.",
                          "Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi."])
    plan = {
        "kalip": True, "kisa": bool(kisa),
        "hedef_sure_sn": 18 if kisa else 30,
        "sahneler": sahneler,
        "fotograflar": [{"no": i, "icerik": "", "kullan": True, "sinema": 6, "islemler": [], "neden": "kalıp plan"} for i in range(1, len(fotolar) + 1)],
        "drone": {"kullan": False, "baslangic_sn": 0, "bitis_sn": 0, "ikinci_baslangic_sn": None, "ikinci_bitis_sn": None, "neden": "kalıp plan"},
        "aciklama": aciklama, "hashtagler": list(dict.fromkeys(etiket)), "youtube_baslik": baslik[:95],
        "kalite": {"puan": 6, "gerekce": "kalıp plan (yapay zekâsız)"},
        "uyarilar": ([f"Manus sesi olmadığı için söylenmedi: {c}" for c in atlanan] if atlanan else []), "eksik_cekimler": [],
        "yardimci_program_onerileri": [], "altyazi": True,
    }
    return {"plan": plan, "fotolar": fotolar, "ilan_id": ilan["id"], "bilgi": {}, "link": None}
