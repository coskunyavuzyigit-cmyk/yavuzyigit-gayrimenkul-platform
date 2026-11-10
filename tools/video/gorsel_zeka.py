"""Görsel zekâ: Yönetmen'in fotoğraf ve yerleşim kararlarını ölçümle destekler (hepsi açık kaynak).

- OpenCLIP ViT-B-32 (laion2b, MIT lisans): fotoğraf türü (sıfır örnekli sınıflandırma) + benzerlik (tekrar eden kareler)
- LAION estetik tahmincisi (sa_0_4_vit_b_32_linear, MIT): 1-10 arası estetik puan
- Tesseract OCR (Apache-2.0): fotoğrafta yazı var mı (afiş, fiyat, logo)
- Oda tanıma (konut): salon, mutfak, yatak/çocuk odası, banyo, balkon, antre, koridor, dış cephe, bina girişi,
  bahçe, havuz, teras, manzara, site alanı, boş oda (OpenCLIP, ifade topluluğu)
- Spektral artık belirginlik haritası (NumPy, Hou & Zhang 2007): ilginin olduğu bölge
  -> dikey kırpma odağı, yazıların ve logonun ilgiyi örtmeyeceği boş bölge

Kullanım: python gorsel_zeka.py foto1.jpg foto2.jpg ...  (JSON yazdırır)
"""
import os, sys, json
import numpy as np
from PIL import Image, ImageOps

BURADA = os.path.dirname(os.path.abspath(__file__))
MODELLER = os.environ.get("MODEL_KLASORU", os.path.join(BURADA, "modeller"))

SINIFLAR = {
    "gerçek drone": "an aerial photo taken from a drone looking down at real land, fields, trees and roads",
    "yer çekimi": "a photograph of a plot of land taken at eye level standing on the ground",
    "ev": "a photograph of a real house or villa",
    "manzara": "a scenic landscape photograph with sea, lake or mountains",
    "yol": "a photograph of a road or street",
    "bahçe": "a photograph of an orchard or garden with fruit trees",
    "afiş": "an advertisement poster or banner with large text, logo and price",
    "plan": "an architectural floor plan or site plan drawing",
    "render": "a computer generated 3D rendering of a building",
    "görselleştirme": "an aerial photo of land with a computer rendered house digitally added",
}
YASAK_SINIF = {"afiş", "plan", "render", "görselleştirme"}

# Konut (daire / villa) oda tanıma: her oda için birkaç ifade, gömmeleri ortalanır (sıfır örnekli, OpenCLIP)
ODALAR = {
    "salon": ["a photo of a living room with a sofa", "a spacious modern living room interior", "a lounge with couch and tv in an apartment"],
    "mutfak": ["a photo of a kitchen with cabinets and countertop", "a modern kitchen interior with appliances", "an open kitchen with a kitchen island"],
    "yatak odası": ["a photo of a bedroom with a double bed", "a master bedroom interior", "a hotel style bedroom with a large bed"],
    "çocuk odası": ["a photo of a child's bedroom with a single bed and toys", "a kids room interior", "a small bedroom with a single bed and a desk"],
    "banyo": ["a photo of a bathroom with toilet, sink and shower", "a modern bathroom interior with tiles", "a shower cabin and washbasin"],
    "balkon": ["a photo of an apartment balcony", "a glass enclosed balcony", "a small balcony with railing overlooking the street"],
    "antre": ["a photo of an entrance hall inside a home with the front door", "a foyer with shoe cabinet", "the entryway of an apartment"],
    "koridor": ["a photo of a narrow hallway corridor inside a house", "a staircase inside a house", "an interior corridor with doors"],
    "dış cephe": ["a photo of the exterior facade of a villa", "the outside of a modern house", "a residential building exterior from the street"],
    "bina girişi": ["a photo of an apartment building entrance door", "the lobby entrance of a residential building", "the front entrance of an apartment block"],
    "bahçe": ["a photo of a private garden with lawn", "a backyard garden of a house", "a landscaped garden with grass and plants"],
    "havuz": ["a photo of a private swimming pool", "a villa with a swimming pool", "an outdoor pool next to a house"],
    "teras": ["a photo of a large roof terrace", "a spacious terrace with tiles and railing", "an open terrace of a villa"],
    "manzara": ["a view of the sea from a window or balcony", "a scenic view of the sea and coast", "a panoramic landscape view"],
    "site alanı": ["a photo of a residential complex with several buildings", "shared amenities of a housing complex", "a gated community with landscaping"],
    "boş oda": ["an empty unfurnished room in an apartment", "an empty room with tiled floor and a window", "a vacant bedroom without furniture"],
    "plan": ["an architectural floor plan drawing", "a 2D floor plan of an apartment"],
    "afiş": ["an advertisement poster with large text and price", "a real estate banner with logo and text"],
    "render": ["a computer generated 3D rendering of a building", "a CGI architectural visualization"],
}
YASAK_ODA = {"plan", "afiş", "render"}

