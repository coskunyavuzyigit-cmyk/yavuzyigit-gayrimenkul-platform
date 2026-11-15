#!/usr/bin/env python3
"""Günlük ilan videosunun (n8n "İlan Seç ve Talimat Hazırla") üreteceği seslendirme cümlelerini önceden çıkarır.

Cümleler ilan verisinden kalıpla üretildiği için hangi ilana hangi cümlenin geleceği bellidir.
Bu araç yayındaki bütün ilanlar için o cümleleri hesaplar; böylece sesleri önceden (tek Manus görevinde)
hazırlayıp ses_arsiv'e koyabiliriz ve günlük video hiç kredi harcamadan çalışır.

ÖNEMLİ: Buradaki kalıplar n8n'deki "İlan Seç ve Talimat Hazırla" düğümüyle birebir aynı olmalı.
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
    kind = "arsa ve ev" if r.get("category") == "arsa-ev" else "arsa"
    m2 = float(r.get("area_m2") or 0)
    fiyat = float(r.get("price") or 0)
    imar = str(r.get("imar_status") or "").strip()
    deniz = str(r.get("sea_distance") or "").strip()
    sahip = "arsa ve evimiz" if r.get("category") == "arsa-ev" else "arsamız"
    sahip_b = "Arsa ve evimiz" if r.get("category") == "arsa-ev" else "Arsamız"
    vurgu = "doğayla iç içe, huzurlu bir konumda bulunan" if dg else "yatırım için değerli bir konumda bulunan"

    out = [f"{yer_soz} bölgesinde, {vurgu} {sahip} sizleri bekliyor."]
    out.append(f"Toplam {sozle(m2)} metrekare büyüklüğündedir." if m2 else f"{yer_soz} bölgesinde satılık {kind}.")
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
    req = urllib.request.Request(API, headers={"apikey": ANAHTAR})
    return json.load(urllib.request.urlopen(req, timeout=90))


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
