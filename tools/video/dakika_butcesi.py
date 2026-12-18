"""GitHub Actions dakika bütçesi bekçisi (Aralık 2026).

Bu depo gizli (private): GitHub ücretsiz planda ayda 2.000 Actions dakikası veriyor, fazlası karttan çekiliyor.
Kasım 2026'da toplu video işleri ~5.600 dakika harcadı, fazlası faturalandı ve kart reddedilince
17 Aralık'ta bütün işler durdu. Bu bekçi, bu ayın şimdiye kadarki kullanımını kabaca sayar;
zamanlanmış ve kendiliğinden başlayan işler sınırın yakınında kendilerini atlar.

Sayım: bu ay başlayan her çalışmanın her işi (job) için başlangıç→bitiş süresi, dakikaya yukarı yuvarlanır
(GitHub da işi böyle faturalar). GitHub'ın kendi fatura sayfasından biraz sapabilir; sınırlar bu yüzden 2.000'in altında.

Kullanım:
  python dakika_butcesi.py <sınır_dakika>     → çıktı "kullanilan=<dk>" ve "devam=1|0" (GITHUB_OUTPUT'a da yazar)
Gerekenler: GH_TOKEN (actions: read), GITHUB_REPOSITORY. Sayım yapılamazsa devam=1 (işi engellemez).
"""
import datetime
import json
import math
import os
import sys
import urllib.request

API = "https://api.github.com"


def _get(yol):
    r = urllib.request.Request(API + yol, headers={
        "Authorization": "Bearer " + os.environ["GH_TOKEN"], "Accept": "application/vnd.github+json",
        "User-Agent": "yavuzyigit-video", "X-GitHub-Api-Version": "2022-11-28"})
    return json.load(urllib.request.urlopen(r, timeout=30))


def _sure_dk(bas, bit):
    if not bas or not bit:
        return 0
    a = datetime.datetime.fromisoformat(bas.replace("Z", "+00:00"))
    b = datetime.datetime.fromisoformat(bit.replace("Z", "+00:00"))
    s = (b - a).total_seconds()
    return math.ceil(s / 60) if s > 0 else 0


def bu_ay_kullanilan(depo=None):
    depo = depo or os.environ["GITHUB_REPOSITORY"]
    bugun = datetime.datetime.now(datetime.timezone.utc)
    ay_basi = bugun.strftime("%Y-%m-01")
    toplam = 0
    sayfa = 1
    while True:
        d = _get(f"/repos/{depo}/actions/runs?per_page=100&page={sayfa}&created=%3E%3D{ay_basi}")
        calismalar = d.get("workflow_runs") or []
        for c in calismalar:
            # Kısa işler (bekçi, kuyruk) için çalışma süresi yeterli; uzun ya da çok işli çalışmalarda işleri tek tek say.
            dk = _sure_dk(c.get("run_started_at"), c.get("updated_at"))
            if dk > 3:
                try:
                    isler = _get(f"/repos/{depo}/actions/runs/{c['id']}/jobs?per_page=100&filter=latest").get("jobs") or []
                    dk = sum(_sure_dk(j.get("started_at"), j.get("completed_at")) for j in isler) or dk
                except Exception:
                    pass
            toplam += dk
        if len(calismalar) < 100:
            break
        sayfa += 1
    return toplam


def main():
    sinir = int(sys.argv[1]) if len(sys.argv) > 1 else 1600
    try:
        kul = bu_ay_kullanilan()
    except Exception as e:  # sayamazsak işi engellemeyelim
        print("dakika sayılamadı:", e)
        kul = -1
    devam = 1 if kul < sinir else 0
    print(f"Bu ay kullanılan ~{kul} dk, sınır {sinir} dk → {'devam' if devam else 'ATLANIYOR (ücretsiz dakika korunuyor)'}")
    yol = os.environ.get("GITHUB_OUTPUT")
    if yol:
        with open(yol, "a") as f:
            f.write(f"kullanilan={kul}\ndevam={devam}\n")
    ozet = os.environ.get("GITHUB_STEP_SUMMARY")
    if ozet and not devam:
        with open(ozet, "a") as f:
            f.write(f"### Dakika bütçesi\nBu ay ~{kul} dakika kullanıldı (sınır {sinir}). "
                    "Ücretsiz 2.000 dakikayı aşmamak için bu iş ay başına kadar atlanıyor. Elle başlatılan işler etkilenmez.\n")


if __name__ == "__main__":
    main()
