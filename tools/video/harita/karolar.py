# Parsel çevresindeki z18 Esri karolarını Real-ESRGAN ile 4x netleştirip z19/z20 karo seti üretir
import sys, os, json, math, io, urllib.request, time
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from netlestir import netlestir
geo, cikis, agirlik = sys.argv[1], sys.argv[2], sys.argv[3]
pay_m = float(sys.argv[4]) if len(sys.argv) > 4 else 220
g = json.load(open(geo)); g = g.get('geometry', g)
hal = g['coordinates'][0][0] if g['type'] == 'MultiPolygon' else g['coordinates'][0]
lo = [p[0] for p in hal]; la = [p[1] for p in hal]
lat0 = sum(la) / len(la)
dlon = pay_m / (111320 * math.cos(math.radians(lat0))); dlat = pay_m / 110540
def karo(lon, lat, z):
    n = 2 ** z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
x0, y0 = karo(min(lo) - dlon, max(la) + dlat, 18); x1, y1 = karo(max(lo) + dlon, min(la) - dlat, 18)
print('karo', x1 - x0 + 1, 'x', y1 - y0 + 1)
bas = time.time()
for x in range(x0, x1 + 1):
    for y in range(y0, y1 + 1):
        url = f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/{y}/{x}'
        im = Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=30).read())).convert('RGB')
        b = netlestir(im, agirlik)                      # 1024x1024
        for z, olcek in ((20, 1024), (19, 512)):
            bb = b if olcek == 1024 else b.resize((512, 512), Image.LANCZOS)
            k = olcek // 256
            for i in range(k):
                for j in range(k):
                    d = os.path.join(cikis, str(z), str(x * k + i)); os.makedirs(d, exist_ok=True)
                    bb.crop((i * 256, j * 256, i * 256 + 256, j * 256 + 256)).save(os.path.join(d, f'{y * k + j}.jpg'), quality=92)
def sinir(x, y, z):
    n = 2 ** z; lon = x / n * 360 - 180; lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n)))); return lon, lat
w, n_ = sinir(x0, y0, 18); e, s = sinir(x1 + 1, y1 + 1, 18)
json.dump({'bounds': [w, s, e, n_]}, open(os.path.join(cikis, 'bilgi.json'), 'w'))
print('bitti', round(time.time() - bas), 'sn')
