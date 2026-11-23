# Video müzik kütüphanesi

Şablon (sablon_v6.py) müziği buradan seçer: konut/villa -> `luks`, `sakin`; arsa -> `enerjik`, `ilham`.
Aynı ilan hep aynı parçayı alır; farklı ilanlar parçalara dağılır.

## Parça şartları
- Sözsüz (enstrümantal), en az 30 sn
- Belirgin vuruşlu, 85–125 BPM (ritim kesmesi için)
- Ticari kullanımı ücretsiz, atıf gerektirmeyen lisans (ör. Pixabay Content License, CC0)
- Lisans ve kaynak adresi katalogda yazılı olmalı

## Ekleme
1. mp3'ü bu klasöre koy
2. `katalog.json` -> `parcalar` listesine ekle:
   `{"dosya": "x.mp3", "stil": ["enerjik"], "kaynak": "https://...", "lisans": "Pixabay Content License"}`
3. `python tools/video/muzik.py analiz` — RED çıkan parça kullanılmaz (tempo dışı ya da vuruşu belirsiz)
4. `python tools/video/ritim_test.py` — video üretmeden ritim kesmesini doğrular
