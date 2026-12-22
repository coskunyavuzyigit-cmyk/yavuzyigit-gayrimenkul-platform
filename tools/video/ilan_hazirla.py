"""Tek ilan için uçtan uca video: foto indir -> ölçüm -> görsel zekâ -> Yönetmen -> sesler -> plan -> render -> kontrol.
Kullanım: python hazirla.py <klasor> <ad>   (klasor/ilan.json hazır olmalı; varsa klasor/analiz/drone_bilgi.json + kareler.json)
"""
import json, os, re, subprocess, sys, time, urllib.request
from PIL import Image

V = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, V)
import foto  # noqa

d, ad = sys.argv[1], sys.argv[2]
os.chdir(d)
ilan = json.load(open("ilan.json")); ilan = ilan[0] if isinstance(ilan, list) else ilan
konut = ilan.get("category") in ("ev", "arsa-ev") or bool(ilan.get("alt_tur"))
log = lambda *a: print(time.strftime("%H:%M:%S"), *a, flush=True)

def sh(cmd, **kw):
    log("$", cmd if isinstance(cmd, str) else " ".join(cmd)[:200])
    subprocess.run(cmd, check=True, shell=isinstance(cmd, str), **kw)

# 0) ÖN KONTROL: ilan bilgisinde soru varsa üretim başlamaz (hata baştan yakalanır)
import on_kontrol
ok = on_kontrol.ilan_denetle(ilan)
json.dump(ok, open("on_kontrol.json", "w"), ensure_ascii=False, indent=1)
for u in ok["uyarilar"]: log("UYARI:", u)
if ok["sorular"] and not os.environ.get("ON_KONTROL_ATLA"):
    for q in ok["sorular"]: log("SORU:", q)
    raise SystemExit("ÖN KONTROL: ilan bilgisi netleşmeden video üretilmez")

# 1) fotoğraflar (Yönetmen ilk 12'yi görür)
os.makedirs("foto", exist_ok=True)
fotolar = [u for u in ilan["images"] if isinstance(u, str) and u.lower().split("?")[0].rsplit(".", 1)[-1] in ("jpg", "jpeg", "png", "webp")][:12]
# İndirilemeyen (silinmiş / eski depoda kalmış) fotoğraf atlanır; video kalan fotoğraflarla çıkar.
_iyi = []
for u in fotolar:
    i = len(_iyi) + 1
    if os.path.exists(f"foto/{i}.jpg") and os.path.getsize(f"foto/{i}.jpg") > 1000:
        _iyi.append(u); continue
    r = subprocess.run(["curl", "-sSL", "--fail", "--retry", "2", "-o", f"foto/{i}.jpg", u])
    if r.returncode == 0 and os.path.getsize(f"foto/{i}.jpg") > 1000:
        _iyi.append(u)
    else:
        log("FOTOĞRAF İNDİRİLEMEDİ, atlandı:", u)
        if os.path.exists(f"foto/{i}.jpg"): os.remove(f"foto/{i}.jpg")
if len(_iyi) < len(fotolar): log(f"{len(fotolar) - len(_iyi)} fotoğraf indirilemedi; {len(_iyi)} fotoğrafla devam")
fotolar = _iyi
if len(fotolar) < 3: raise SystemExit("İndirilebilen fotoğraf 3'ten az; video yapılmadı")
yollar = [f"foto/{i}.jpg" for i in range(1, len(fotolar) + 1)]

# 2) ölçüm
if not os.path.exists("olcum.json"):
    ol = []
    for i, y in enumerate(yollar, 1):
        im = Image.open(y); r = foto.analiz(im); r = dict(r); r["no"] = i; ol.append(r)
    json.dump(ol, open("olcum.json", "w"), ensure_ascii=False)

# 3) görsel zekâ
if not os.path.exists("zeka.json"):
    import fcntl
    zk = open(os.path.join(os.environ.get("TMPDIR", "/tmp"), "zeka.lock"), "w"); fcntl.flock(zk, fcntl.LOCK_EX)
    with open("zeka.json", "w") as f, open("zeka.log", "w") as e:
        r = subprocess.run([sys.executable, f"{V}/gorsel_zeka.py", *yollar] + (["--konut"] if konut else []), stdout=f, stderr=e)
    if r.returncode != 0:
        print(open("zeka.log").read()[-3000:], flush=True); os.remove("zeka.json")
        raise SystemExit("görsel zekâ çalışmadı")
    zk.close()