_m = {}


def _model():
    if not _m:
        import torch, open_clip
        m, _, on = open_clip.create_model_and_transforms("ViT-B-32", pretrained="laion2b_s34b_b79k")
        m.eval()
        tok = open_clip.get_tokenizer("ViT-B-32")
        with torch.no_grad():
            t = m.encode_text(tok(list(SINIFLAR.values())))
            t = t / t.norm(dim=-1, keepdim=True)
        est = torch.nn.Linear(512, 1)
        sd = torch.load(os.path.join(MODELLER, "sa_0_4_vit_b_32_linear.pth"), map_location="cpu", weights_only=True)
        est.load_state_dict(sd); est.eval()
        with torch.no_grad():                      # oda sınıfları: ifade gömmelerinin ortalaması
            oda = []
            for ifadeler in ODALAR.values():
                g = m.encode_text(tok(ifadeler)); g = g / g.norm(dim=-1, keepdim=True)
                g = g.mean(0); oda.append(g / g.norm())
            oda = torch.stack(oda)
        _m.update(m=m, on=on, metin=t, oda=oda, est=est, torch=torch)
    return _m


def yazi_orani(im):
    """Tesseract ile okunabilen anlamlı karakter sayısı (afiş/fiyat yazısı tespiti)."""
    try:
        import pytesseract
        k = ImageOps.grayscale(im)
        k.thumbnail((1400, 1400))
        d = pytesseract.image_to_data(k, lang="tur+eng", config="--psm 11", output_type=pytesseract.Output.DICT)
        # bitki/doku gürültüsünü ele: sadece yüksek güvenli, en az 3 harfli/rakamlı gerçek kelimeler
        kelimeler = [w for w, c in zip(d["text"], d["conf"])
                     if float(c) >= 80 and len(w.strip()) >= 3 and sum(ch.isalnum() for ch in w) >= 3
                     and (w.isalpha() or w.replace(".", "").replace(",", "").isdigit())]
        return sum(len(w) for w in kelimeler), " ".join(kelimeler)[:80]
    except Exception:
        return 0, ""


def belirginlik(im, boy=128):
    """Spektral artık belirginlik haritası (0-1), boy x (boy*oran)."""
    g = np.asarray(ImageOps.grayscale(im).resize((boy, max(8, int(boy * im.height / im.width)))), dtype=np.float32)
    F = np.fft.fft2(g)
    log_genlik = np.log(np.abs(F) + 1e-6)
    from numpy.lib.stride_tricks import sliding_window_view
    pad = np.pad(log_genlik, 1, mode="edge")
    ort = sliding_window_view(pad, (3, 3)).mean(axis=(-1, -2))
    S = np.abs(np.fft.ifft2(np.exp(log_genlik - ort + 1j * np.angle(F)))) ** 2
    # yumuşat
    import cv2
    S = cv2.GaussianBlur(S.astype(np.float32), (0, 0), boy / 40)
    S -= S.min(); S /= (S.max() + 1e-9)
    return S


def yerlesim(S):
    """Belirginlik haritasından: odak (x,y 0-1), yazı için en boş yatay bant, logo için en boş üst köşe."""
    h, w = S.shape
    toplam = S.sum() + 1e-9
    ys, xs = np.mgrid[0:h, 0:w]
    odak = (float((S * xs).sum() / toplam / w), float((S * ys).sum() / toplam / h))
    bantlar = {"ust": (0.18, 0.36), "orta": (0.40, 0.58), "alt": (0.58, 0.74)}
    yuk = {k: float(S[int(a * h):int(b * h), :].mean()) for k, (a, b) in bantlar.items()}
    kose = {"sol": float(S[:int(0.14 * h), :int(0.35 * w)].mean()), "sag": float(S[:int(0.14 * h), int(0.65 * w):].mean())}
    return {"odak": [round(odak[0], 3), round(odak[1], 3)],
            "yazi_bandi": min(yuk, key=yuk.get), "bant_yukleri": {k: round(v, 3) for k, v in yuk.items()},
            "logo_kosesi": min(kose, key=kose.get)}


