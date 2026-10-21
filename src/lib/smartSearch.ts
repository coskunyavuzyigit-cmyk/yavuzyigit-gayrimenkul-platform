import type { Listing } from '@/lib/supabase';
import { DISTRICTS, normalizeTurkishText, hasValidCoordinates } from '@/lib/format';

// Karasu coastline reference point (İncilli beach)
const SEA_REF = { lat: 41.0958, lon: 30.6933 };
// Sakarya city center
const CENTER_REF = { lat: 40.7801, lon: 30.4033 };

export interface ParsedQuery {
  budgetMax?: number;
  budgetMin?: number;
  districts: string[];
  zoningKeywords: string[];
  wantsSea: boolean;
  wantsCenter: boolean;
  minArea?: number;
  maxArea?: number;
  minFloors?: number;
  wantsBuildable: boolean;
  raw: string;
}

export interface ScoredListing {
  listing: Listing;
  score: number;
  matchReasons: string[];
  budgetFit: 'under' | 'match' | 'over';
}

const WORD_TO_NUM: Record<string, number> = {
  bir: 1, iki: 2, üç: 3, uc: 3, dört: 4, dort: 4, beş: 5, bes: 5,
  altı: 6, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10,
};

function parseTurkishNumber(text: string): number | null {
  const cleaned = text.toLowerCase().trim();
  // "2 milyon" / "2.5 milyon" / "2,5m"
  const mMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(m|milyon|mn)/);
  if (mMatch) return parseFloat(mMatch[1].replace(',', '.')) * 1_000_000;
  // "500 bin"
  const binMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*bin/);
  if (binMatch) return parseFloat(binMatch[1].replace(',', '.')) * 1_000;
  // plain number
  const plain = cleaned.replace(/[^\d]/g, '');
  if (plain) return parseInt(plain, 10);
  return null;
}

function parseArea(text: string): number | null {
  const m2Match = text.match(/(\d+(?:[.,]\d+)?)\s*(m2|m²|metrekare|metre kare)/i);
  if (m2Match) return parseFloat(m2Match[1].replace(',', '.'));
  return null;
}

