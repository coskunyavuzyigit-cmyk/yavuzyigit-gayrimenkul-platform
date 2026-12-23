"""ÖN KONTROL: video üretilmeden ÖNCE ilan bilgisindeki ve plandaki olası hataları bulur.
Amaç: hatayı video bittikten sonra değil, en başta yakalamak (yeniden üretim olmasın).

  ilan_denetle(ilan)            -> {"sorular": [...], "uyarilar": [...]}   sorular varsa üretim BAŞLAMAZ, kullanıcıya sorulur
  plan_denetle(ilan, plan, zeka) -> [hata, ...]                            hata varsa render BAŞLAMAZ

Kullanım:  python on_kontrol.py ilan.json [yanit.json] [zeka.json]
"""
import json, re, sys

B = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"]
O = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"]


def yazi(n):
    n = int(round(float(n or 0)))
    if n == 0: return ""
    def uc(x):
        y, o, b = x // 100, (x % 100) // 10, x % 10
        return " ".join(p for p in [((B[y] + " ") if y > 1 else "") + "yüz" if y else "", O[o], B[b]] if p)
    mn, bn, kl = n // 1_000_000, (n % 1_000_000) // 1000, n % 1000
    return " ".join(p for p in [uc(mn) + " milyon" if mn else "", ((uc(bn) + " ") if bn > 1 else "") + "bin" if bn else "", uc(kl)] if p)


def sade(s):
    return re.sub(r"[^a-zçğıöşü0-9 ]", " ", str(s or "").replace("İ", "i").replace("I", "ı").lower().replace("â", "a").replace("î", "i"))


def sayi(v):
    try: return float(re.sub(r"[^\d.]", "", str(v).replace(".", "").replace(",", ".")) or 0) if isinstance(v, str) else float(v or 0)
    except Exception: return 0.0


