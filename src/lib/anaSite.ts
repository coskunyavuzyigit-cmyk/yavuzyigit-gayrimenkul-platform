// Ana site yavuzyigitgayrimenkul.com'dur. karasukocaali.com'daki ilan, bölge ve ana sayfalar arama motoruna
// ana sitedeki karşılığını "asıl adres" (canonical) olarak bildirir; böylece aynı ilan iki sitede yarışmaz.
// Kampanya sayfalarının ana sitede karşılığı olmadığı için kendi adreslerinde kalır.
// Saf veri/fonksiyon: hem tarayıcı hem worker (api/*.ts) kullanır.
import { regionByPath } from '../content/regions';

export const ANA_SITE = 'https://yavuzyigitgayrimenkul.com';
export const BU_SITE = 'https://karasukocaali.com';

/** Bu sitedeki yolun ana sitedeki karşılığı; karşılığı yoksa null (sayfa kendi adresini canonical yapar). */
export function anaKarsilik(pathname: string): string | null {
  if (pathname === '/' || pathname === '') return `${ANA_SITE}/`;
  const ilan = /^\/ilan\/([^/]+)\/?$/.exec(pathname);
  if (ilan) return `${ANA_SITE}/ilanlar/${ilan[1]}`;
  const bolge = regionByPath(pathname);
  if (bolge) return `${ANA_SITE}/${bolge.slug}`;
  if (pathname === '/videolar') return `${ANA_SITE}/videolar`;
  return null;
}

/** Sayfanın canonical adresi: ana sitedeki karşılığı, yoksa bu sitedeki kendi adresi. */
export function kanonik(pathname: string): string {
  return anaKarsilik(pathname) ?? `${BU_SITE}${pathname}`;
}