# 3b) Panel → "Uydudan drone fotoğrafı" → "İlana ekle" ile gelen görseller (dosya adı .../uydu-drone-<zaman>.jpg).
# Uydu görüntüsünden renk/ışık/netlik ile dönüştürülmüştür (yeni bir şey çizilmez), gerçek drone çekimi DEĞİLDİR.
# Yönetmen'e "tur" alanıyla söylenir ve
# görsel/afiş sanılıp elenmesin diye kullanılabilir işaretlenir.
UYDU_DRONE_TUR = ("uydudan drone fotoğrafı (uydu görüntüsünden dönüştürülmüş yukarıdan bakış, gerçek drone çekimi değil; "
                  "harita/uydu açılışının hemen ardından parseli yakından gösteren arsa sahnesi olarak kullan, "
                  "'drone ile çektik' deme; içerik sınıfı: gerçek drone)")
zj = json.load(open("zeka.json"))
zliste = zj["fotograflar"] if isinstance(zj, dict) else zj
degisti = False
for z in zliste:
    n = z.get("no")
    if isinstance(n, int) and 1 <= n <= len(fotolar) and "/uydu-drone-" in fotolar[n - 1] and z.get("kaynak") != "uydu_drone":
        z.update(kaynak="uydu_drone", tur=UYDU_DRONE_TUR, kullanilamaz=False, yasak_olasilik=0.0)
        degisti = True
        log(f"Foto {n}: uydudan dönüştürülmüş drone fotoğrafı olarak işaretlendi")
# Panel → "Yapay zekâ ile 3B drone görünümü" (…/yz-drone-<zaman>.jpg): evler/ağaçlar yapay zekâ ile yeniden çizilmiş
# TEMSİLİ görsel. Gerçek çekim gibi sunulmasın diye "görselleştirme" sayılır (plan_isi YASAK → yalnız ilanda başka
# gerçek fotoğraf yoksa, uyarıyla kullanılır).
YZ_DRONE_TUR = "görselleştirme (yapay zekâ ile üretilmiş temsili eğik drone görünümü; gerçek çekim değil)"
for z in zliste:
    n = z.get("no")
    if isinstance(n, int) and 1 <= n <= len(fotolar) and "/yz-drone-" in fotolar[n - 1] and z.get("kaynak") != "yz_drone":
        z.update(kaynak="yz_drone", tur=YZ_DRONE_TUR, kullanilamaz=True)
        degisti = True
        log(f"Foto {n}: yapay zekâ görselleştirmesi olarak işaretlendi (gerçek fotoğraf yerine kullanılmaz)")
# Panel → "Arsaya ev yerleştir" (…/yz-ev-<zaman>.jpg; eski etiketsiz olanlar …/ev-<8 hex>.jpg): arsaya yapay zekâ ile
# çizilmiş, GERÇEKTE OLMAYAN ev. Görselleştirme sayılır, gerçek fotoğraf yerine kullanılmaz.
YZ_EV_TUR = "görselleştirme (yapay zekâ ile arsaya yerleştirilmiş temsili ev; gerçekte yok, gerçek çekim değil)"
YZ_EV = re.compile(r"/(yz-ev-[^/]*|ev-[0-9a-f]{8})\.jpe?g(\?|$)", re.I)
for z in zliste:
    n = z.get("no")
    if isinstance(n, int) and 1 <= n <= len(fotolar) and YZ_EV.search(fotolar[n - 1]) and z.get("kaynak") != "yz_ev":
        z.update(kaynak="yz_ev", tur=YZ_EV_TUR, kullanilamaz=True)
        degisti = True
        log(f"Foto {n}: yapay zekâ ile yerleştirilmiş temsili ev olarak işaretlendi (gerçek fotoğraf yerine kullanılmaz)")
if degisti:
    json.dump(zj, open("zeka.json", "w"), ensure_ascii=False)

# 4) Yönetmen (+ ön kontrol). Plan hatalıysa Yönetmen hatalarla birlikte en çok 3 kez yeniden çalışır.
import on_kontrol as _ok
# Kalıp plan ucuz ve ilan verisinden üretilir: önbellekteki eski kalıp plan kullanılmaz (ilan/kod düzeltmesi hemen yansısın).
if os.environ.get("PLAN_MODU", "kalip") != "yonetmen" and os.path.exists("yanit.json"):
    try:
        _p = json.load(open("yanit.json")).get("plan", {})
        if _p.get("kalip") or _p.get("reklam"): os.remove("yanit.json")   # senaryo düzeltmesi hemen yansısın
    except Exception: pass
