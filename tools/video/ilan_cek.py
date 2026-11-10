"""ilan.json üretir: python ilan_cek.py <ilan_id> <klasor>. Anahtar n8n 'İlan Bilgisi' düğümünden okunur (ekrana basılmaz)."""
import json, os, sys, urllib.request, urllib.parse
W = os.environ.get("N8N_YONETMEN_JSON", "")   # n8n iş akışı dışa aktarımı (anahtar buradan okunur, ekrana basılmaz)
w = json.load(open(W)); w = w.get("workflow", w)
n = next(x for x in w["nodes"] if x["name"] == "İlan Bilgisi"); p = n["parameters"]
hdr = {h["name"]: h["value"] for h in p.get("headerParameters", {}).get("parameters", [])}
key = hdr.get("apikey"); base = "https://jtguowhsagoihxdqqshf.supabase.co/rest/v1/"
def get(path):
    r = urllib.request.Request(base + path, headers={"apikey": key, "Authorization": "Bearer " + key})
    return json.load(urllib.request.urlopen(r, timeout=60))
iid, d = sys.argv[1], sys.argv[2]
os.makedirs(d, exist_ok=True)
q = urllib.parse.quote(iid)
il = get(f"listings?id=eq.{q}&select=*")
lp = get(f"listing_parcels?listing_id=eq.{q}&select=*")
il[0]["listing_parcels"] = lp
json.dump(il, open(os.path.join(d, "ilan.json"), "w"), ensure_ascii=False)
print(iid, il[0]["title"], len(il[0].get("images") or []), "foto,", len(lp), "parsel")
