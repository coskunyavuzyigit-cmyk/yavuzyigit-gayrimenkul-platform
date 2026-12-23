#!/usr/bin/env python3
"""Cümle bankası: ilan videolarında kullanılacak seslendirme cümleleri, ilan verisinden KALIPLA üretilir.

Amaç: Manus sesleri bir kez kaydedilip ses_arsiv'e konur; Yönetmen sözleri yalnız bu bankadan seçer
(yonetmen/calistir.mjs bankayı isteme ekler). Böylece yeni video için yeni ses gerekmez.
Kısa, tek cümle, en çok ~10 kelime; sayılar yazıyla (Manus tane tane okur).

Kullanım:
  python cumle_bankasi.py ilanlar.json            # eksik (arşivde olmayan) cümleleri listeler
  python cumle_bankasi.py ilanlar.json --hepsi    # bütün banka
Kod içinden: cumle_bankasi.ilan_cumleleri(ilan) / GENEL
"""
import json, os, re, sys

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
from gunluk_cumleler import sozle  # noqa: E402  (sayıları yazıya çevirme, günlük videoyla aynı)

# Her ilanda kullanılabilecek genel cümleler (oda / özellik / kanca); bir kez kaydedilir.
GENEL = [
    "Modern mutfak, ferah ve kullanışlı.",
    "Geniş ve aydınlık salon.",
    "Ferah yatak odaları.",
    "Bakımlı ve modern banyo.",
    "Geniş balkon, açık havanın keyfi.",
    "Manzaralı teras.",
    "Bakımlı bahçe, huzurlu yaşam.",
    "Özel havuz.",
    "Kapalı otopark.",
    "Doğa manzarası, huzurlu bir konum.",
    "Deniz manzaralı.",
    "Eşyalı teslim.",
    "Hemen oturuma hazır.",
    "Bahçe içinde müstakil ev.",
    "Düz zemin, inşaata uygun.",
    "Yol cephesi mevcut.",
    "Yol, elektrik ve su mevcut.",
    "Elektrik ve su mevcut.",
    "Müstakil tapulu.",
    "Ruhsatı hazır.",
    "Proje ruhsatı hazır, hemen inşaata başlayabilirsiniz.",
    "Denize yürüme mesafesinde.",
    "Yatırım için doğru zaman.",
    "Doğayla iç içe, şehre yakın.",
]

TUR_AD = {"villa": "villa", "mustakil_ev": "müstakil ev", "daire": "daire", "dubleks": "dubleks daire", "tripleks": "tripleks villa"}


def _j(v):
    if isinstance(v, dict): return v
    try: return json.loads(v or "{}") or {}
    except Exception: return {}


def _sayi(v):
    try:
        f = float(str(v).replace(",", "."))
        return f if f > 0 else 0
    except Exception:
        return 0


def _bas(s):
    """Türkçe baş harf büyütme (i → İ)."""
    return (s[:1].replace("i", "İ").upper() + s[1:]) if s else s


def _ad(s):
    """KOCAALİ → Kocaali (yer adı tek biçim)."""
    s = str(s or "").strip()
    return " ".join(_bas(w.replace("I", "ı").replace("İ", "i").lower()) if w.isupper() else w for w in s.split())


def _yer(r):
    b = _ad(r.get("region"))
    m = _ad(re.sub(r"\s*(Mahallesi|Mah\.?|Köyü)\s*$", "", str(r.get("neighborhood") or "").replace("/", " ").strip()))
    return f"{b} {m}".strip()


def _mah(r):
    """Mahalle adı ("Denizköy Mahallesi" -> "Denizköy"); köy ise (ad, "Köyü")."""
    ham = str(r.get("neighborhood") or "").replace("/", " ").strip()
    tur = "Köyü" if re.search(r"\s*Köyü\s*$", ham) else "Mahallesi"
    return _ad(re.sub(r"\s*(Mahallesi|Mah\.?|Köyü)\s*$", "", ham)), tur


