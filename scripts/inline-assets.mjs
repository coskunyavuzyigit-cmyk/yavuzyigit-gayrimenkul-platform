// dist/ içindeki hazır uygulamayı Worker'ın içine gömülecek tek bir modüle çevirir (.inline/assets.js)
// ve bu modülü kullanan yükleme ayarını yazar (.inline/wrangler.json).
//
// Neden: Workers Assets yüklemesinin geçici kimliğini taşıyamayan ortamlardan (ör. Claude Code bulut
// oturumu) da elle yayın yapılabilsin. Ana sitedeki CF_INLINE_ASSETS ile aynı fikir.
// Büyük video dosyaları (dist/media/*) gömülmez: R2'de durur, worker/inline.ts onları ana sitenin
// medya adresine (kampanya/<ad>) yönlendirir. Normal yayın (wrangler.jsonc + Workers Assets) değişmez.
//
// Kullanım: npm run deploy:inline
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const KOK = new URL('..', import.meta.url).pathname;
const DIST = join(KOK, 'dist');
const CIKIS = join(KOK, '.inline');

const TUR = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function dosyalar(klasor) {
  return readdirSync(klasor).flatMap((ad) => {
    const yol = join(klasor, ad);
    return statSync(yol).isDirectory() ? dosyalar(yol) : [yol];
  });
}

const harita = {};
let toplam = 0;
for (const yol of dosyalar(DIST)) {
  const adres = '/' + relative(DIST, yol).split('\\').join('/');
  if (adres.startsWith('/media/')) continue; // R2'den (worker/inline.ts)
  const veri = readFileSync(yol);
  toplam += veri.length;
  harita[adres] = { tur: TUR[extname(yol).toLowerCase()] ?? 'application/octet-stream', b64: veri.toString('base64') };
}
if (!harita['/index.html']) throw new Error('dist/index.html yok: önce vite build');

mkdirSync(CIKIS, { recursive: true });
writeFileSync(join(CIKIS, 'assets.js'), `export default ${JSON.stringify(harita)};\n`);

// wrangler.jsonc'deki ayarlar, Workers Assets olmadan ve inline girişle.
const ayar = JSON.parse(
  readFileSync(join(KOK, 'wrangler.jsonc'), 'utf8')
    .split('\n')
    .filter((s) => !s.trim().startsWith('//'))
    .join('\n'),
);
delete ayar.assets;
delete ayar.$schema;
ayar.main = '../worker/inline.ts';
writeFileSync(join(CIKIS, 'wrangler.json'), JSON.stringify(ayar, null, 2) + '\n');

console.log(`${Object.keys(harita).length} dosya gömüldü (${(toplam / 1024).toFixed(0)} KiB), ayar: .inline/wrangler.json`);
