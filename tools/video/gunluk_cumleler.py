#!/usr/bin/env python3
"""Günlük ilan videosunun üreteceği seslendirme cümlelerini önceden çıkarır.

Cümleler ilan verisinden kalıpla üretildiği için hangi ilana hangi cümlenin geleceği bellidir.
Bu araç yayındaki bütün ilanlar için o cümleleri hesaplar; böylece sesleri önceden (tek Manus görevinde)
hazırlayıp ses_arsiv'e koyabiliriz ve günlük video hiç kredi harcamadan çalışır.

ÖNEMLİ: Buradaki kalıplar günlük video iş paketindeki cümlelerle birebir aynı olmalı.
Düğümdeki cümle kalıbı değişirse burası da değişmeli (yoksa arşiv ıskalar, Manus'a yeniden gider).

Kullanım:
  python gunluk_cumleler.py                 # eksikleri listeler
  python gunluk_cumleler.py --json eksik.json
"""
import argparse, json, os, re, sys, urllib.request

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import ses_manus  # noqa: E402  (anahtar() aynı olsun diye)

API = ("https://jtguowhsagoihxdqqshf.supabase.co/rest/v1/listings?select=id,slug,title,category,region,"
       "neighborhood,area_m2,price,imar_status,sea_distance,infrastructure,image,images,listing_parcels!inner(status)"
       "&status=eq.published&category=in.(arsa,arsa-ev)&price=gt.0&listing_parcels.status=eq.ok&order=id.asc")
ANAHTAR = "sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0"

BIR = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"]
ON = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"]


def kucuk(s):
    return str(s or "").replace("I", "ı").replace("İ", "i").lower()


def buyuk(s):
    return str(s or "").replace("i", "İ").replace("ı", "I").upper()


def _uc(n):
    y, o, b = n // 100, (n % 100) // 10, n % 10
    p = []
    if y == 1: p.append("yüz")
    elif y > 1: p.append(BIR[y] + " yüz")
    if o: p.append(ON[o])
    if b: p.append(BIR[b])
    return " ".join(p)


def sozle(num):
    n = round(float(num or 0))
    if n == 0: return "sıfır"
    p = []
    mr, n = n // 10**9, n % 10**9
    mn, n = n // 10**6, n % 10**6
    bn, n = n // 10**3, n % 10**3
    if mr: p.append(_uc(mr) + " milyar")
    if mn: p.append(_uc(mn) + " milyon")
    if bn == 1: p.append("bin")
    elif bn: p.append(_uc(bn) + " bin")
    if n: p.append(_uc(n))
    return " ".join(p)


def doga(x):
    if x.get("category") == "arsa-ev": return True
    t = kucuk(x.get("title"))
    return any(w in t for w in ["fındık", "bahçe", "manzara", "villa", "denize", " ev"])


def cumleler(r):
    """Bu ilan günlük videoya girdiğinde seslendirilecek cümleler, sahne sırasıyla."""
    dg = doga(r)
    bolge = str(r.get("region") or "").strip()
    mah = str(r.get("neighborhood") or "").replace("Mahallesi", "").strip()
    yer_soz = (bolge + " " + mah) if mah else bolge
    yerde = f"{bolge} {mah} Mahallesi'nde" if mah else f"{bolge} ilçesinde"   # "bölgesinde" denmez (Coşkun Bey, 23 Ara 2026)
    kind = "arsa ve ev" if r.get("category") == "arsa-ev" else "arsa"
    m2 = float(r.get("area_m2") or 0)
    fiyat = float(r.get("price") or 0)
    imar = str(r.get("imar_status") or "").strip()
    deniz = str(r.get("sea_distance") or "").strip()
    sahip = "arsa ve evimiz" if r.get("category") == "arsa-ev" else "arsamız"
    sahip_b = "Arsa ve evimiz" if r.get("category") == "arsa-ev" else "Arsamız"
    vurgu = "doğayla iç içe, huzurlu bir konumda bulunan" if dg else "yatırım için değerli bir konumda bulunan"

    out = [f"{yerde}, {vurgu} {sahip} sizleri bekliyor."]
    out.append(f"Toplam {sozle(m2)} metrekare büyüklüğündedir." if m2 else f"{yerde} satılık {kind}.")
    if imar or deniz:
        p = []
        if imar:
            if re.match(r"^y[üu]zde\s*\d+$", imar, re.I) or re.match(r"^%\s*\d+$", imar):
                p.append(sahip_b + " " + kucuk(imar.replace("%", "yüzde ", 1)) + " imarlıdır.")
            else:
                p.append("İmar durumu: " + imar + ".")
        if deniz: p.append("Denize uzaklığı " + deniz + ".")
        out.append(" ".join(p))
    if fiyat > 0:
        out.append(f"Satış fiyatı {sozle(fiyat)} liradır.")
    out.append(("Doğayla iç içe, huzurlu bir yaşam ve güvenli bir yatırım için siz de yerinizi alın. " if dg else
                "Geleceğe değerli bir yatırım için siz de yerinizi alın. ") +
               "Detaylar için yoruma ARSA yazın ya da hemen arayın. Yavuzyiğit Gayrimenkul, güvenli yatırımın adresi.")
    return out