def ilan_denetle(ilan):
    sor, uy = [], []
    konut = ilan.get("category") == "ev" or bool(ilan.get("alt_tur"))
    kn, ar = ilan.get("konut") or {}, ilan.get("arsa") or {}
    fotolar = [u for u in (ilan.get("images") or []) if isinstance(u, str) and u.lower().split("?")[0].rsplit(".", 1)[-1] in ("jpg", "jpeg", "png", "webp")]
    m2, fiyat = sayi(ilan.get("area_m2")), sayi(ilan.get("price"))
    if len(fotolar) < 3: sor.append(f"İlanda yalnız {len(fotolar)} fotoğraf var; video için en az 3 fotoğraf gerekir. Fotoğraf ekleyin.")
    elif len(fotolar) < 6: uy.append(f"Fotoğraf az ({len(fotolar)}); video kısa ve tekrarlı olabilir.")
    if not fiyat: sor.append("Fiyat boş.")
    if not m2: sor.append("Metrekare boş.")
    # Başlık konut derken kategori "arsa" ise ses "… metrekare arsa" der (Aralık 2026: "3+1 Köşe Villa" arsa girilmişti)
    bs = sade(ilan.get("title"))
    if ilan.get("category") == "arsa" and not ilan.get("alt_tur") and (
            re.search(r"(?<!\d)\d\s*\+\s*\d(?!\d)", str(ilan.get("title") or ""))
            or ("arsa" not in bs and "parsel" not in bs and re.search(r"\b(villa|müstakil ev|daire|dubleks|tripleks|triblex)\b", bs))):
        sor.append(f"Başlık konut gibi (\"{str(ilan.get('title') or '').strip()}\") ama kategori arsa ve oda sayısı boş. "
                   "Ses bu yüzden 'metrekare arsa' der. Kategori ev/villa ve oda sayısı girilmeli.")
    if not (ilan.get("region") and ilan.get("neighborhood")): sor.append("İlçe ya da mahalle boş.")
    bm = re.search(r"(\d[\d.]*)\s*m²", str(ilan.get("title") or ""))
    if bm and m2 and abs(sayi(bm.group(1)) - m2) > max(2, m2 * 0.02) and not (konut and sayi(bm.group(1)) in (sayi(kn.get("brut_m2")), sayi(kn.get("net_m2")), sayi(kn.get("arsa_m2")))):
        sor.append(f"Başlıkta {bm.group(1)} m² yazıyor, ilanın m² alanında {m2:g} var. Hangisi doğru?")
    lp = next((p for p in (ilan.get("listing_parcels") or []) if p.get("status") == "ok" and p.get("geojson")), None)
    if lp:
        t = sayi(lp.get("area_m2")); pr = lp.get("properties") or {}
        try: onayli = ilan.get("id") in json.load(open(__import__("os").path.join(__import__("os").path.dirname(__file__), "m2_onayli.json")))["ilanlar"]
        except Exception: onayli = False
        irtifak = onayli or "irtifak" in sade(ar.get("tapu_turu")) + sade(kn.get("tapu_turu")) + sade(pr.get("zemin")) or "hisse" in sade(ar.get("tapu_turu")) + sade(ilan.get("title"))
        hedef = sayi(kn.get("arsa_m2")) if konut else m2      # konutta ilan m²'si evin alanıdır; parselle yalnız arsa_m2 karşılaştırılır
        # Ana parsel ifrazla eşit parçalara bölünmüşse (ör. 3.584 m² → 6 × ~596 m²) tapudaki alan ilanın katıdır: hata değil
        kat = round(t / hedef) if t and hedef else 0
        ifraz = 2 <= kat <= 12 and abs(t / kat - hedef) <= max(5, hedef * 0.05)
        if ifraz:
            uy.append(f"Tapudaki parsel ({pr.get('ada')}/{pr.get('parsel')}) {t:g} m²; ilan bunun {kat} eşit parçasından biri ({hedef:g} m²). Ana parsel bölünmüş sayıldı; haritada bütün parsel görünür.")
        elif t and hedef and (irtifak or t > hedef) and abs(t - hedef) > max(5, hedef * 0.05):
            uy.append(f"İlanda {hedef:g} m², tapudaki parsel {t:g} m² (kat irtifakı / hisse sayıldı; ilandaki m² söylenir, haritada bütün parsel görünür).")
        elif t and hedef and not irtifak and not (konut and ilan.get("alt_tur") in ("daire",)) and abs(t - hedef) > max(5, hedef * 0.05):
            sor.append(f"İlanda {hedef:g} m², tapudaki parsel ({pr.get('ada')}/{pr.get('parsel')}) {t:g} m². Ada/parsel ya da m² yanlış olabilir. Hangisi doğru?")
    elif not konut or ilan.get("alt_tur") in ("mustakil_ev", "villa"):
        uy.append("Parsel çizimi yok; videoda harita sahnesi olmayacak (ada/parsel girilirse eklenir).")
    if konut:
        br, nt = sayi(kn.get("brut_m2")), sayi(kn.get("net_m2"))
        if br and nt and nt > br: sor.append(f"Net alan ({nt:g} m²) brütten ({br:g} m²) büyük yazılmış; ters girilmiş olabilir. Doğrusu nedir?")
        if not (kn.get("oda") or ilan.get("room_count")): sor.append("Oda sayısı boş (ör. 3+1).")
        if not br and not nt: uy.append("Konutun brüt/net m²'si boş; videoda ilanın genel m²'si söylenecek.")
    else:
        if not (ilan.get("imar_status") or ar.get("imar")): uy.append("İmar durumu boş; videoda imar söylenmeyecek.")
    dz = str(ilan.get("sea_distance") or "").strip()
    if dz and re.fullmatch(r"[\d.,]+", dz): uy.append(f"Denize uzaklık birimsiz yazılmış ({dz}); km kabul edilecek. Metre ise 'metre' yazın.")
    return {"sorular": sor, "uyarilar": uy}


