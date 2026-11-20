#!/usr/bin/env python3
"""Günün ilanını seçer: yayında olan arsa / arsa+ev ilanlarından sırayla, tekrarsız.
Kullanım: gunluk_sec.py <durum.json>  -> ilan kimliğini yazdırır, durumu günceller."""
import json, os, sys, urllib.request
# Kaynak: sitenin herkese açık ilan listesi (R2 kopyası; Supabase kota kilidinden etkilenmez).
URL = "https://yavuzyigitgayrimenkul.com/api/public/listings"
req = urllib.request.Request(URL, headers={"User-Agent": "gunluk"})
rows = [r for r in json.load(urllib.request.urlopen(req, timeout=30)).get("listings", [])
        if r.get("property_type") in ("arsa", "arsa-ev") and (r.get("price") or 0) > 0]
rows.sort(key=lambda r: r["id"])
ids = [r["id"] for r in rows]
if not ids: sys.exit("Uygun ilan yok")
path = sys.argv[1]
st = json.load(open(path)) if os.path.exists(path) else {"kullanilan": []}
used = [i for i in st.get("kullanilan", []) if i in ids]
left = [i for i in ids if i not in used]
if not left: used, left = [], ids          # hepsi bitti, başa dön
pick = left[0]
st["kullanilan"] = used + [pick]
json.dump(st, open(path, "w"), indent=1)
print(pick)