export function parseQuery(input: string): ParsedQuery {
  const raw = normalizeTurkishText(input);
  const result: ParsedQuery = {
    districts: [],
    zoningKeywords: [],
    wantsSea: false,
    wantsCenter: false,
    wantsBuildable: false,
    raw: input,
  };

  if (!raw) return result;

  // Budget detection — "2 milyon bütçem var", "10 milyonun altında", "5-8 milyon"
  const budgetUpTo = raw.match(/(\d+(?:[.,]\d+)?)\s*(m|milyon|mn)\s*(bütçe|butce|kadar|altında|altinda|aşağı|asagi)/);
  const budgetBana = raw.match(/(\d+(?:[.,]\d+)?)\s*(m|milyon|mn)\s*(bütçem|butcem|param|bütçe)/);
  const budgetMax = raw.match(/(?:max|maksimum|en fazla|en cok|en çok|kadar)\s*(\d+(?:[.,]\d+)?)\s*(m|milyon|mn)/);
  const budgetMin = raw.match(/(?:min|minimum|en az|en az)\s*(\d+(?:[.,]\d+)?)\s*(m|milyon|mn)/);
  const rangeMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(m|milyon|mn)/);

  if (rangeMatch) {
    result.budgetMin = parseFloat(rangeMatch[1].replace(',', '.')) * 1_000_000;
    result.budgetMax = parseFloat(rangeMatch[2].replace(',', '.')) * 1_000_000;
  } else if (budgetUpTo) {
    result.budgetMax = parseFloat(budgetUpTo[1].replace(',', '.')) * 1_000_000;
  } else if (budgetBana) {
    result.budgetMax = parseFloat(budgetBana[1].replace(',', '.')) * 1_000_000;
  } else if (budgetMax) {
    result.budgetMax = parseFloat(budgetMax[1].replace(',', '.')) * 1_000_000;
  }
  if (budgetMin && !result.budgetMin) {
    result.budgetMin = parseFloat(budgetMin[1].replace(',', '.')) * 1_000_000;
  }
  // fallback: standalone "2 milyon" near budget words
  if (!result.budgetMax && !result.budgetMin) {
    const standalone = raw.match(/(\d+(?:[.,]\d+)?)\s*(milyon|mn)\b/);
    if (standalone && (raw.includes('bütçe') || raw.includes('butce') || raw.includes('para') || raw.includes('tl') || raw.includes('₺'))) {
      result.budgetMax = parseFloat(standalone[1].replace(',', '.')) * 1_000_000;
    }
  }

  // District detection
  for (const d of DISTRICTS) {
    if (raw.includes(d.toLowerCase())) {
      result.districts.push(d);
    }
  }

  // Zoning keywords
  const zoningMap: { keywords: string[]; label: string }[] = [
    { keywords: ['konut', 'ev', 'villa', 'bina', 'apartman'], label: 'konut' },
    { keywords: ['ticari', 'ticaret', 'dükkân', 'dukkan', 'magaza', 'mağaza', 'avm'], label: 'ticari' },
    { keywords: ['turizm', 'otel', 'konaklama', 'pansiyon', 'resort'], label: 'turizm' },
    { keywords: ['sanayi', 'depo', 'fabrika', 'imalat'], label: 'sanayi' },
    { keywords: ['tarim', 'zirai', 'sera', 'ciftlik'], label: 'tarim' },
  ];
  for (const z of zoningMap) {
    if (z.keywords.some((k) => raw.includes(k))) {
      result.zoningKeywords.push(z.label);
    }
  }

  // Sea proximity
  if (raw.match(/deniz|sahil|plaj|kıyı|kiyi|marmara|karadeniz|plaja|denize/)) {
    result.wantsSea = true;
  }

  // Center proximity
  if (raw.match(/merkez|şehir|sehir|avm|çarşı|carsi|tiyatro|hastane|üniversite|universite/)) {
    result.wantsCenter = true;
  }

  // Buildable / imarlı
  if (raw.match(/ev yap|villa yap|inşaat|insaat|yapılabilir|yapilabilir|imarlı|imarli|ruhsat|yapı izni|yapi izni/)) {
    result.wantsBuildable = true;
  }

  // Minimum area
  const areaMatch = raw.match(/(\d+)\s*(m2|m²|metrekare|metre kare)\s*(ve üzeri|üzeri|büyük|buyuk|en az|min)/);
  if (areaMatch) {
    result.minArea = parseInt(areaMatch[1], 10);
  } else {
    const areaAny = raw.match(/en az\s*(\d+)\s*(m2|m²|metrekare|metre kare)/);
    if (areaAny) result.minArea = parseInt(areaAny[1], 10);
  }
  const areaMaxMatch = raw.match(/(\d+)\s*(m2|m²|metrekare|metre kare)\s*(kadar|altında|altinda|küçük|kucuk|en fazla)/);
  if (areaMaxMatch) {
    result.maxArea = parseInt(areaMaxMatch[1], 10);
  }

  // Floor requirement
  const floorMatch = raw.match(/(\d+)\s*kat/);
  if (floorMatch) {
    result.minFloors = parseInt(floorMatch[1], 10);
  } else {
    for (const [word, num] of Object.entries(WORD_TO_NUM)) {
      if (raw.includes(`${word} kat`)) {
        result.minFloors = num;
        break;
      }
    }
  }

  return result;
}