def _yerde(r):
    """KURAL (Coşkun Bey, 23 Aralık 2026): yer "bölgesinde" değil "<İlçe> <Mahalle> Mahallesi'nde" söylenir.
    Mahalle yoksa "<İlçe>'de"."""
    b = _ad(r.get("region")); m, tur = _mah(r)
    if m: return f"{b} {m} {tur}'nde".strip()
    return _ek_de(b) if b else ""


def _ek_de(yer):
    """Kocaali Alandere → Kocaali Alandere'de (son ünlüye göre de/da, sert sessizle te/ta)."""
    son = yer[-1:].lower()
    unlu = [c for c in yer.lower() if c in "aıoueiöü"]
    ek = "da" if (unlu and unlu[-1] in "aıou") else "de"
    if son in "çfhkpsşt": ek = ek.replace("d", "t")
    return f"{yer}'{ek}"


def _mesafe(s):
    s = str(s or "").strip().lower()
    m = re.match(r"^(\d+)\s*(m|metre|mt)\b", s)
    if m: return f"{sozle(int(m.group(1)))} metre"
    m = re.match(r"^(\d+)\s*(km|kilometre)\b", s)
    if m: return f"{sozle(int(m.group(1)))} kilometre"
    return ""


def m2_onayli(r):
    """Kat irtifakı / hisseli olduğu teyit edilen ilan (m2_onayli.json): 'Müstakil tapulu' denmez."""
    try: return r.get("id") in json.load(open(os.path.join(V, "m2_onayli.json")))["ilanlar"]
    except Exception: return False


def eski_ev(r):
    """Başlıkta/özette "eski ev" yazan ilanlar (yalnız bina yaşına bakılmaz)."""
    return bool(re.search(r"eski (bir )?ev", f"{r.get('title')} {r.get('summary')}", re.I))


def ilan_cumleleri(r):
    k, a = _j(r.get("konut")), _j(r.get("arsa"))
    yer = _yer(r)
    m2 = int(_sayi(r.get("area_m2")))
    fiyat = int(_sayi(r.get("price")))
    kat = r.get("category")
    out = []
    if eski_ev(r):
        # Eski ev: evin odası, banyosu, mutfağı övülmez; yalnız "eski bir ev" denir, arazi öne çıkar.
        if "fındık" in f"{r.get('title')} {r.get('tapu_status')}".lower() and yer and m2:
            out.append(f"{_yerde(r)}, {sozle(m2)} metrekare fındık bahçesi.")
        elif yer and m2:
            out.append(f"{_yerde(r)} {sozle(m2)} metrekare arsa.")
        out.append("Bahçe içinde eski bir ev bulunuyor.")
    elif kat == "ev" or r.get("alt_tur"):
        tur = TUR_AD.get(str(r.get("alt_tur") or ""), "müstakil ev")
        oda = str(k.get("oda") or r.get("room_count") or "")
        brut = int(_sayi(k.get("brut_m2")) or m2)
        if yer: out.append(f"{_yerde(r)} satılık {tur}.")
        if re.fullmatch(r"\d+\+\d+", oda) and brut:
            x, y = oda.split("+")
            out.append(f"{sozle(int(x))} artı {sozle(int(y))}, {sozle(brut)} metrekare yaşam alanı.")
        # panel: "yok" | "ozel" | "site" (eski kayıtlarda true/1). "yok" doğru sayılmamalı!
        if k.get("havuz") is True or k.get("havuz") == 1 or str(k.get("havuz")).lower() in ("ozel", "özel", "var", "evet", "true"):
            out.append(f"Özel havuzlu {tur}.")
        arsa_m2 = int(_sayi(k.get("arsa_m2")))
        if arsa_m2: out.append(f"{sozle(arsa_m2)} metrekare arsa içinde.")
    else:
        tur = "arsa içinde müstakil ev" if kat == "arsa-ev" else "arsa"
        if yer and m2: out.append(f"{_yerde(r)} {sozle(m2)} metrekare {tur}.")
        imar = str(r.get("imar_status") or a.get("imar") or "").strip()
        mi = re.search(r"(?:y[üu]zde|%)\s*(\d+)", imar, re.I)
        # Tarla / bağ-bahçe "%5 yapılaşma" konut imarı DEĞİLDİR: söylenmez.
        if mi and not re.search(r"tarla|yap[ıi]la[sş]ma|ba[gğ]|bah[cç]e|tar[ıi]m", imar, re.I):
            out.append(f"Yüzde {sozle(int(mi.group(1)))} konut imarlı.")
        # panel: "yok" | "proje" (Proje hazır) | "ruhsat" (Ruhsat hazır)
        rs = str(a.get("ruhsat") or "").lower()
        if rs in ("ruhsat", "var", "hazir", "hazır"): out.append("Proje ruhsatı hazır, hemen inşaata başlayabilirsiniz.")
        elif rs == "proje": out.append("Projesi hazır.")
        if "müstakil" in str(a.get("tapu_turu") or "").lower() and not m2_onayli(r): out.append("Müstakil tapulu.")
        if a.get("egim") == "duz": out.append("Düz zemin, inşaata uygun.")
        yol, el, su = a.get("yol"), str(a.get("elektrik") or ""), str(a.get("su") or "")
        if a.get("yerlesime_yakin"): out.append("Yerleşime yakın.")
        if yol and el == "var" and su: out.append("Yol, elektrik ve su mevcut.")
        elif el == "var" and su: out.append("Elektrik ve su mevcut.")
        cephe = int(_sayi(a.get("cephe_m")))
        if cephe: out.append(f"{sozle(cephe)} metre yol cephesi.")
    d = _mesafe(r.get("sea_distance"))
    if d: out.append(f"Denize {d}.")
    if fiyat: out.append(f"Fiyatı {sozle(fiyat)} lira.")
    return list(dict.fromkeys(_bas(x) for x in out))