def dikey_yerlesim(im):
    """Dikey (9:16) kırpılmış hali için yerleşim önerisi."""
    S = belirginlik(im)
    h, w = S.shape
    # yatay görselde dikey kırpma: en belirgin sütun bölgesini ortala
    hedef_w = min(w, int(h * 9 / 16))
    if hedef_w < w:
        sut = S.sum(0)
        kum = np.convolve(sut, np.ones(hedef_w), mode="valid")
        x0 = int(np.argmax(kum))
        merkez_x = (x0 + hedef_w / 2) / w
        S = S[:, x0:x0 + hedef_w]
    else:
        merkez_x = 0.5
    y = yerlesim(S)
    y["kirpma_merkez_x"] = round(float(merkez_x), 3)
    return y


IC_ODALAR = {"salon", "mutfak", "yatak odası", "çocuk odası", "banyo", "antre", "koridor", "balkon", "teras", "havuz"}


def _arsa_kadraj(im, konut):
    """Arsa fotoğrafı: gökyüzü/zemin, pus, ufuk eğimi ve dikey kırpmada kalan zemin; önerilen kadraj ve düzeltmeler.
    Konutta iç mekân 9:16 kırpmada iyi durduğu için yalnız ölçüm verilir, öneri kırpmadır."""
    try:
        import foto as foto_mod
        o = foto_mod.arsa_olcum(np.asarray(im))
    except Exception:
        return {}
    yatay = o["en_boy"] >= 1.15
    kadraj = "kirp"
    if not konut and yatay and o["dikeyde_kalan_zemin"] < 0.55:
        kadraj = "tam"
    duzelt = []
    if abs(o["ufuk_egim"]) >= 0.8: duzelt.append("ufuk_duzelt")
    if o["pus"] >= 0.30: duzelt.append("pus_gider")
    return {"arsa_olcum": o, "onerilen_kadraj": kadraj, "onerilen_duzeltme": duzelt}


def analiz_toplu(yollar, konut=False):
    """konut=True: daire/villa — gerçek iç mekân net tanınıyorsa "render" eşiği yükselir (modern iç mekân render sanılmasın)."""
    M = _model(); torch = M["torch"]
    sonuc, gomme = [], []
    for i, yol in enumerate(yollar, 1):
        im = ImageOps.exif_transpose(Image.open(yol)).convert("RGB")
        with torch.no_grad():
            e = M["m"].encode_image(M["on"](im).unsqueeze(0))
            e = e / e.norm(dim=-1, keepdim=True)
            olas = (100.0 * e @ M["metin"].T).softmax(dim=-1)[0].numpy()
            oda_olas = (100.0 * e @ M["oda"].T).softmax(dim=-1)[0].numpy()
            estetik = float(M["est"](e)[0, 0])
        siniflar = list(SINIFLAR.keys())
        sira = np.argsort(-olas)
        n_yazi, ornek = yazi_orani(im)
        tur = siniflar[sira[0]]
        yasak_p = float(sum(olas[k] for k, ad in enumerate(siniflar) if ad in YASAK_SINIF))
        sonuc.append({
            "no": i, "tur": tur, "tur_guveni": round(float(olas[sira[0]]), 2),
            "ikinci_tur": siniflar[sira[1]],
            "estetik": round(estetik, 2),
            "yazi_karakter": n_yazi, "yazi_ornegi": ornek,
            "yasak_olasilik": round(yasak_p, 2),
            # modern, temiz iç mekânlar "render" sanılabiliyor: oda net tanınıyorsa (gerçek oda) eşik yükselir
            "kullanilamaz": bool(yasak_p > (0.80 if (konut and list(ODALAR)[int(np.argmax(oda_olas))] in IC_ODALAR and float(oda_olas.max()) >= 0.6) else 0.30))
                            or n_yazi > 25 or (konut and list(ODALAR)[int(np.argmax(oda_olas))] in YASAK_ODA and float(oda_olas.max()) >= 0.7),
            # konut ilanları için oda (salon, mutfak, banyo, havuz ...) ve güveni
            "oda": list(ODALAR)[int(np.argmax(oda_olas))], "oda_guveni": round(float(oda_olas.max()), 2),
            "ikinci_oda": list(ODALAR)[int(np.argsort(-oda_olas)[1])],
            **dikey_yerlesim(im),
            **_arsa_kadraj(im, konut),
        })
        gomme.append(e[0].numpy())
    G = np.stack(gomme) if gomme else np.zeros((0, 512))
    benzer = G @ G.T if len(G) else G
    # benzerlik grupları (çok benzeyen ardışık kareler aynı gruba)
    grup, g = [-1] * len(sonuc), 0
    for i in range(len(sonuc)):
        if grup[i] >= 0: continue
        grup[i] = g
        for j in range(i + 1, len(sonuc)):
            if grup[j] < 0 and benzer[i, j] > 0.92:
                grup[j] = g
        g += 1
    for i, s in enumerate(sonuc):
        s["benzer_grup"] = grup[i]
    return sonuc, benzer