function distanceTo(lat: number, lon: number, ref: { lat: number; lon: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(ref.lat - lat);
  const dLon = toRad(ref.lon - lon);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat)) * Math.cos(toRad(ref.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function scoreListings(query: ParsedQuery, listings: Listing[]): ScoredListing[] {
  if (!query.raw.trim()) return [];

  const scored: ScoredListing[] = listings.map((listing) => {
    let score = 0;
    const reasons: string[] = [];

    // Budget scoring
    let budgetFit: ScoredListing['budgetFit'] = 'match';
    const price = Number(listing.price);
    if (query.budgetMax && query.budgetMax > 0) {
      if (price <= query.budgetMax) {
        const ratio = price / query.budgetMax;
        if (ratio >= 0.6 && ratio <= 1.0) {
          score += 30;
          reasons.push(`Bütçeniz içinde (${formatBudget(price)})`);
        } else if (ratio < 0.6) {
          score += 15;
          reasons.push(`Bütçenizin altında — avantajlı`);
        } else {
          score += 5;
        }
        budgetFit = 'under';
      } else {
        const overRatio = price / query.budgetMax;
        if (overRatio <= 1.15) {
          score += 10;
          reasons.push(`Bütçenize yakın (%${Math.round((overRatio - 1) * 100)} üzeri)`);
          budgetFit = 'over';
        } else {
          budgetFit = 'over';
        }
      }
    }
    if (query.budgetMin && query.budgetMin > 0 && price >= query.budgetMin) {
      score += 10;
    }

    // District matching
    if (query.districts.length > 0) {
      if (query.districts.includes(listing.district)) {
        score += 25;
        reasons.push(`${listing.district} bölgesi`);
      }
    }

    // Zoning matching
    if (query.zoningKeywords.length > 0) {
      const zs = normalizeTurkishText(listing.zoning_status);
      for (const kw of query.zoningKeywords) {
        if (zs.includes(normalizeTurkishText(kw))) {
          score += 20;
          reasons.push(`${kwLabel(kw)} imarlı`);
          break;
        }
      }
    }

    // Buildable
    if (query.wantsBuildable) {
      const zs = normalizeTurkishText(listing.zoning_status);
      const isBuildable = !zs.includes('tarim') && !zs.includes('imarsiz') && !zs.includes('imar disi') && listing.kaks_emsal != null && Number(listing.kaks_emsal) > 0;
      if (isBuildable) {
        score += 15;
        reasons.push('Yapı yapılabilir');
      }
    }

    // Sea proximity
    if (query.wantsSea && hasValidCoordinates(listing.latitude, listing.longitude)) {
      const dist = distanceTo(listing.latitude, listing.longitude, SEA_REF);
      if (dist <= 1.0) {
        score += 30;
        reasons.push(`Denize yürüme mesafesi (${dist.toFixed(1)} km)`);
      } else if (dist <= 3.0) {
        score += 20;
        reasons.push(`Denize yakın (${dist.toFixed(1)} km)`);
      } else if (dist <= 8.0) {
        score += 8;
        reasons.push(`Denize ${dist.toFixed(0)} km`);
      }
    }

    // Center proximity
    if (query.wantsCenter && hasValidCoordinates(listing.latitude, listing.longitude)) {
      const dist = distanceTo(listing.latitude, listing.longitude, CENTER_REF);
      if (dist <= 5.0) {
        score += 20;
        reasons.push(`Merkeze yakın (${dist.toFixed(1)} km)`);
      } else if (dist <= 15.0) {
        score += 8;
      }
    }

    // Area filter
    if (query.minArea && Number(listing.area_m2) >= query.minArea) {
      score += 10;
      reasons.push(`${Math.round(Number(listing.area_m2))} m² alan`);
    } else if (query.minArea && Number(listing.area_m2) < query.minArea) {
      score -= 15;
    }
    if (query.maxArea && Number(listing.area_m2) <= query.maxArea) {
      score += 5;
    }

    // Floor requirement
    if (query.minFloors) {
      const gabari = (listing.gabari ?? '').toLowerCase();
      const floorMatch = gabari.match(/(\d+)\s*kat/);
      if (floorMatch) {
        const floors = parseInt(floorMatch[1], 10);
        if (floors >= query.minFloors) {
          score += 12;
          reasons.push(`${floors} kat izni`);
        } else {
          score -= 10;
        }
      }
    }

    return { listing, score, matchReasons: reasons, budgetFit };
  });

  const hasStructuredCriteria = query.budgetMax || query.budgetMin || query.districts.length || query.zoningKeywords.length || query.wantsSea || query.wantsCenter || query.minArea || query.maxArea || query.minFloors || query.wantsBuildable;
  const searchable = normalizeTurkishText(query.raw);
  const textMatched = scored.map((entry) => {
    const l = entry.listing;
    const haystack = normalizeTurkishText([l.title, l.district, l.neighborhood, l.description, l.zoning_status, l.ada, l.parsel].filter(Boolean).join(' '));
    if (searchable && haystack.includes(searchable)) {
      return { ...entry, score: entry.score + 40, matchReasons: [...entry.matchReasons, 'Metin eşleşmesi'] };
    }
    return entry;
  });
  return textMatched
    .filter((s) => hasStructuredCriteria ? s.score > 0 : normalizeTurkishText([s.listing.title, s.listing.district, s.listing.neighborhood, s.listing.description, s.listing.zoning_status, s.listing.ada, s.listing.parsel].filter(Boolean).join(' ')).includes(searchable))
    .sort((a, b) => b.score - a.score);
}

function kwLabel(kw: string): string {
  const map: Record<string, string> = {
    konut: 'Konut',
    ticari: 'Ticari',
    turizm: 'Turizm',
    sanayi: 'Sanayi',
    tarim: 'Tarım',
  };
  return map[kw] ?? kw;
}

function formatBudget(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.0', '')}M ₺`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K ₺`;
  return `${n} ₺`;
}

export function explainQuery(q: ParsedQuery): string {
  const parts: string[] = [];
  if (q.budgetMax) parts.push(`≤ ${formatBudget(q.budgetMax)}`);
  if (q.budgetMin) parts.push(`≥ ${formatBudget(q.budgetMin)}`);
  if (q.districts.length) parts.push(q.districts.join('/'));
  if (q.zoningKeywords.length) parts.push(q.zoningKeywords.map(kwLabel).join('/'));
  if (q.wantsSea) parts.push('Denize yakın');
  if (q.wantsCenter) parts.push('Merkeze yakın');
  if (q.wantsBuildable) parts.push('Yapılabilir');
  if (q.minArea) parts.push(`≥ ${q.minArea} m²`);
  if (q.minFloors) parts.push(`≥ ${q.minFloors} kat`);
  return parts.length ? parts.join(' • ') : 'Genel arama';
}