def kanca_cumleleri(r):
    """İLK 1-2 SANİYE KANCASI (hook-writer kuralları: boşluk açar, ilanın gerçek bilgisinden, abartısız, en çok 9 kelime).
    Öncelik sırasıyla; kalıp plan arşivde Manus sesi olan ilkini kullanır, yoksa eski kancaya düşer.
      1) soru → cevabı videonun sonundaki fiyat sahnesi: "Üç yüz otuz dört metrekare arsa, sizce kaç lira?"
      2) arsada metrekare fiyatı (yuvarlanmış, "yaklaşık"): "Metrekaresi yaklaşık dört bin sekiz yüz lira."
      3) denize ≤ 1 km + fiyat merakı: "Denize bir kilometre, fiyatı videonun sonunda."
    """
    k = _j(r.get("konut"))
    m2 = int(_sayi(r.get("area_m2"))); fiyat = int(_sayi(r.get("price")))
    kat = r.get("category"); konut = kat == "ev" or bool(r.get("alt_tur"))
    out = []
    if fiyat and not eski_ev(r):
        if konut:
            tur = TUR_AD.get(str(r.get("alt_tur") or ""), "müstakil ev")
            oda = str(k.get("oda") or r.get("room_count") or "")
            havuz = k.get("havuz") is True or k.get("havuz") == 1 or str(k.get("havuz")).lower() in ("ozel", "özel", "var", "evet", "true")
            if re.fullmatch(r"\d+\+\d+", oda):
                x, y = oda.split("+")
                out.append(f"{sozle(int(x))} artı {sozle(int(y))} {'havuzlu ' if havuz else ''}{tur}, sizce kaç lira?")
            elif havuz:
                out.append(f"Özel havuzlu {tur}, sizce kaç lira?")
        elif m2:
            out.append(f"{sozle(m2)} metrekare {'arsa içinde ev' if kat == 'arsa-ev' else 'arsa'}, sizce kaç lira?")
        if not konut and kat != "arsa-ev" and m2 >= 100:
            birim = fiyat / m2
            adim = 100 if birim < 10000 else 500
            out.append(f"Metrekaresi yaklaşık {sozle(int(round(birim / adim) * adim))} lira.")
    d = _mesafe(r.get("sea_distance"))
    if d and fiyat and re.search(r" metre$|^bir kilometre$", d):
        out.append(f"Denize {d}, fiyatı videonun sonunda.")
    return list(dict.fromkeys(_bas(x) for x in out))