def estetik_puan(im):
    """Tek görselin LAION estetik puanı (iyileştirme seçeneklerini karşılaştırmak için)."""
    M = _model(); torch = M["torch"]
    with torch.no_grad():
        e = M["m"].encode_image(M["on"](im.convert("RGB")).unsqueeze(0))
        e = e / e.norm(dim=-1, keepdim=True)
        return float(M["est"](e)[0, 0])


def en_iyi_secenek(secenekler):
    """İyileştirme seçeneklerinden en iyisini ölçerek seçer: estetik + netlik, aşırı işleme cezası.
    secenekler: {ad: PIL.Image}. Döner: (ad, puanlar)"""
    import foto as foto_mod
    puan = {}
    for ad, im in secenekler.items():
        o = foto_mod.analiz(im)["olcum"]
        p = estetik_puan(im) + 0.0015 * min(o["netlik"], 700)
        p -= 3.0 * max(0.0, o["patlama"] - 0.04) * 10      # yanmış parlak alan
        p -= 3.0 * max(0.0, o["gomulme"] - 0.06) * 10      # gömülmüş karanlık
        p -= 2.0 * max(0.0, o["doygunluk"] - 0.55) * 10    # aşırı doygun (yapay görünüm)
        puan[ad] = round(p, 3)
    return max(puan, key=puan.get), puan


def cesitli_secim(sonuc, benzer, adet, zorunlu=(), konut=False):
    """Estetik + çeşitlilik (MMR): yüksek puanlı ve birbirine benzemeyen fotoğrafları seçer.
    konut=True: aynı odadan ikinci kareye ceza (her odadan önce bir kare: salon, mutfak, havuz ...)."""
    aday = [s for s in sonuc if not s["kullanilamaz"] and not (konut and s.get("oda") in YASAK_ODA)]
    secilen = [s["no"] for s in sonuc if s["no"] in zorunlu and not s["kullanilamaz"]]
    while len(secilen) < adet and len(secilen) < len(aday):
        en, en_puan = None, -1e9
        for s in aday:
            if s["no"] in secilen: continue
            benz = max((benzer[s["no"] - 1, k - 1] for k in secilen), default=0)
            puan = s["estetik"] - 6.0 * max(0.0, benz - 0.80)
            if konut:
                ayni_oda = sum(1 for k in secilen if sonuc[k - 1].get("oda") == s.get("oda"))
                puan -= 1.5 * ayni_oda + (0.8 if s.get("oda") in ("koridor", "boş oda", "antre") else 0.0)
            if puan > en_puan: en, en_puan = s["no"], puan
        if en is None: break
        secilen.append(en)
    return secilen


if __name__ == "__main__":
    konut = "--konut" in sys.argv
    s, b = analiz_toplu([x for x in sys.argv[1:] if x != "--konut"], konut=konut)
    print(json.dumps({"fotograflar": s, "cesitli_5": cesitli_secim(s, b, 8 if konut else 5, konut=konut)}, ensure_ascii=False, indent=1))
