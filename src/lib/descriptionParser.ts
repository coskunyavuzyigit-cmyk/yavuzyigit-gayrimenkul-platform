import { DISTRICTS } from './format';

export const INFRA_OPTIONS = [
  'electricity',
  'water',
  'gas',
  'road',
  'sewerage',
  'soil_study',
  'single_parcel',
  'fenced',
] as const;

export type InfraKey = (typeof INFRA_OPTIONS)[number];

export const INFRA_LABELS: Record<InfraKey, string> = {
  electricity: 'Elektrik',
  water: 'Su',
  gas: 'Doğalgaz',
  road: 'Yolu Açık / Kadastro Yolu',
  sewerage: 'Kanalizasyon',
  soil_study: 'Zemin Etüdü Yapılmış',
  single_parcel: 'Müstakil Parsel / Tek Tapu',
  fenced: 'Tel Örgülü / Çitli',
};

export type InfraFlags = Partial<Record<InfraKey, boolean>>;

export interface ParsedListingFields {
  title?: string;
  district?: string;
  neighborhood?: string;
  price?: number;
  area_m2?: number;
  ada?: string;
  parsel?: string;
  kaks_emsal?: number;
  taks?: number;
  gabari?: string;
  zoning_status?: string;
  infrastructure?: InfraFlags;
}

const NUM = '[\\d][\\d.,\\s]*';

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/[\s.]/g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) return m[1].trim();
  }
  return null;
}

const INFRA_KEYWORDS: Record<InfraKey, string[]> = {
  electricity: ['elektrik', 'elektriği', 'şebeke elektriği', 'trafo'],
  water: ['şebeke suyu', 'su', 'suyu', 'içme suyu', 'artezan', 'sondaj'],
  gas: ['doğalgaz', 'doğal gaz', 'gazı', 'şebeke gazı'],
  road: ['yolu açık', 'yolu acik', 'kadastro yolu', 'kadastral yol', 'yola cepheli', 'ana yol', 'asfalt'],
  sewerage: ['kanalizasyon', 'kanalizasyonu', 'atık su'],
  soil_study: ['zemin etüdü', 'zemin etudu', 'zemin etudü', 'etüd yapılmış', 'etudu yapildi'],
  single_parcel: ['müstakil parsel', 'mustakil parsel', 'tek tapu', 'müstakil tapu'],
  fenced: ['tel örgü', 'tel orgu', 'çitli', 'citli', 'çevre duvarı', 'parkelemiş'],
};

function detectInfra(text: string): InfraFlags {
  const lower = text.toLowerCase();
  const flags: InfraFlags = {};
  for (const key of INFRA_OPTIONS) {
    const kws = INFRA_KEYWORDS[key];
    if (kws.some((k) => lower.includes(k))) flags[key] = true;
  }
  return flags;
}

function detectDistrict(text: string): string | null {
  const lower = text.toLowerCase();
  for (const d of DISTRICTS) {
    if (lower.includes(d.toLowerCase())) return d;
  }
  return null;
}

function detectNeighborhood(text: string): string | null {
  const m =
    text.match(/mahalle[:\s]+([A-Za-zÇĞİÖŞÜçğüöşü\s]+)/i) ??
    text.match(/([A-Za-zÇĞİÖŞÜçğüöşü]+)\s*mahallesi/i) ??
    text.match(/([A-Za-zÇĞİÖŞÜçğüöşü]+)\s*mah\./i);
  return m && m[1] ? m[1].trim().replace(/\s+$/, '') : null;
}

function detectZoning(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes('turizm') || lower.includes('konaklama')) return 'Turizm Alanı';
  if (lower.includes('ticar')) return 'Ticari Alan';
  if (lower.includes('sanayi')) return 'Sanayi Alanı';
  if (lower.includes('tarım') || lower.includes('tarim')) return 'Tarım Alanı';
  if (lower.includes('konut') || lower.includes('villa')) return 'Konut Alanı';
  return null;
}