def ilanlar():
    """Yayındaki arsa / arsa-ev ilanları (parsel çizimi olan, fiyatlı). Supabase kapandı: sitenin Yönetmen kapısından (GitHub OIDC)."""
    u, t = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not u or not t:
        raise SystemExit("ilan listesi için GitHub OIDC gerekli")
    j = json.load(urllib.request.urlopen(urllib.request.Request(u + "&audience=gunluk-yukle", headers={"Authorization": "bearer " + t})))["value"]
    req = urllib.request.Request("https://yavuzyigitgayrimenkul.com/api/public/yonetmen", method="POST",
                                 data=json.dumps({"islem": "ilanlar"}).encode(),
                                 headers={"Authorization": "Bearer " + j, "Content-Type": "application/json", "User-Agent": "yavuzyigit-video"})
    rows = json.load(urllib.request.urlopen(req, timeout=90))
    return [r for r in rows if r.get("category") in ("arsa", "arsa-ev") and (r.get("price") or 0) > 0
            and any((p or {}).get("status") == "ok" for p in (r.get("listing_parcels") or []))]


def eksikler(rows=None):
    """(eksik cümleler, toplam cümle sayısı, arşivde olan) — sırası ilan sırasıyla, tekrarsız."""
    rows = rows if rows is not None else ilanlar()
    arsiv = os.path.join(V, "ses_arsiv")
    gorulen, eksik, var = set(), [], 0
    for r in rows:
        for soz in cumleler(r):
            if soz in gorulen: continue
            gorulen.add(soz)
            if os.path.exists(os.path.join(arsiv, ses_manus.anahtar(soz) + ".mp3")): var += 1
            else: eksik.append(soz)
    return eksik, len(gorulen), var


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", help="eksik cümleleri bu dosyaya yaz")
    a = ap.parse_args()
    eksik, toplam, var = eksikler()
    print(f"{toplam} ayrı cümle; arşivde {var}, eksik {len(eksik)}")
    if a.json:
        json.dump(eksik, open(a.json, "w"), ensure_ascii=False, indent=1)
        print("yazıldı:", a.json)
    else:
        for s in eksik: print(" -", s)


# --- günlük video iş paketi -------------
KANCA_DOGA = [
    {"soz": "Şehrin kalabalığından uzak, doğayla iç içe yaşamak isteyenlere müjde!", "ekran": "Doğayla iç içe bir hayat"},
    {"soz": "Kendi bahçenizde huzurlu bir yaşam hayal ediyor musunuz?", "ekran": "Kendi bahçen, kendi huzurun"},
    {"soz": "Hafta sonu kaçamağı ya da emeklilik hayali için tam aradığınız yer!", "ekran": "Hafta sonu kaçamağın hazır"},
    {"soz": "İstanbul’un kalabalığından uzaklaşmak isteyenlere müjde!", "ekran": "Kalabalıktan uzak bir hayat"},
    {"soz": "Sakin, yeşil, doğayla iç içe bir yer arıyorsanız bu ilan tam size göre!", "ekran": "Sakin, yeşil, huzurlu"},
]
KANCA_DUZ = [
    {"soz": "Kendi evinizi yapmak için doğru yeri arıyorsanız bu ilanı kaçırmayın!", "ekran": "Evini yapacağın yer burası"},
    {"soz": "Yatırım için değerli bir yer mi arıyorsunuz? İşte fırsat!", "ekran": "Yatırımlık fırsat"},
    {"soz": "Hayalinizdeki eve ilk adımı burada atın!", "ekran": "Hayalindeki eve ilk adım"},
]


