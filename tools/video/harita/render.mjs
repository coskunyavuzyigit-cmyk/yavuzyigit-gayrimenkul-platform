// Gerçek 3B parsel açılışı: MapLibre (Esri uydu + Terrarium yükselti) kare kare çekim
// kullanım: node render.mjs parsel.geojson cikis_klasoru [sure_sn=6] [fps=30]
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';

const [, , parselYol, cikis, sureArg, fpsArg, netYol] = process.argv;
const SURE = Number(sureArg || 6), FPS = Number(fpsArg || 30);
const ham = JSON.parse(fs.readFileSync(parselYol, 'utf8'));
const geo = ham.type === 'Feature' || ham.type === 'FeatureCollection' ? ham : { type: 'Feature', properties: {}, geometry: ham };
const halka = (g => (g.type === 'FeatureCollection' ? g.features[0].geometry : g.geometry || g))(geo);
const dis = halka.type === 'MultiPolygon' ? halka.coordinates[0][0] : halka.coordinates[0];
// çizgi animasyonu için dış halka LineString (line-progress)
const cizgi = { type: 'FeatureCollection', features: [
  { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [dis] } },
  { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: dis } } ] };

// merkez ve hedef yakınlık
let sx = 0, sy = 0; dis.forEach(([x, y]) => { sx += x; sy += y; });
const merkez = [sx / dis.length, sy / dis.length];
const lat = merkez[1] * Math.PI / 180;
const mx = Math.max(...dis.map(p => p[0])) - Math.min(...dis.map(p => p[0]));
const my = Math.max(...dis.map(p => p[1])) - Math.min(...dis.map(p => p[1]));
const enM = Math.max(mx * 111320 * Math.cos(lat), my * 110540, 25);
// son karede parsel ekran genişliğinin ~%45'i (önce %32): ormanlık alanda bile parsel büyük ve net görünsün
const zSon = Math.min(19.2, Math.log2(156543.03 * Math.cos(lat) / (enM / 240)));
const zIlk = zSon - 6.2;

const kolay = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const kis = (a, b, t) => a + (b - a) * t;
const sinirla = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

function kamera(t) {
  if (t <= 4) {
    const p = kolay(t / 4);
    const pp = kolay(sinirla((t - 1.0) / 3.0));
    return { zoom: kis(zIlk, zSon, p), pitch: kis(0, 56, pp), bearing: kis(-28, 0, p) };
  }
  const q = sinirla((t - 4) / (SURE - 4));
  const e = 1 - Math.pow(1 - q, 2);
  return { zoom: zSon + 0.18 * e, pitch: 56 + 4 * e, bearing: 26 * q };
}

// yerel sunucu (tile CORS ve node_modules için)
const kok = path.dirname(new URL(import.meta.url).pathname);
const srv = http.createServer((q, s) => {
  const f = path.join(kok, decodeURIComponent(q.url.split('?')[0]));
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : f.endsWith('.jpg') ? 'image/jpeg' : f.endsWith('.png') ? 'image/png' : 'application/javascript' }); s.end(d); });
}).listen(0);
const port = srv.address().port;

fs.mkdirSync(cikis, { recursive: true });
const tarayici = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const sayfa = await tarayici.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
sayfa.on('pageerror', e => console.error('sayfa hatası:', e.message));
await sayfa.goto(`http://127.0.0.1:${port}/sahne.html`);
const net = netYol ? { yol: netYol, bounds: JSON.parse(fs.readFileSync(path.join(kok, netYol, 'bilgi.json'), 'utf8')).bounds } : null;
// HARITA_CANLI=1: yakın plan yapay zekâ ile netleştirildi → uzak uydu katmanı da daha canlı (geçiş göze batmasın)
const canli = process.env.HARITA_CANLI === '1';
await sayfa.evaluate(([g, m, n, h, c]) => window.kur(g, { merkez: m, abarti: 1.0, net: n, halka: h, canli: c }), [cizgi, merkez, net, dis, canli]);

const konumlar = [];
const N = Math.round(SURE * FPS);
const bas = Date.now();
for (let i = 0; i < N; i++) {
  const t = i / FPS;
  const k = kamera(t);
  const ciz = sinirla((t - 2.0) / 1.3);
  const dolgu = 0.20 * sinirla((t - 3.2) / 0.6);
  const spot = 0.42 * sinirla((t - 2.6) / 1.0);
  const ekran = await sayfa.evaluate(([k, m, ciz, dolgu, spot]) => {
    const h = window.harita;
    h.jumpTo({ center: m, zoom: k.zoom, pitch: k.pitch, bearing: k.bearing, padding: { top: 0, bottom: 120, left: 0, right: 0 } });
    window.cizim(ciz);
    h.setPaintProperty('dolgu', 'fill-opacity', dolgu);
    h.setPaintProperty('spot', 'fill-opacity', spot);
    return window.bekle().then(() => { const p = h.project(m); return [p.x * 2, p.y * 2]; });
  }, [k, merkez, ciz, dolgu, spot]);
  konumlar.push(ekran);
  await sayfa.locator('#map canvas').screenshot({ path: path.join(cikis, `k${String(i).padStart(4, '0')}.png`) });
  if (i % 30 === 0) console.log(`kare ${i}/${N} (${((Date.now() - bas) / 1000).toFixed(0)} sn)`);
}
fs.writeFileSync(path.join(cikis, 'konum.json'), JSON.stringify({ fps: FPS, merkez, konumlar }));
await tarayici.close(); srv.close();
console.log('bitti', N, 'kare', ((Date.now() - bas) / 1000).toFixed(0), 'sn');