function buildTitle(parsed: ParsedListingFields, district: string): string {
  const bits: string[] = [];
  if (district) bits.push(district);
  const zoning = parsed.zoning_status;
  if (zoning) bits.push(zoning.replace(' Alanı', '').replace(' Alan', ''));
  if (parsed.area_m2) bits.push(`${parsed.area_m2}m²`);
  if (parsed.gabari) bits.push(parsed.gabari);
  if (bits.length === 0) return '';
  return `${bits.join(' ')} Müstakil Arsa`;
}

export function parseDescription(raw: string): ParsedListingFields {
  const text = (raw ?? '').trim();
  if (!text) return {};
  const lower = text.toLowerCase();

  const out: ParsedListingFields = {};

  const areaRaw = firstMatch(text, [
    new RegExp(`(${NUM})\\s*m²`, 'i'),
    new RegExp(`(${NUM})\\s*m2`, 'i'),
    new RegExp(`(${NUM})\\s*metrekare`, 'i'),
    new RegExp(`alan[:\\s]+(${NUM})`, 'i'),
    new RegExp(`parsel\\s+alanı[:\\s]+(${NUM})`, 'i'),
  ]);
  if (areaRaw) {
    const n = parseNumber(areaRaw);
    if (n > 0) out.area_m2 = n;
  }

  const priceRaw = firstMatch(text, [
    new RegExp(`fiyat[:\\s]+(${NUM})\\s*(?:₺|tl|türk lirası)?`, 'i'),
    new RegExp(`(${NUM})\\s*(?:₺|tl|türk lirası)`, 'i'),
    new RegExp(`satış\\s+fiyatı[:\\s]+(${NUM})`, 'i'),
    new RegExp(`bedel[:\\s]+(${NUM})`, 'i'),
  ]);
  if (priceRaw) {
    const n = parseNumber(priceRaw);
    if (n > 0) out.price = n;
  }

  const adaRaw = firstMatch(text, [
    /ada[:\s]+(\d+)/i,
    /ada\s+no[:\s]+(\d+)/i,
  ]);
  if (adaRaw) out.ada = adaRaw.replace(/^0+/, '') || '0';

  const parselRaw = firstMatch(text, [
    /parsel[:\s]+(\d+)/i,
    /parsel\s+no[:\s]+(\d+)/i,
  ]);
  if (parselRaw) out.parsel = parselRaw.replace(/^0+/, '') || '0';

  const kaksRaw = firstMatch(text, [
    new RegExp(`(?:kaks|emsal)[:\\s]+(${NUM})`, 'i'),
    new RegExp(`emsal\\s+(?:oranı|değeri)?[:\\s]*(${NUM})`, 'i'),
  ]);
  if (kaksRaw) {
    const n = parseNumber(kaksRaw);
    if (n > 0) out.kaks_emsal = n;
  }

  const taksRaw = firstMatch(text, [
    new RegExp(`taks[:\\s]+(${NUM})`, 'i'),
  ]);
  if (taksRaw) {
    const n = parseNumber(taksRaw);
    if (n > 0) out.taks = n;
  }

  const katMatch = text.match(/(\d+)\s*kat[lı]?(?:\s+(?:villa|bina|yapı))?/i);
  if (katMatch) out.gabari = `${katMatch[1]} Kat`;

  const district = detectDistrict(text);
  if (district) out.district = district;
  const neigh = detectNeighborhood(text);
  if (neigh) out.neighborhood = neigh;

  const zoning = detectZoning(text);
  if (zoning) out.zoning_status = zoning;

  out.infrastructure = detectInfra(text);

  if (lower.includes('imarlı') || lower.includes('imar durumu')) {
    if (!out.zoning_status) out.zoning_status = 'Konut Alanı';
  }

  out.title = buildTitle(out, district ?? '');

  return out;
}