def video_bankasi(r):
    """Bu ilanın videosunda Yönetmen'in seçebileceği cümleler: ilana özel + genel + arşivdeki uygun olanlar."""
    import ses_manus
    liste = ilan_cumleleri(r) + GENEL
    try:
        arsiv = json.load(open(os.path.join(V, "ses_arsiv", "cumleler.json"))).values()
    except Exception:
        arsiv = []
    yer = _yer(r).split()[-1:] if _yer(r) else []
    ilgili = [x for x in arsiv if (not re.search(r"\d|milyon|bin lira|metrekare|metre|kilometre", x) or any(w in x for w in yer))
              and "bölgesinde" not in x]
    return list(dict.fromkeys(liste + ilgili))


def arsiv_karsiligi(soz, r):
    """Kalıp cümlenin kaydı yoksa, Manus arşivinde AYNI bilgiyi söyleyen eski biçimli kayıt(lar):
      "<Yer> Mahallesi'nde N metrekare arsa."  -> "Toplam N metrekare büyüklüğündedir." ("bölgesinde" kayıtları kullanılmaz)
      "Fiyatı N lira."              -> "Satış fiyatı N liradır."
    Hiçbiri kayıtlı değilse []. Uydurma yok: yalnız arşivde birebir duran cümleler döner."""
    try:
        arsiv = list(json.load(open(os.path.join(V, "ses_arsiv", "cumleler.json"), encoding="utf-8")).values())
    except Exception:
        return []
    out = []
    m2 = int(_sayi(r.get("area_m2"))); fiyat = int(_sayi(r.get("price")))
    if m2 and f"{sozle(m2)} metrekare" in soz and not soz.startswith("Toplam"):
        # "<Yer> bölgesinde … sizleri bekliyor." kayıtları artık kullanılmaz (Coşkun Bey, 23 Aralık 2026: "bölgesinde" değil "Mahallesi'nde")
        toplam = f"Toplam {sozle(m2)} metrekare büyüklüğündedir."
        if arsivde(toplam):
            out = [toplam]
    elif fiyat and soz.startswith("Fiyatı"):
        x = f"Satış fiyatı {sozle(fiyat)} liradır."
        if arsivde(x): out = [x]
    return out


def _haric():
    """SES_HARIC: bu çalışmada Whisper kontrolünden geçemeyen (bozuk/yanlış okunmuş) kayıtlar — yokmuş gibi atlanır."""
    try: return set(json.load(open(os.environ["SES_HARIC"], encoding="utf-8")))
    except Exception: return set()


def arsivde(soz):
    import ses_manus
    if soz in _haric(): return False
    return os.path.exists(os.path.join(V, "ses_arsiv", ses_manus.anahtar(soz) + ".mp3"))


if __name__ == "__main__":
    rows = json.load(open(sys.argv[1]))
    rows = rows[0]["results"] if isinstance(rows, list) and rows and "results" in rows[0] else rows
    tum = list(GENEL)
    for r in rows: tum += kanca_cumleleri(r)[:1] + ilan_cumleleri(r)   # ilan başına tek kanca kaydı yeter
    tum = list(dict.fromkeys(tum))
    liste = tum if "--hepsi" in sys.argv else [s for s in tum if not arsivde(s)]
    print(json.dumps(liste, ensure_ascii=False, indent=1))
    print(f"{len(liste)} / {len(tum)} cümle", file=sys.stderr)
