"""Tek ilan için uçtan uca video: foto indir -> ölçüm -> görsel zekâ -> Yönetmen -> sesler -> plan -> render -> kontrol.
Kullanım: python hazirla.py <klasor> <ad>   (klasor/ilan.json hazır olmalı; varsa klasor/analiz/drone_bilgi.json + kareler.json)
"""
import json, os, subprocess, sys, time, urllib.request
from PIL import Image

V = "/home/claude/yavuzyigit-gayrimenkul-platform/tools/video"
sys.path.insert(0, V)
import foto  # noqa

N8N = "https://yavuzyigit.app.n8n.cloud/webhook/"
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
for i, u in enumerate(fotolar, 1):
    if not os.path.exists(f"foto/{i}.jpg"):
        sh(["curl", "-sSL", "--fail", "-o", f"foto/{i}.jpg", u])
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
    zk = open("/tmp/claude-0/zeka.lock", "w"); fcntl.flock(zk, fcntl.LOCK_EX)
    with open("zeka.json", "w") as f, open("zeka.log", "w") as e:
        subprocess.run([sys.executable, f"{V}/gorsel_zeka.py", *yollar] + (["--konut"] if konut else []), stdout=f, stderr=e, check=True)
    zk.close()

# 4) Yönetmen
if not os.path.exists("yanit.json"):
    istek = {"ilan_id": ilan["id"], "foto_olcumleri": json.load(open("olcum.json")), "gorsel_zeka": json.load(open("zeka.json"))}
    if ilan.get("ek_fotolar"): istek["ek_fotolar"] = ilan["ek_fotolar"]      # ilana henüz eklenmemiş foto (images'ın başındakiyle aynı sıra)
    if ilan.get("ilan_duzelt"): istek["ilan_duzelt"] = ilan["ilan_duzelt"]   # teyitli düzeltme (veritabanına dokunmadan)
    if os.path.exists("analiz/drone_bilgi.json"):
        db = json.load(open("analiz/drone_bilgi.json"))
        istek["drone_bilgi"] = db; istek["video_suresi_sn"] = db.get("sure")
        istek["video_kareleri"] = json.load(open("analiz/kareler.json"))
    json.dump(istek, open("istek.json", "w"), ensure_ascii=False)
    log("Yönetmen isteği gönderiliyor")
    req = urllib.request.Request(N8N + "video-yonetmen-k8p3", data=json.dumps(istek).encode(), headers={"Content-Type": "application/json"})
    y = json.load(urllib.request.urlopen(req, timeout=900))
    json.dump(y, open("yanit.json", "w"), ensure_ascii=False, indent=1)
y = json.load(open("yanit.json"))
# data: adresli ek fotoğraflar çizimde yerel dosyadan okunur
if any(isinstance(u, str) and u.startswith("data:") for u in y.get("fotolar", [])):
    y["fotolar"] = [os.path.abspath(f"foto/{i}.jpg") if isinstance(u, str) and u.startswith("data:") else u for i, u in enumerate(y["fotolar"], 1)]
    json.dump(y, open("yanit.json", "w"), ensure_ascii=False, indent=1)
plan = y["plan"]; n = len(plan["sahneler"])
# 4b) ÖN KONTROL: plan ilanla tutarlı mı (render'dan önce)
ph = on_kontrol.plan_denetle(ilan, plan, json.load(open("zeka.json")))
if ph:
    for q in ph: log("PLAN HATASI:", q)
    if not os.environ.get("ON_KONTROL_ATLA"): raise SystemExit("ÖN KONTROL: plan hatalı, render yapılmadı")
log("plan:", n, "sahne;", [s.get("tip") for s in plan["sahneler"]], "drone:", plan.get("drone"))

# 5) sesler
if not os.path.exists("ses.json"):
    for _ in range(120):
        time.sleep(20)
        try:
            s = json.load(urllib.request.urlopen(N8N + "video-yonetmen-ses-k8p3?task=" + y["manus_task_id"], timeout=60))
        except Exception as ex:
            log("ses sorgu hata", ex); continue
        json.dump(s, open("ses_durum.json", "w"), ensure_ascii=False)
        ses = s.get("sesler") or {}
        log("ses durumu", s.get("durum"), len(ses), "/", n)
        if s.get("hata"): raise SystemExit("Manus hata")
        if len(ses) >= n: json.dump(ses, open("ses.json", "w")); break
    else:
        raise SystemExit("sesler gelmedi")

# 6) plan + render + kontrol (render tek tek: bellek)
import fcntl
kilit = open("/tmp/claude-0/render.lock", "w"); log("render sırası bekleniyor"); fcntl.flock(kilit, fcntl.LOCK_EX)
ek = ["--drone", "analiz/drone_bilgi.json"] if os.path.exists("analiz/drone_bilgi.json") else []
sh([sys.executable, f"{V}/plan_isi.py", "--yanit", "yanit.json", "--sesler", "ses.json", "--ilan", "ilan.json", "--cikis", "is.json", "--zeka", "zeka.json", *ek])
with open("render.log", "w") as f:
    subprocess.run([sys.executable, f"{V}/sablon_v6.py", "--is", "is.json", "--cikis", f"{ad}.mp4"], stdout=f, stderr=subprocess.STDOUT, check=True)
sh([sys.executable, f"{V}/video_kontrol.py", f"{ad}.mp4", "is.json"])
log("BİTTİ", ad)
