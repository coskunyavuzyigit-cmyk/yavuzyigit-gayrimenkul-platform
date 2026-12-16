#!/usr/bin/env python3
"""Günlük video için ilan HAZIR MI? (video işi başlamadan, saniyeler içinde; yapay zekâsız, ücretsiz)

Günlük seçim (gunluk-video-v4.yml → "sec") her adayı buradan geçirir. Hazır değilse ilan atlanır,
sıradaki hazır ilan seçilir; iş kırmızıya düşmez, ilan 3 gün kenara da konmaz. Sesler arşive girince
ilan bir sonraki turda kendiliğinden seçilir.

Hazır değil sayılan durumlar (ikisi de video işinde zaten durduran hatalardır, burada baştan yakalanır):
  1) ilan bilgisinde soru var (on_kontrol.ilan_denetle; ör. fiyat/m² boş, başlık villa derken kategori arsa)
  2) zorunlu bilgi (fiyat, m², oda) seste söylenemiyor, çünkü o cümlelerin Manus sesi arşivde yok
     (kalıp plan sesi olmayan cümleyi atlar → on_kontrol.plan_denetle planı reddeder). Aralık 2026: Akçakoca
     Uğurlu ve Kocaali Alandere ilanları bu yüzden 15 Aralık'ta iki kez düştü.

Kullanım (kod içinden): hazir_mi.denetle(ilan) -> {"hazir": bool, "sorular": [...], "plan_hatalari": [...], "eksik_sesler": [...]}
         (komut satırı): python hazir_mi.py ilan.json
"""
import json, os, sys

V = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, V)
import kalip_plan, on_kontrol  # noqa: E402

ON = "Manus sesi olmadığı için söylenmedi: "
UZANTI = ("jpg", "jpeg", "png", "webp")


def denetle(ilan):
    ilan = ilan[0] if isinstance(ilan, list) else ilan
    ok = on_kontrol.ilan_denetle(ilan)
    fotolar = [u for u in (ilan.get("images") or []) if isinstance(u, str) and u.lower().split("?")[0].rsplit(".", 1)[-1] in UZANTI][:12]
    # Görsel zekâ (oda etiketleri) burada yok: yalnız oda cümleleri etkilenir; fiyat/m²/oda kontrolü etkilenmez.
    plan = kalip_plan.yap(ilan, fotolar, None)["plan"]
    ph = on_kontrol.plan_denetle(ilan, plan)
    eksik = [u[len(ON):] for u in plan.get("uyarilar") or [] if isinstance(u, str) and u.startswith(ON)]
    # İlan bilgisinde soru varsa (ör. villa "arsa" girilmiş) cümleler bilgi düzelince değişir: o zaman Manus'a
    # yanlış cümle okutulmasın diye eksik ses listesi bildirilmez; önce ilan düzeltilir.
    return {"hazir": not ok["sorular"] and not ph, "sorular": ok["sorular"], "plan_hatalari": ph,
            "eksik_sesler": eksik if ph and not ok["sorular"] else []}


if __name__ == "__main__":
    r = denetle(json.load(open(sys.argv[1], encoding="utf-8")))
    print(json.dumps(r, ensure_ascii=False, indent=1))
    sys.exit(0 if r["hazir"] else 4)
