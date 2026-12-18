"""YALNIZ drone videosundan uçtan uca Reels: video indir -> hareket/kalite analizi -> kalıp plan (drone_kalip, yapay zekâsız) -> Manus sesleri (yalnız arşiv)
-> is.json -> sablon_v6 (drone kurgusu) -> otomatik kontrol.

Kullanım: python drone_is_hazirla.py <girdi.json> <klasor>
girdi.json (panelin "Drone Video" bölümünden; GET /api/public/drone-isleri):
  {"id": "...", "is_id": "drone-...", "video_url": "https://...", "listing_id": "ilan_..." | null,
   "bilgi": {"baslik", "il", "bolge", "mahalle", "m2", "fiyat", "imar", "tapu_turu", "ruhsat", "deniz", "merkez",
             "yol", "altyapi", "alt_tur", "ev_m2", "oda", "notlar", "ilan_linki"},
   "parsel": <GeoJSON> | null}
Çıktı: klasor/video.mp4, klasor/video-kapak.jpg, klasor/is.json
"""
import json, os, re, subprocess, sys, time, urllib.request

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import drone, drone_kurgu  # noqa: E402

log = lambda *a: print(time.strftime("%H:%M:%S"), *a, flush=True)


YASAK_SOZ = ["sınırları işaretli", "sınırlar önünüzde", "sınırları net", "sınırları önünüzde", "huzurlu yaşam", "ferah ortam",
             "özgür yaşam", "hayalinizdeki", "eşsiz", "kaçırılmayacak", "evli arsa", "bahçeli evli",
             "muhteşem", "büyüleyici", "şahane", "rüya gibi", "değerli takipçiler", "emekliler için", "aileler için"]
# söz -> bu bilgi yalnız bilgi alanlarında/notlarda geçiyorsa söylenebilir
IDDIA = [(r"tapu", r"tapu"), (r"ruhsat|inşaat izni", r"ruhsat|inşaat izni|izin"), (r"\byol\b|yola|cephe|asfalt|ulaşım", r"\byol|cephe|asfalt|ulaşım"),
         (r"elektrik|\bsu\b|altyapı", r"elektrik|\bsu\b|altyapı"), (r"deniz", r"deniz"), (r"merkez", r"merkez")]


def soz_hatalari(plan, b):
    """Üretimden önce söz kontrolü: yasak dolgu/görüntü iddiası, bilgide olmayan iddia, evli ilanda 'arsa' satışı."""
    kaynak = " ".join(str(v) for k, v in b.items() if k not in ("ilan_linki",) and v).lower()
    hatalar = []
    for s in plan.get("sahneler") or []:
        soz = (s.get("soz") or "").lower()
        for y in YASAK_SOZ:
            if y in soz: hatalar.append(f"Sahne {s.get('no')}: \"{y}\" kullanılmış (yasak ifade).")
        for iddia, kanit in IDDIA:
            if re.search(iddia, soz) and not re.search(kanit, kaynak):
                hatalar.append(f"Sahne {s.get('no')}: \"{re.search(iddia, soz).group(0)}\" bilgisi ilan bilgisinde/notlarda yok, uydurma; çıkar.")
        if s.get("tip") != "kapanis" and len(soz.split()) > 14:
            hatalar.append(f"Sahne {s.get('no')}: {len(soz.split())} kelime; en çok 12 kelimelik tek cümle olmalı.")
        if b.get("alt_tur") and re.search(r"\b(bu|satılık) arsa\b", soz):
            hatalar.append(f"Sahne {s.get('no')}: üzerinde ev var, satılan şey ev; 'arsa' diye satma.")
    toplam = sum(len((x.get("soz") or "").split()) for x in plan.get("sahneler") or [] if x.get("tip") != "kapanis")
    if toplam > 78: hatalar.append(f"Kapanış hariç toplam {toplam} kelime; 55–70 kelime olmalı.")
    return hatalar


