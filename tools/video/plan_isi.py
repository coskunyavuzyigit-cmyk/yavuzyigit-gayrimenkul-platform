#!/usr/bin/env python3
"""Yönetmen planı + Manus sesleri + ilan verisi -> sablon_v6 iş dosyası.

Planı olduğu gibi uygulamaz; denetler:
  - kullanılamaz (afiş/plan/render/çizim) işaretli fotoğraflar sahneye girmez
  - foto_no eksik ya da geçersizse sıradaki kullanılabilir gerçek fotoğraf atanır, aynı foto tekrar edilmez
  - drone bölümü plan "kullan" demediyse ya da video yoksa drone sahnesi fotoğrafa döner
Kullanım: plan_isi.py --yanit yonetmen.json --sesler sesler.json --ilan ilan.json --cikis is.json [--haric 3,5]
"""
import argparse, json, os, re

YASAK = ("afiş", "afis", "plan", "render", "çizim", "cizim", "kolaj", "logo", "yazı", "yazi", "görselleştirme", "gorsellestirme")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--yanit", required=True); ap.add_argument("--sesler", required=True)
    ap.add_argument("--ilan", required=True); ap.add_argument("--cikis", required=True)
    ap.add_argument("--haric", default="")
    ap.add_argument("--zeka", default="", help="gorsel_zeka.py çıktısı (tür, estetik, benzerlik, yerleşim)")
    ap.add_argument("--drone", default="", help="drone.py çıktısı drone_bilgi.json (temiz görüntü bandı, saniye puanları)")
    a = ap.parse_args()
    y = json.load(open(a.yanit)); plan = y["plan"]; fotolar = y["fotolar"]
    sesler = {int(k): v for k, v in json.load(open(a.sesler)).items()}
    ilan = json.load(open(a.ilan)); ilan = ilan[0] if isinstance(ilan, list) else ilan
    lp = ilan.get("listing_parcels"); lp = lp[0] if isinstance(lp, list) and lp else lp
    haric = {int(x) for x in a.haric.split(",") if x.strip()}

    bilgi = {f["no"]: f for f in plan.get("fotograflar", []) if isinstance(f, dict) and f.get("no")}
    zeka = {}; cesitli = []
    if a.zeka:
        zj = json.load(open(a.zeka)); zeka = {f["no"]: f for f in zj["fotograflar"]}; cesitli = zj.get("cesitli_5") or []
    # İlanın TÜM görselleri görselleştirme/afiş sayıldıysa video fotoğrafsız kalıp çöküyordu (Kocaali Yayla, 12 Kas 2026):
    # o zaman ölçüm yasağı kalkar, Yönetmen'in "kullan" dediği görseller kullanılır ve uyarı eklenir.
    temsili = bool(zeka) and all(zeka.get(n, {}).get("kullanilamaz") for n in range(1, len(fotolar) + 1))
    # BULANIK FOTOĞRAF AYIKLAMA: ölçümde çok bulanık (netlik < 60) fotoğraf videoya girmez — yeterince net
    # fotoğraf varsa. Büyütme/netleştirme hafif bulanığı kurtarır, çok bulanığı kurtaramaz.
    bulanik = set()
    olcum_yolu = os.path.join(os.path.dirname(os.path.abspath(a.yanit)), "olcum.json")
    if os.path.exists(olcum_yolu):
        try:
            olc = {x["no"]: x["olcum"] for x in json.load(open(olcum_yolu))}
            aday = {n for n, o in olc.items() if o.get("netlik", 999) < 60}
            if len(olc) - len(aday) >= 4: bulanik = aday
            if bulanik: print("bulanık fotoğraf ayıklandı:", sorted(bulanik))
        except Exception as e:
            print("netlik ölçümü okunamadı:", e)
    def uygun(no):
        f = bilgi.get(no, {}); ic = (f.get("icerik") or "").lower()
        if zeka.get(no, {}).get("kullanilamaz") and not temsili: return False      # ölçüm: afiş/plan/render/yazılı görsel
        if no in bulanik: return False
        return 1 <= no <= len(fotolar) and no not in haric and (temsili or not any(w in ic for w in YASAK))
    sira = [n for n in sorted(bilgi) if bilgi[n].get("kullan") and uygun(n)]
    sira = sira[::2] + sira[1::2]          # ardışık (birbirine çok benzeyen) kareler yerine aralıklı
    if cesitli:                            # ölçümle seçilen estetik + çeşitli sıra önce gelir
        sira = [n for n in cesitli if uygun(n)] + [n for n in sira if n not in cesitli]
    yedek = [n for n in range(1, len(fotolar) + 1) if n not in sira and uygun(n) and n in bilgi]
    sira += yedek[::2] + yedek[1::2]      # benzer ardışık kareler yerine aralıklı seç
    kullanilan = []
    grup = lambda n: zeka.get(n, {}).get("benzer_grup", n)
    est = lambda n: float((zeka.get(n) or {}).get("estetik") or 0)
    def ver(istenen, hedef_oda=None):
        dolu = {grup(k) for k in kullanilan}
        # arsa: estetik puanı çok düşük (karanlık/dağınık) foto yerine kullanılmamış belirgin şekilde daha iyi foto (Coşkun Bey: "en kötü resmi kullanmış")
        if istenen and not konut and zeka and est(istenen) < 2.2:
            aday = [n for n in sira if n != istenen and n not in kullanilan and grup(n) not in dolu and est(n) >= est(istenen) + 1.2]
            if aday:
                istenen = max(aday, key=est)
        if istenen and uygun(istenen) and istenen not in kullanilan and grup(istenen) not in dolu:
            kullanilan.append(istenen); return istenen
        if not istenen and konut:          # konut: foto seçilmemiş bilgi/fiyat sahnesine önce dış mekân (cephe, teras, bahçe, havuz)
            for n in sira:
                if n not in kullanilan and grup(n) not in dolu and (zeka.get(n) or {}).get("oda") in ("dış cephe", "manzara", "teras", "balkon", "bahçe", "havuz", "site alanı"):
                    kullanilan.append(n); return n
        oda = ((zeka.get(istenen) or {}).get("oda") if istenen else None) or (hedef_oda or "").lower() or None
        if oda:                            # konut: istenen foto kullanılamıyorsa AYNI odadan başka foto (söz-görüntü uyumu)
            for n in sira:
                if n not in kullanilan and grup(n) not in dolu and (zeka.get(n) or {}).get("oda") == oda:
                    kullanilan.append(n); return n
        for n in (sira if konut or not zeka else sorted(sira, key=est, reverse=True)):   # önce farklı benzerlik grubundan; arsada en iyi görünen önce
            if n not in kullanilan and grup(n) not in dolu:
                kullanilan.append(n); return n
        for n in sira:
            if n not in kullanilan:
                kullanilan.append(n); return n
        return sira[0] if sira else None
    def ver_ikinci(istenen):
        """İkinci açı: sadece yeni, uygun ve farklı benzerlik grubundan bir fotoğraf (yoksa hiç)."""
        dolu = {grup(k) for k in kullanilan}
        if istenen and uygun(istenen) and istenen not in kullanilan and grup(istenen) not in dolu:
            kullanilan.append(istenen); return istenen
        return None

    # konut (daire / villa / müstakil ev): iç mekân ve cephe fotoğraflarına eğik çizgi düzeltme + pencere/iç ton dengesi
    konut = bool(ilan.get("alt_tur")) or ilan.get("category") == "ev"
    IC = {"salon", "mutfak", "yatak odası", "çocuk odası", "banyo", "antre", "koridor", "boş oda", "balkon"}
    def konut_islem(no, islem):
        if not konut:   # arsa: ölçülen ufuk/pus düzeltmesi; sert "canli"/"aydinlat" yerine doğal karşılıkları (gökyüzü patlamasın, yeşil fosforlu olmasın)
            ek = list((zeka.get(no) or {}).get("onerilen_duzeltme") or [])
            esle = {"canli": "dogal_canli", "aydinlat": "golge_ac"}
            return ek + [esle.get(x, x) for x in islem if esle.get(x, x) not in ek]
        oda = (zeka.get(no) or {}).get("oda")
        ek = (["dikey_duzelt"] if oda in IC | {"dış cephe", "bina girişi"} else []) + (["ton_dengele"] if oda in IC else [])
        return ek + [x for x in islem if x not in ek]

    def kadraj_sec(istenen, z):
        """Yönetmen kadraj yazdıysa o (kirp | tam | panorama); yazmadıysa arsada ölçüme göre (zemin dikey kırpmada kayboluyorsa "tam")."""
        if istenen in ("kirp", "tam", "panorama", "acilim"): return istenen
        if konut: return "kirp"
        k = (z or {}).get("onerilen_kadraj") or "kirp"
        if k == "tam":                                # arsada çeşitlilik: geniş karelerde "tam" ile "panorama" sırayla
            kadraj_sayac[0] += 1
            if kadraj_sayac[0] % 2 == 0: k = "panorama"
        return k
    kadraj_sayac = [0]

    def odak_x(s, alan, hedef):
        """Sinematik Yönetmen'in kadraj odağı (0-1, fotoğrafta konunun yatay yeri; örn. arsa sağdaysa 0.65):
        yazılımın kenar yoğunluğu tahmininden önce gelir (fındık bahçesi arsadan "dolu" görünüp kadrajı çalmasın)."""
        try:
            v = float(s.get(alan))
            if 0.0 <= v <= 1.0: s.setdefault(hedef, {})["kirpma_merkez_x"] = round(v, 3)
        except (TypeError, ValueError):
            pass

    drone = plan.get("drone") or {}
    dbilgi = json.load(open(a.drone)) if a.drone and os.path.exists(a.drone) else {}
    dsure = float(dbilgi.get("sure") or 0)
    def bolum(b, e):
        b, e = float(b or 0), float(e or 0)
        if dsure: b, e = max(0.0, min(b, dsure - 0.5)), min(e, dsure)
        return [round(b, 2), round(e, 2)] if e - b >= 1.0 else None
    bolumler = [x for x in (bolum(drone.get("baslangic_sn"), drone.get("bitis_sn")),
                            bolum(drone.get("ikinci_baslangic_sn"), drone.get("ikinci_bitis_sn"))) if x]
    drone_var = bool(drone.get("kullan")) and bool(ilan.get("video_url")) and bool(bolumler)
    # Yönetmen "yazı var" diye reddetse de: drone.py temiz bandı bulduysa (yazılar kesildi) gerçek görüntü kullanılır.
    # En net ve hareketli 5 sn'lik bölüm seçilir (Coşkun Bey: ilana eklenen drone videosu kullanılsın).
    if not drone_var and dbilgi.get("puanlar") and ilan.get("video_url") and dsure >= 4:
        P = dbilgi["puanlar"]; ennet = max(x["netlik"] for x in P) or 1
        def pencere(b):
            xs = [x for x in P if b <= x["sn"] < b + 5]
            return sum(x["netlik"] / ennet + (0.3 if x["hareket"] > 0.3 else 0) for x in xs) / max(1, len(xs))
        adaylar = [x["sn"] for x in P if x["sn"] + 5 <= dsure]
        if adaylar:
            b0 = max(adaylar, key=pencere)
            bolumler = [[round(b0, 2), round(min(dsure, b0 + 5), 2)]]
            drone_var = True
    # Yönetmen video varken drone sahnesi kurmadıysa: kanca dışındaki ilk foto sahnesi drone olur (gerçek havadan görüntü fotoğraftan güçlüdür)
    if drone_var and not any(x.get("tip") == "drone" for x in plan.get("sahneler") or []):
        for x in (plan.get("sahneler") or [])[1:]:
            if x.get("tip") == "foto": x["tip"] = "drone"; break
    if drone_var and len(bolumler) < 2 and sum(1 for x in plan.get("sahneler") or [] if x.get("tip") == "drone") > 1:
        bolumler.append(bolumler[0])
    TR = str.maketrans("ıİçÇşŞğĞüÜöÖ", "iIcCsSgGuUoO")
    ilan_m2 = float(ilan.get("area_m2") or 0); tkgm_m2 = float((lp or {}).get("area_m2") or 0)
    m2_uyumsuz = bool(ilan_m2 and tkgm_m2 and abs(ilan_m2 - tkgm_m2) / tkgm_m2 > 0.10)
    sahneler, gosterilen_m2 = [], set()
    for s in plan["sahneler"]:
        s = dict(s); s["ses"] = sesler[s["no"]]
        if s.get("tip") not in ("harita", "drone", "foto", "bilgi", "fiyat", "kapanis"): s["tip"] = "foto"   # "kanca" vb. bilinmeyen tip
        if s["tip"] == "harita":
            if m2_uyumsuz:                     # kat irtifaklı bölüm: çizilen sınır ana parsel
                s["m2"] = ""; s["harita_etiket"] = "Ana parsel"
            if "/" not in (s.get("yer") or "") and ilan.get("region") and ilan.get("neighborhood"):
                s["yer"] = f"{ilan['region']} / {str(ilan['neighborhood']).replace('Mahallesi', '').strip()}"
        for alan, enfazla in (("not", 3), ("baslik", 4)):          # iç notlar/uyarılar ekrana sızmasın
            v = (s.get(alan) or "").strip()
            if len(v.split()) > enfazla or ":" in v or "m² ile" in v: v = ""
            s[alan] = (v[:1].upper() + v[1:]) if v else ""           # ilk harf büyük
        rak = lambda v: re.sub(r"\D", "", str(v or ""))
        for alan in ("not", "baslik"):        # m² ekranda zaten büyük yazıyla var: başlıkta/notta tekrar yazma
            if s.get(alan) and rak(s.get("m2")) and rak(s.get("m2")) in rak(s[alan]): s[alan] = ""
        if s.get("not") and s.get("baslik") and re.sub(r"\W", "", s["not"].lower()) == re.sub(r"\W", "", s["baslik"].lower()): s["not"] = ""   # başlıkla aynı not tekrar yazılmaz
        if s["tip"] == "drone" and not drone_var: s["tip"] = "foto"
        if s["tip"] == "fiyat" and konut and s.get("foto_no") in kullanilan and uygun(s.get("foto_no")):
            n = s["foto_no"]                   # konut: fiyat, yönetmenin seçtiği vitrin karesinde (zayıf yeni kare yerine tekrar)
            s["foto"] = fotolar[n - 1]
            s["islemler"] = konut_islem(n, [x.translate(TR).lower() for x in ((bilgi.get(n) or {}).get("islemler") or [])])
        elif s["tip"] in ("foto", "bilgi", "fiyat"):
            istenen_no = s.get("foto_no")
            n = ver(istenen_no, s.get("oda") if konut else None)
            if n:
                zo = (zeka.get(n) or {}).get("oda")
                if konut and n != istenen_no and zo and zo not in ("plan", "afiş", "render", "boş oda") and zo != (s.get("oda") or "").lower():
                    s["oda"] = zo[:1].upper() + zo[1:]   # foto değiştiyse etiket yeni fotoğrafa uysun (banyoya "Dış cephe" yazılmasın)
                s["foto_no"] = n; s["foto"] = fotolar[n - 1]
                s["islemler"] = konut_islem(n, [x.translate(TR).lower() for x in ((bilgi.get(n) or {}).get("islemler") or [])])
                z = zeka.get(n)
                if konut and not s.get("oda") and z and z.get("oda") not in (None, "plan", "afiş", "render", "boş oda") and z.get("oda_guveni", 0) >= 0.6:
                    s["oda"] = z["oda"]                # konut: Yönetmen oda yazmadıysa ölçülen oda
                if z: s["yerlesim"] = {k: z[k] for k in ("yazi_bandi", "bant_yukleri", "logo_kosesi", "kirpma_merkez_x") if k in z}
                s["kadraj"] = kadraj_sec(s.get("kadraj"), z)
                odak_x(s, "odak_x", "yerlesim")
            n2 = ver_ikinci(s.get("ikinci_foto_no")) if s["tip"] in ("foto", "bilgi") else None
            s["ikinci_foto_no"] = n2
            if n2:                             # sahne ortasında farklı açıya kesme (plan 3 sn'den uzun kalmasın)
                s["foto2"] = fotolar[n2 - 1]
                o2 = (zeka.get(n2) or {}).get("oda")
                DIS = {"dış cephe", "teras", "balkon", "bahçe", "manzara", "site alanı"}
                if konut and o2 and o2 not in ("plan", "afiş", "render", "boş oda"):
                    s["oda2"] = s["oda"] if (s.get("oda") or "").lower() in DIS and o2 in DIS else o2   # dış mekânda Yönetmen'in etiketi geçerli (yazılım cepheyi "teras" sanabiliyor)
                s["islemler2"] = konut_islem(n2, [x.translate(TR).lower() for x in ((bilgi.get(n2) or {}).get("islemler") or [])])
                z2 = zeka.get(n2)
                if z2: s["yerlesim2"] = {k: z2[k] for k in ("yazi_bandi", "bant_yukleri", "logo_kosesi", "kirpma_merkez_x") if k in z2}
                s["kadraj2"] = kadraj_sec(s.get("kadraj2"), z2)
                odak_x(s, "odak_x2", "yerlesim2")
        if s.get("m2"): s["m2"] = "".join(ch for ch in str(s["m2"]) if ch.isdigit() or ch in ".,").strip(".,")
        if s.get("m2") and s["tip"] != "harita":             # aynı m² ekranda bir kez (her sahnede tekrar etmesin)
            if s["m2"] in gosterilen_m2: s["m2"] = ""
            else: gosterilen_m2.add(s["m2"])
        sahneler.append(s)
    galeri = [fotolar[n - 1] for n in (kullanilan + [x for x in sira if x not in kullanilan])][:6]
    kapak_no = next((n for n in cesitli if uygun(n)), None) or (kullanilan[0] if kullanilan else (sira[0] if sira else None))
    if konut:   # konut kapağı: vitrin karesi (havuz > dış cephe > manzara > teras > salon ...); banyo/koridor/boş oda asla
        ONCELIK = ["havuz", "dış cephe", "manzara", "teras", "salon", "bahçe", "balkon", "mutfak", "site alanı", "bina girişi"]
        adaylar = [n for n in range(1, len(fotolar) + 1) if uygun(n) and (zeka.get(n) or {}).get("oda") in ONCELIK]
        if adaylar:
            kapak_no = min(adaylar, key=lambda n: (ONCELIK.index(zeka[n]["oda"]), -(zeka[n].get("estetik") or 0)))
    # konum avantajı: Yönetmen merkeze uzaklığı hesapladıysa (bilgi.merkeze_uzaklik) mesafe kartı mutlaka çıksın
    mu = (y.get("bilgi") or {}).get("merkeze_uzaklik") or {}
    merkez_yazi = f"{mu.get('ilce')} merkeze {mu.get('mesafe')}" if mu.get("ilce") and mu.get("mesafe") else ""
    if not any(s_.get("merkez") for s_ in sahneler) and (merkez_yazi or ilan.get("sea_distance")):
        hedef = next((s_ for s_ in sahneler if s_["tip"] in ("bilgi", "foto") and re.search(r"deniz|merkez", s_.get("soz") or "", re.I)), None)
        if hedef:
            hedef["tip"] = "bilgi"; hedef["konum_karti"] = True
            if merkez_yazi and re.search(r"merkez", hedef.get("soz") or "", re.I): hedef["merkez"] = merkez_yazi
            if ilan.get("sea_distance") and not hedef.get("deniz"): hedef["deniz"] = str(ilan.get("sea_distance"))
    for s_ in sahneler:
        if s_.get("merkez"):
            s_["konum_karti"] = True
            if mu.get("ilce") and not re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]{3,}", re.sub(r"\b(km|m)\b", "", s_["merkez"])):
                s_["merkez"] = f"{mu['ilce']} merkeze {s_['merkez'].strip()}"
    job = {"ilan_id": y["ilan_id"], "ilan": {k: ilan.get(k) for k in ("title", "city", "region", "neighborhood", "category", "alt_tur", "konut", "room_count", "area_m2", "price", "sea_distance", "imar_status", "ada", "parsel")},
           "kapak_foto": fotolar[kapak_no - 1] if kapak_no else None,
           "parsel": (lp or {}).get("geojson"), "galeri": galeri,
           # panel → "Uydudan drone fotoğrafı → İlana ekle": yanında parsel çizgisiz temiz görüntü + parsel maskesi yüklenir
           # yoksa "Yapay zekâ ile 3B drone görünümü" (yz-drone-): etiketsiz ham görsel; maske sarı çerçeveden çıkarılır
           "uydu_yakin": next(({"temiz": u.rsplit(".", 1)[0] + ".temiz.jpg", "maske": u.rsplit(".", 1)[0] + ".maske.png"}
                               for u in fotolar if "/uydu-drone-" in u), None)
                         or next(({"ham": u.rsplit(".", 1)[0] + ".ham.jpg", "tur": "yz"}
                                  for u in fotolar if "/yz-drone-" in u), None),
           "drone": ({"video": ilan["video_url"], "baslangic_sn": bolumler[0][0], "bitis_sn": bolumler[0][1], "bolumler": bolumler,
                      "bant": dbilgi.get("bant") if dbilgi.get("hazir_kurgu") else None,
                      "puanlar": dbilgi.get("puanlar") or [], "sure": dsure or None} if drone_var else None),
           "uyarilar": (["İlanda gerçek fotoğraf yok; videoda ilan görselleri (görselleştirme) kullanıldı."] if temsili else []) + (plan.get("uyarilar") or []) + [f"Eksik çekim: {x}" for x in (plan.get("eksik_cekimler") or [])],
           # Yönetmen V2: paylaşım yazısı ve rapor (site akışı, onay ekranı ve sosyal medya aynı metni kullanır)
           "aciklama": plan.get("aciklama") or "", "hashtagler": plan.get("hashtagler") or [], "youtube_baslik": plan.get("youtube_baslik") or "",
           "altyazi": plan.get("altyazi", True) is not False,
           # süre kararı yönetmende: 30 sn, senaryo gerektirirse en fazla 40 sn (şablon +2 sn pay tanır, aşarsa sesi en fazla %10 hızlandırır)
           "hedef_sure_sn": (max(15, min(25, int(round(float(plan.get("hedef_sure_sn") or 25))))) if plan.get("reklam") else max(30, min(40, int(round(float(plan.get("hedef_sure_sn") or 30)))))),
           "reklam": plan.get("reklam") or "", "sure_gerekce": plan.get("sure_gerekce") or "", "kalite": plan.get("kalite") or {},
           "eksik_cekimler": plan.get("eksik_cekimler") or [], "yardimci_program_onerileri": plan.get("yardimci_program_onerileri") or [],
           "sahneler": sahneler}
    json.dump(job, open(a.cikis, "w"), ensure_ascii=False, indent=1)
    for s in sahneler: print(s["no"], s["tip"], s.get("foto_no"), s.get("ikinci_foto_no"), s.get("hareket"), s.get("gecis"), s.get("islemler"), "|", s["soz"])
    print("galeri:", [fotolar.index(u) + 1 for u in galeri])


if __name__ == "__main__":
    main()
