import json, os, shutil, sys
d, ad, is_id = sys.argv[1], sys.argv[2], sys.argv[3]
y = json.load(open(f"{d}/yanit.json")); p = y["plan"]; job = json.load(open(f"{d}/is.json"))
r = json.load(open(f"{d}/{ad}-rapor.json")) if os.path.exists(f"{d}/{ad}-rapor.json") else {}
hedef = f"/home/claude/yavuzyigit-gayrimenkul-platform/tools/video/elle_ekle/{is_id}"
os.makedirs(hedef, exist_ok=True)
shutil.copy(f"{d}/{ad}.mp4", f"{hedef}/video.mp4"); shutil.copy(f"{d}/{ad}-kapak.jpg", f"{hedef}/kapak.jpg")
kayit = {"ilan_id": y["ilan_id"], "baslik": p.get("youtube_baslik") or job["ilan"]["title"], "aciklama": p.get("aciklama", ""),
         "hashtagler": p.get("hashtagler", []), "kapak": True, "sure_sn": r.get("sure_sn"), "sablon": "v6", "uyarilar": p.get("uyarilar", [])}
json.dump(kayit, open(f"{hedef}/kayit.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in kayit.items() if k != "aciklama"}, ensure_ascii=False)[:600]); print(kayit["aciklama"][:500])