REKLAM_KODU = (os.environ.get("REKLAM_KODU") or "").strip().upper()
# VIDEO_FORMAT=yeni (varsayılan, Aralık 2026): kısa kalıp plan + sablon_v7 (arsada uydu açılışı, konutta Hızlı Vitrin).
# VIDEO_FORMAT=klasik: eski v6 (Yönetmen planı ve reklam kesimleri her zaman v6 ile çizilir).
YENI_BICIM = (os.environ.get("VIDEO_FORMAT", "yeni").strip().lower() != "klasik"
              and os.environ.get("PLAN_MODU", "kalip") != "yonetmen" and not REKLAM_KODU
              and not os.path.exists("analiz/drone_bilgi.json"))   # drone videolu ilan: v6 drone bölümlerini kullanır
for _deneme in range(3):
    if not os.path.exists("yanit.json"):
        istek = {"ilan_id": ilan["id"], "sadece_plan": True, "foto_olcumleri": json.load(open("olcum.json")), "gorsel_zeka": json.load(open("zeka.json"))}
        if os.environ.get("MODEL"): istek["model"] = os.environ["MODEL"]
        if ilan.get("ek_fotolar"): istek["ek_fotolar"] = ilan["ek_fotolar"]
        if ilan.get("ilan_duzelt"): istek["ilan_duzelt"] = ilan["ilan_duzelt"]
        if os.path.exists("analiz/drone_bilgi.json"):
            db = json.load(open("analiz/drone_bilgi.json"))
            istek["drone_bilgi"] = db; istek["video_suresi_sn"] = db.get("sure")
            istek["video_kareleri"] = json.load(open("analiz/kareler.json"))
        # Cümle bankası: Yönetmen sözleri yalnız bu kayıtlı/kaydedilecek cümlelerden seçer (Manus sesi hazır olsun).
        import cumle_bankasi
        istek["cumle_bankasi"] = cumle_bankasi.video_bankasi(ilan)
        if os.path.exists("onceki_hatalar.json"):
            istek["onceki_hatalar"] = json.load(open("onceki_hatalar.json"))
        json.dump(istek, open("istek.json", "w"), ensure_ascii=False)
        if REKLAM_KODU:  # reklam kesimi: onaylı senaryo birebir (Kışın Al, Yaza Hazır kampanyası, Aralık 2026)
            import reklam_plan
            log("reklam planı hazırlanıyor", REKLAM_KODU)
            y = reklam_plan.yap(ilan, fotolar, reklam_plan.senaryo_oku(REKLAM_KODU))
        elif os.environ.get("PLAN_MODU", "kalip") == "yonetmen":
            log("Yönetmen isteği gönderiliyor", f"(deneme {_deneme + 1})")
            import yonetmen_cagir  # Yönetmen akışı GitHub'da, OpenAI sitenin kapısından
            y = yonetmen_cagir.cagir("plan", istek)
        else:  # varsayılan: kalıp plan (yapay zekâsız, ücretsiz; sözler cümle bankasından)
            import kalip_plan
            log("kalıp plan hazırlanıyor")
            y = kalip_plan.yap(ilan, fotolar, json.load(open("zeka.json")), kisa=YENI_BICIM)
        json.dump(y, open("yanit.json", "w"), ensure_ascii=False, indent=1)
    y = json.load(open("yanit.json"))
    # data: adresli ek fotoğraflar çizimde yerel dosyadan okunur
    if any(isinstance(u, str) and u.startswith("data:") for u in y.get("fotolar", [])):
        y["fotolar"] = [os.path.abspath(f"foto/{i}.jpg") if isinstance(u, str) and u.startswith("data:") else u for i, u in enumerate(y["fotolar"], 1)]
        json.dump(y, open("yanit.json", "w"), ensure_ascii=False, indent=1)
    plan = y["plan"]; n = len(plan["sahneler"])
    # 4b) ÖN KONTROL: plan ilanla tutarlı mı (render'dan önce)
    ph = _ok.plan_denetle(ilan, plan, json.load(open("zeka.json")))
    if not ph or os.environ.get("ON_KONTROL_ATLA"):
        break
    for q in ph: log("PLAN HATASI:", q)
    json.dump(ph, open("onceki_hatalar.json", "w"), ensure_ascii=False)
    os.rename("yanit.json", f"yanit_hatali_{_deneme + 1}.json")
    # Kalıp/reklam planı ilan verisinden hep aynı çıkar: yeniden denemek aynı hatayı verir (Aralık 2026). Hemen dur;
    # sesi olmayan cümleler eksik_bildir.py ile panele gider (Video stüdyosu → Eksik Manus sesleri).
    if plan.get("kalip") or plan.get("reklam"):
        raise SystemExit("ÖN KONTROL: kalıp plan hatalı (çoğunlukla fiyat/m²/oda cümlesinin Manus sesi arşivde yok), render yapılmadı")