def para(n):
    return f"{round(float(n)):,}".replace(",", ".")


def paket(r, is_id=None):
    """İlan kaydından v5 iş paketi üretir; sesler ses_arsiv'den bağlanır."""
    dg = doga(r)
    bolge = str(r.get("region") or "").strip()
    mah = str(r.get("neighborhood") or "").replace("Mahallesi", "").strip()
    yer = f"{bolge} / {mah}" if mah else bolge
    kind = "arsa ve ev" if r.get("category") == "arsa-ev" else "arsa"
    m2 = float(r.get("area_m2") or 0); fiyat = float(r.get("price") or 0)
    imar = str(r.get("imar_status") or "").strip(); deniz = str(r.get("sea_distance") or "").strip()

    tum = []
    for x in (r.get("images") or []):
        u = x if isinstance(x, str) else (x or {}).get("url") or (x or {}).get("src")
        if u and str(u).startswith("http") and not re.search(r"\.gif(\?|$)", str(u), re.I): tum.append(u)
    if not tum and r.get("image"): tum.append(r["image"])
    afis = len(tum) <= 1
    imgs = tum[1:] if len(tum) > 1 else tum                      # ilk görsel afiş kabul edilir

    kl = KANCA_DOGA if dg else KANCA_DUZ
    kanca = kl[sum(ord(c) for c in str(r["id"])) % len(kl)]

    sozler = cumleler(r)
    sahneler = [{"tip": "kanca", "soz": sozler[0], "ust": f"SATILIK {buyuk(kind)} • {buyuk(bolge)}", "ekran": kanca["ekran"]}]
    if m2: sahneler.append({"tip": "konum", "soz": sozler[1], "ekran": yer, "alt": f"{para(m2)} m² {kind}"})
    else:  sahneler.append({"tip": "konum", "soz": sozler[1], "ekran": yer, "alt": buyuk(kind)})
    i = 2
    if imar or deniz:
        sahneler.append({"tip": "detay", "soz": sozler[i], "imar": imar, "deniz": deniz}); i += 1
    if fiyat > 0:
        sahneler.append({"tip": "fiyat", "soz": sozler[i], "ekran": f"{para(fiyat)} TL"}); i += 1
    sahneler.append({"tip": "kapanis", "soz": sozler[i]})
    for n, s in enumerate(sahneler):
        s["no"] = n + 1
        s["gorsel"] = imgs[n % len(imgs)] if imgs else ""

    link = "https://yavuzyigitgayrimenkul.com/ilanlar/" + (r.get("slug") or r["id"])
    et = "#satılıkev" if r.get("category") == "arsa-ev" else "#satılıkarsa"
    bolge_et = "#" + kucuk(r.get("region") or "sakarya").replace(" ", "")
    etiketler = [bolge_et, "#sakarya", et, "#doğa" if dg else "#yatırım", "#emlak"]
    satir = [f"{kanca['soz']} {yer}" + ((" Mahallesi'nde" if str(r.get("neighborhood") or "").strip() else "") + f" {para(m2)} m² {kind}" if m2 else "") + " satılık.", "",
             f"📍 {yer}"]
    if m2: satir.append(f"📐 {para(m2)} m²")
    if imar: satir.append(f"📄 İmar: {imar}")
    if deniz: satir.append(f"🌊 Denize: {deniz}")
    if fiyat > 0: satir.append(f"💰 {para(fiyat)} TL")
    satir += ["", "👇 Fiyat ve detaylar için yoruma ARSA yazın, size özel mesajla gönderelim!",
              "Ya da WhatsApp 📲 0532 627 61 94", "🔖 Kaydet, alıcı arayan tanıdığına gönder.", "",
              f"🌐 {link}", "", " ".join(etiketler)]
    return {"is_id": is_id or f"gunluk-{r['id']}", "ilan_id": r["id"], "link": link,
            "aciklama": "\n".join(satir), "afis": afis, "galeri": imgs[:6], "sablon": "v5", "sahneler": sahneler}
