#!/usr/bin/env python3
"""Günün ilanını seçer: yayında olan arsa / arsa+ev ilanlarından sırayla, tekrarsız.
Kullanım: gunluk_sec.py <durum.json>  -> ilan kimliğini yazdırır, durumu günceller."""
import json, os, sys, urllib.parse, urllib.request
SUPA = "https://jtguowhsagoihxdqqshf.supabase.co"
KEY = "sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0"
q = urllib.parse.urlencode({"select": "id,category,price", "status": "eq.published",
                            "category": "in.(arsa,arsa-ev)", "price": "gt.0", "order": "id.asc"})
req = urllib.request.Request(f"{SUPA}/rest/v1/listings?{q}", headers={"apikey": KEY, "User-Agent": "gunluk"})
rows = json.load(urllib.request.urlopen(req, timeout=30))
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