def main():
    girdi, d = os.path.abspath(sys.argv[1]), sys.argv[2]
    os.makedirs(d, exist_ok=True); os.chdir(d)
    g = json.load(open(girdi))
    b = dict(g.get("bilgi") or {})
    # Panel is_id'yi boş gönderebiliyor (Cloudflare, Aralık 2026): eski biçim "drone-<tiresiz id>" kullanılır (iş akışıyla aynı).
    is_id = g.get("is_id") or ("drone-" + (str(g.get("id") or "").replace("-", "") or str(int(time.time()))))
    # MÜLK TÜRÜ (Coşkun Bey: "üzerinde ev varsa satılan ev demektir, arsa değil"): tür seçilmemiş ama başlık/notlar
    # üzerinde ev olduğunu söylüyorsa müstakil ev sayılır (kapanış "EV", kapak ve söz evi anlatır). "Ev yapılabilir" arsa kalır.
    # Panelde ev m² / oda yazıldıysa Yönetmen bunu somut bilgi olarak notlarda görsün
    if b.get("alt_tur") and (b.get("ev_m2") or b.get("oda")):
        ek = " ".join(x for x in [f"{int(b['ev_m2'])} m²" if b.get("ev_m2") else "", str(b.get("oda") or "")] if x)
        tur = {"villa": "villa", "daire": "daire"}.get(b["alt_tur"], "müstakil ev")
        b["notlar"] = f"Ev: {ek} {tur}. " + (b.get("notlar") or "")
    if not b.get("alt_tur"):
        metin = f"{b.get('baslik') or ''} {b.get('notlar') or ''}"
        ev = re.search(r"(arsa\s+i[çc]inde|bah[çc]eli|m[üu]stakil|tek\s+katl[ıi]|dubleks|tripleks|k[öo]y)\s+(\S+\s+){0,2}ev\b|\bevi?\s+(ve|ile)\s+(arsa|bah[çc]e)|\bvilla\b", metin, re.I)
        if ev and not re.search(r"ev\s+yap|ev\s+in[şs]a|yap[ıi]labilir", ev.group(0), re.I):
            b["alt_tur"] = "villa" if re.search(r"villa", metin, re.I) else "mustakil_ev"
            log("mülk türü: başlık/notlarda ev geçiyor ->", b["alt_tur"])
    # 1) video
    if not os.path.exists("kaynak.mp4"):
        log("video indiriliyor")
        subprocess.run(["curl", "-sSL", "--fail", "--retry", "3", "-o", "kaynak.mp4", g["video_url"]], check=True)
    # 2) analiz (hareket türü, sarsıntı, ufuk, ışık, aday bölümler)
    if not os.path.exists("analiz.json"):
        log("drone analizi")
        bilgi, kareler = drone.analiz("kaynak.mp4")
        if not bilgi: raise SystemExit("video okunamadı")
        json.dump(bilgi, open("analiz.json", "w"), ensure_ascii=False); json.dump(kareler, open("kareler.json", "w"))
    an = json.load(open("analiz.json")); kareler = json.load(open("kareler.json"))
    bant = an["bant"] if an.get("hazir_kurgu") else None
    log("süre", an["sure"], "hareket", an.get("hareket_ozeti"), "aday bölüm", len(an.get("bolumler") or []))
    # 3) kapak ve kapanış galerisi: en iyi bölümlerin ortasından iyileştirilmiş kareler
    os.makedirs("kare", exist_ok=True)
    iyi = sorted(an.get("bolumler") or [], key=lambda x: -x["puan"])[:6] or [{"bas": an["sure"] * 0.3, "bit": an["sure"] * 0.3 + 1}]
    galeri = []
    for i, bo in enumerate(iyi, 1):
        yol = os.path.abspath(f"kare/{i}.jpg")
        if not os.path.exists(yol): drone_kurgu.kare_al("kaynak.mp4", (bo["bas"] + bo["bit"]) / 2, yol, bant)
        galeri.append(yol)
    # 4) Plan: kalıp (varsayılan, yapay zekâsız) ya da PLAN_MODU=yonetmen ile Drone Yönetmen
    #    drone_planlar/<is_id>.json varsa o plan kullanılır (seslendirilmiş eski planla yeniden kurgu: ses kredisi harcanmaz)
    sabit = os.path.join(V, "drone_planlar", is_id + ".json")
    if not os.path.exists("yanit.json") and os.path.exists(sabit):
        log("kayıtlı plan kullanılıyor:", sabit); json.dump(json.load(open(sabit)), open("yanit.json", "w"), ensure_ascii=False)
    if not os.path.exists("yanit.json") and os.environ.get("PLAN_MODU", "kalip") != "yonetmen":
        # Kalıp plan (Aralık 2026, Coşkun Bey: "Yönetmen işe yaramıyor"): yapay zekâsız, yalnız arşivdeki Manus cümleleri
        import drone_kalip
        log("kalıp plan (Yönetmen yok)")
        y = drone_kalip.yap(b, an, bool(g.get("parsel")), is_id)
        for h in soz_hatalari(y["plan"], b): log("söz uyarısı:", h)
        for c in drone_kalip.eksikleri_yaz(y["plan"]): log("Manus arşivinde yok, söylenmedi:", c)
        json.dump(y, open("yanit.json", "w"), ensure_ascii=False, indent=1)
    if not os.path.exists("yanit.json"):   # PLAN_MODU=yonetmen (eski yol, OpenAI gerekir)
        istek = {"is_id": is_id, "sadece_plan": True, "bilgi": b, "parsel_var": bool(g.get("parsel")),
                 "video": {"sure": an["sure"], "hareket_ozeti": an.get("hareket_ozeti"), "hazir_kurgu": an.get("hazir_kurgu"),
                           "bolumler": an.get("bolumler") or []},
                 "kareler": kareler}
        for deneme in range(3):
            log("Drone Yönetmen isteği gönderiliyor", f"(deneme {deneme + 1})")
            import yonetmen_cagir  # Yönetmen akışı GitHub'da, OpenAI sitenin kapısından
            y = yonetmen_cagir.cagir("drone", istek)
            hatalar = soz_hatalari(y["plan"], b)
            if not hatalar: break
            log("söz kontrolü hataları:", *hatalar)
            istek["onceki_hatalar"] = hatalar  # Yönetmen bir sonraki denemede bunları düzeltir
        json.dump(y, open("yanit.json", "w"), ensure_ascii=False, indent=1)
    y = json.load(open("yanit.json")); plan = y["plan"]; n = len(plan["sahneler"])
    for s in plan["sahneler"]: log(s["no"], s["tip"], s.get("video_bolum"), s.get("kadraj"), s.get("hiz"), "|", s["soz"])
    # 5) sesler: Manus, önbellekli (ses_manus.py): daha önce seslendirilmiş cümle bir daha Manus'a gitmez.
    if not os.path.exists("ses.json"):
        import ses_manus
        ses = ses_manus.sesle(plan["sahneler"], ".", is_id)
        ses = {k: os.path.abspath(v) for k, v in ses.items()}
        if len(ses) < n: raise SystemExit("sesler eksik")
        json.dump(ses, open("ses.json", "w"))
    sesler = {int(k): v for k, v in json.load(open("ses.json")).items()}
    # 6) iş dosyası (sablon_v6)
    sahneler, gosterilen_m2 = [], set()
    for s in plan["sahneler"]:
        s = dict(s); s["ses"] = sesler[s["no"]]
        if s["tip"] not in ("harita", "foto", "bilgi", "fiyat", "kapanis"): s["tip"] = "foto"
        if s["tip"] == "harita" and not g.get("parsel"): s["tip"] = "foto"
        if s["tip"] in ("foto", "bilgi") and re.search(r"\blira", s.get("soz") or "", re.I) and not (s.get("deniz") or s.get("merkez")):
            s["tip"] = "fiyat"                     # fiyat söyleyen sahne fiyat kutusuyla çıksın
        if s["tip"] == "harita" and b.get("bolge") and b.get("mahalle"): s["yer"] = f"{b['bolge']} / {str(b['mahalle']).replace('Mahallesi', '').strip()}"
        for alan, enfazla in (("not", 3), ("baslik", 4)):
            v = (s.get(alan) or "").strip()
            s[alan] = (v[:1].upper() + v[1:]) if v and len(v.split()) <= enfazla else ""
        if s.get("m2"):
            s["m2"] = "".join(ch for ch in str(s["m2"]) if ch.isdigit() or ch in ".,").strip(".,")
            if s["m2"] in gosterilen_m2 and s["tip"] != "harita": s["m2"] = ""
            else: gosterilen_m2.add(s["m2"])
        if s["tip"] == "bilgi" and (s.get("deniz") or s.get("merkez")): s["konum_karti"] = True
        if s["tip"] == "fiyat" and not s.get("fiyat") and b.get("fiyat"):
            s["fiyat"] = f"{int(float(b['fiyat'])):,}".replace(",", ".") + " TL"
        sahneler.append(s)
    kategori = "ev" if b.get("alt_tur") else "arsa"
    job = {"ilan_id": g.get("listing_id") or "", "kaynak": "drone", "is_id": is_id,
           "ilan": {"title": b.get("baslik"), "city": b.get("il") or "Sakarya", "region": b.get("bolge"), "neighborhood": b.get("mahalle"),
                    "category": kategori, "alt_tur": b.get("alt_tur"), "area_m2": b.get("m2"), "price": b.get("fiyat"),
                    "sea_distance": b.get("deniz"), "imar_status": b.get("imar")},
           "kapak_foto": galeri[0], "galeri": galeri, "parsel": g.get("parsel"),
           "drone": {"video": os.path.abspath("kaynak.mp4"), "bolumler": [s["video_bolum"] for s in sahneler if s.get("video_bolum")] or [[0, 5]],
                     "bant": bant, "puanlar": an.get("puanlar") or [], "sure": an["sure"]},
           "uyarilar": (plan.get("uyarilar") or []) + [f"Eksik çekim: {x}" for x in (plan.get("eksik_cekimler") or [])],
           "aciklama": plan.get("aciklama") or "", "hashtagler": plan.get("hashtagler") or [], "youtube_baslik": plan.get("youtube_baslik") or "",
           "altyazi": plan.get("altyazi", True) is not False,
           "hedef_sure_sn": max(30, min(40, int(round(float(plan.get("hedef_sure_sn") or 30))))),
           "kalite": plan.get("kalite") or {}, "eksik_cekimler": plan.get("eksik_cekimler") or [], "sahneler": sahneler}
    json.dump(job, open("is.json", "w"), ensure_ascii=False, indent=1)
    # 7) çizim + kontrol
    if not os.path.exists("video.mp4"):
        with open("render.log", "w") as f:
            r = subprocess.run([sys.executable, os.path.join(V, "sablon_v6.py"), "--is", "is.json", "--cikis", "video.mp4"], stdout=f, stderr=subprocess.STDOUT)
        if r.returncode:
            print(open("render.log").read()[-4000:], flush=True)   # hata nedeni iş kaydında görünsün
            raise SystemExit("çizim hatası")
    subprocess.run([sys.executable, os.path.join(V, "video_kontrol.py"), "video.mp4", "is.json"])
    log("BİTTİ", is_id)


if __name__ == "__main__":
    main()