else:
    raise SystemExit("ÖN KONTROL: plan 3 denemede de hatalı, render yapılmadı")
log("plan:", n, "sahne;", [s.get("tip") for s in plan["sahneler"]], "drone:", plan.get("drone"))

# 5) sesler: Manus arşivi (ses_arsiv). Eksik cümle varsa eksik_sesler.json yazılır ve iş durur.
# SADECE_PLAN=1: plan + eksik ses listesi çıkarılır, video yapılmaz (toplu ses listesi için).
if os.environ.get("SADECE_PLAN"):
    import ses_manus
    try:
        ses_manus.sesle(plan["sahneler"], ".", ilan["id"])
        json.dump([], open("eksik_sesler.json", "w"))
    except SystemExit as e:
        log(str(e))
    log("SADECE_PLAN: plan ve ses listesi hazır"); raise SystemExit(0)
if not os.path.exists("ses.json"):
    import ses_manus
    ses = ses_manus.sesle(plan["sahneler"], ".", ilan["id"])
    if len(ses) < n: raise SystemExit("sesler eksik")
    json.dump(ses, open("ses.json", "w"))

# 6) plan + render + kontrol (render tek tek: bellek)
import fcntl
kilit = open(os.path.join(os.environ.get("TMPDIR", "/tmp"), "render.lock"), "w"); log("render sırası bekleniyor"); fcntl.flock(kilit, fcntl.LOCK_EX)
ek = ["--drone", "analiz/drone_bilgi.json"] if os.path.exists("analiz/drone_bilgi.json") else []
sh([sys.executable, f"{V}/plan_isi.py", "--yanit", "yanit.json", "--sesler", "ses.json", "--ilan", "ilan.json", "--cikis", "is.json", "--zeka", "zeka.json", *ek])
with open("render.log", "w") as f:
    sablon = "sablon_v7.py" if YENI_BICIM else "sablon_v6.py"
    log("şablon:", sablon)
    r = subprocess.run([sys.executable, f"{V}/{sablon}", "--is", "is.json", "--cikis", f"{ad}.mp4"], stdout=f, stderr=subprocess.STDOUT)
if r.returncode:
    print(open("render.log").read()[-2500:], flush=True)   # hata sebebi (ör. Whisper'ın duymadığı kayıtlı ses) iş kaydında görünsün
    # KENDİ KENDİNE TOPARLAN (Aralık 2026): Whisper bir kaydı duyamadıysa (çıkış 3) video tümden durmasın: o cümleler
    # bu çalışmada yokmuş gibi atlanır, plan yeniden kurulur ve bir kez daha çizilir. Cümleler bozuk_sesler.json'a
    # yazılır; eksik_bildir.py panele gönderir (Manus'ta yeniden okutulur). Kalıp plan dışında (Yönetmen/reklam) denenmez.
    bozuk = []
    try:
        import ses_kontrol
        rap = json.load(open(f"{ad}-ses.json"))
        bozuk = [x["soz"] for x in rap.get("sahneler") or [] if x.get("soz") and ses_kontrol.sorunlu_mu(x)]
    except Exception as e:
        log("ses raporu okunamadı:", e)
    kalip = os.environ.get("PLAN_MODU", "kalip") != "yonetmen" and not REKLAM_KODU
    if r.returncode == 3 and bozuk and kalip and not os.environ.get("SES_HARIC"):
        json.dump(bozuk, open("bozuk_sesler.json", "w"), ensure_ascii=False, indent=1)
        log("Whisper'ın duymadığı kayıt(lar) çıkarılıp yeniden deneniyor:", *bozuk)
        for f_ in ("yanit.json", "ses.json", "is.json"):
            if os.path.exists(f_): os.remove(f_)
        kilit.close()
        os.execve(sys.executable, [sys.executable, os.path.join(V, "ilan_hazirla.py"), os.getcwd(), ad],
                  {**os.environ, "SES_HARIC": os.path.abspath("bozuk_sesler.json")})
    raise SystemExit(f"render başarısız (çıkış {r.returncode})")
sh([sys.executable, f"{V}/video_kontrol.py", f"{ad}.mp4", "is.json"])
log("BİTTİ", ad)
