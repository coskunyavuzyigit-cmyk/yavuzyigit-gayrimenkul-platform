"""ilan.json üretir: python ilan_cek.py <ilan_id> <klasor>.

Kaynak (Kasım 2026'dan beri Supabase'siz, anahtarsız): sitenin ziyaretçi ilan listesi
(/api/public/ilan-listesi, R2 kopyası) + parsel kapısı (/api/public/parsel). Yalnız sitede
yayında olan ilan çekilebilir; parsel çizimi yoksa listing_parcels boş kalır.
"""
import json, os, sys, urllib.request, urllib.parse, urllib.error

SITE = os.environ.get("SITE_ADRESI", "https://yavuzyigitgayrimenkul.com")
UA = {"User-Agent": "yavuzyigit-video"}


def get(yol):
    with urllib.request.urlopen(urllib.request.Request(SITE + yol, headers=UA), timeout=60) as r:
        return json.load(r)


def parsel(ilan_id):
    """Parsel çizimi (listing_parcels satırı biçiminde) ya da None."""
    try:
        p = get("/api/public/parsel?ilan=" + urllib.parse.quote(ilan_id))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    return {"listing_id": ilan_id, "status": "ok", "area_m2": p.get("area_m2"), "geojson": p["geojson"]}


if __name__ == "__main__":
    iid, d = sys.argv[1], sys.argv[2]
    os.makedirs(d, exist_ok=True)
    il = [x for x in get("/api/public/ilan-listesi") if x.get("id") == iid]
    if not il:
        sys.exit(f"{iid}: sitede yayında değil (ilan listesinde yok)")
    lp = parsel(iid)
    il[0]["listing_parcels"] = [lp] if lp else []
    json.dump(il, open(os.path.join(d, "ilan.json"), "w"), ensure_ascii=False)
    print(iid, il[0]["title"], len(il[0].get("images") or []), "foto,", len(il[0]["listing_parcels"]), "parsel")