def plan_denetle(ilan, plan, zeka=None):
    """Seslendirme metni ilanla tutarlı mı? (render'dan ÖNCE)"""
    hata = []
    konut = ilan.get("category") == "ev" or bool(ilan.get("alt_tur"))
    kn = ilan.get("konut") or {}
    sah = [s for s in plan.get("sahneler") or [] if s.get("tip") != "kapanis"]
    soz = sade(" ".join(str(s.get("soz") or "") for s in sah)); soz = re.sub(r"\s+", " ", soz)
    fiyat = sayi(ilan.get("price"))
    if fiyat and sade(yazi(fiyat)) not in soz: hata.append(f"Seste fiyat ({fiyat:,.0f} TL) ilanla aynı söylenmiyor.")
    m2 = (sayi(kn.get("brut_m2")) or sayi(kn.get("net_m2")) or sayi(ilan.get("area_m2"))) if konut else sayi(ilan.get("area_m2"))
    if m2 and sade(yazi(m2)) + " metrekare" not in soz:
        if not (konut and sayi(ilan.get("area_m2")) and sade(yazi(sayi(ilan.get("area_m2")))) + " metrekare" in soz): hata.append(f"Seste metrekare ({m2:g}) söylenmiyor ya da yanlış.")
    oda = str(kn.get("oda") or ilan.get("room_count") or "")
    ham = " ".join(str(s.get("soz") or "") for s in sah)
    eski = bool(re.search(r"eski (bir )?ev", f"{ilan.get('title')} {ilan.get('summary')}", re.I))  # eski evde oda övülmez
    if konut and not eski and re.fullmatch(r"\d+\s*\+\s*\d+", oda) and sade(" artı ".join(yazi(x) for x in oda.split("+"))) not in soz \
            and not re.search(r"(?<!\d)" + r"\s*\+\s*".join(x.strip() for x in oda.split("+")) + r"(?!\d)", ham):   # "5+1" rakamla da yazılmış olabilir (ses "beş artı bir" okur)
        hata.append(f"Seste oda sayısı ({oda}) söylenmiyor.")
    # aynı oda/özellik iki ayrı sahnede söylenmesin (Coşkun Bey: "iki kere mutfak diyor")
    ODALAR = ["mutfak", "salon", "banyo", "balkon", "teras", "havuz", "bahçe", "yatak odası", "çatı katı", "otopark", "manzara"]
    for o in ODALAR:
        gecen = [sh.get("no") for sh in sah if o in re.sub(r"fındık bahçe", "", sade(sh.get("soz")))]   # "fındık bahçesi" arazi türü, bahçe özelliği değil
        if len(gecen) > 1: hata.append(f"'{o}' {len(gecen)} sahnede söyleniyor (sahne {', '.join(map(str, gecen))}); her özellik bir kez söylenmeli.")
    # Coşkun Bey (23 Aralık 2026): yer "bölgesinde" değil "<Mahalle> Mahallesi'nde" söylenir.
    if "bölgesinde" in soz: hata.append('Seste "bölgesinde" geçiyor; yer "… Mahallesi\'nde" diye söylenmeli.')
    if "her katta" in soz or "her odada" in soz or "tüm odalar" in soz: hata.append('Seste doğrulanamayan kapsam ifadesi var ("her katta/her odada").')
    # ekran etiketi fotoğrafla uyumlu mu
    if isinstance(zeka, dict): zeka = zeka.get("fotograflar") or []
    z = {int(x.get("no")): x for x in (zeka or []) if isinstance(x, dict) and x.get("no")}
    DIS = {"dış cephe", "teras", "balkon", "bahçe", "manzara", "site alanı"}
    for s in sah:
        zo = (z.get(s.get("foto_no")) or {}).get("oda"); so = str(s.get("oda") or "").lower()
        YATAK = {"yatak odası", "çocuk odası", "oda", "genç odası", "misafir odası"}; SALON = {"salon", "oturma odası", "yemek odası", "salon mutfak"}
        if konut and zo and so and zo != so and not any(zo in g and so in g for g in (DIS, YATAK, SALON)) and zo not in ("plan", "afiş", "render", "boş oda"):
            hata.append(f"Sahne {s.get('no')}: etiket '{s.get('oda')}' ama fotoğraf {s.get('foto_no')} '{zo}' görünüyor.")
    return hata


if __name__ == "__main__":
    il = json.load(open(sys.argv[1])); il = il[0] if isinstance(il, list) else il
    r = ilan_denetle(il)
    if len(sys.argv) > 2:
        zk = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else None
        r["plan_hatalari"] = plan_denetle(il, json.load(open(sys.argv[2]))["plan"], zk)
    print(json.dumps(r, ensure_ascii=False, indent=1))
    sys.exit(4 if r["sorular"] or r.get("plan_hatalari") else 0)
