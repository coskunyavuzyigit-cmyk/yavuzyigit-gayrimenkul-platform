// Parses KML or GeoJSON text into a valid GeoJSON Polygon or MultiPolygon.
// Returns null if the input doesn't contain a usable polygon geometry.
import type { ParcelGeometry } from '@/lib/cesiumGoogle3DTiles';

export interface ParcelImportResult {
  geometry: ParcelGeometry | null;
  source: string;
  error?: string;
}

export interface ParcelImportValidation {
  geometry: ParcelGeometry | null;
  source: string;
  error?: string;
  warnings: string[];
  info: {
    areaM2: number;
    centerLat: number;
    centerLon: number;
    coordCount: number;
    bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number };
  } | null;
}

// Spherical polygon area on a WGS84 ellipsoid — accurate enough for parcel
// mismatch checks. Returns area in square meters.
function ringAreaM2(ring: number[][]): number {
  if (ring.length < 4) return 0;
  const R = 6378137;
  let total = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[i + 1];
    const p1 = (lon1 * Math.PI) / 180;
    const p2 = (lon2 * Math.PI) / 180;
    const q1 = (lat1 * Math.PI) / 180;
    const q2 = (lat2 * Math.PI) / 180;
    total += (p2 - p1) * (2 + Math.sin(q1) + Math.sin(q2));
  }
  return Math.abs((total * R * R) / 2);
}

export function parseParcelGeometry(text: string): ParcelImportResult {
  const trimmed = text.trim();
  if (!trimmed) return { geometry: null, source: '', error: 'Boş içerik' };

  // Try JSON first (GeoJSON)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const obj = JSON.parse(trimmed);
      return parseGeoJson(obj);
    } catch {
      return { geometry: null, source: '', error: 'Geçerli JSON değil' };
    }
  }

  // Try KML (XML with <Polygon> or <MultiGeometry>)
  if (trimmed.includes('<kml') || trimmed.includes('<Polygon') || trimmed.includes('<coordinates>')) {
    return parseKml(trimmed);
  }

  return { geometry: null, source: '', error: 'KML veya GeoJSON biçimi tanınmadı' };
}

function parseGeoJson(obj: unknown): ParcelImportResult {
  // Could be a Feature, FeatureCollection, or bare Geometry
  let geom: unknown = obj;
  if (typeof obj === 'object' && obj !== null) {
    const o = obj as Record<string, unknown>;
    if (o.type === 'Feature') {
      geom = o.geometry;
    } else if (o.type === 'FeatureCollection') {
      const features = o.features as Array<Record<string, unknown>> | undefined;
      if (!features || features.length === 0) return { geometry: null, source: '', error: 'Boş FeatureCollection' };
      geom = features[0].geometry;
    }
  }

  if (typeof geom !== 'object' || geom === null) {
    return { geometry: null, source: '', error: 'Geometri bulunamadı' };
  }

  const g = geom as Record<string, unknown>;
  if (g.type === 'Polygon') {
    return { geometry: g as unknown as ParcelGeometry, source: 'geojson' };
  }
  if (g.type === 'MultiPolygon') {
    return { geometry: g as unknown as ParcelGeometry, source: 'geojson' };
  }

  return { geometry: null, source: '', error: `Desteklenmeyen geometri türü: ${String(g.type)}` };
}

function parseKml(kml: string): ParcelImportResult {
  try {
    const doc = new DOMParser().parseFromString(kml, 'text/xml');
    const parseError = doc.querySelector('parsererror');
    if (parseError) return { geometry: null, source: '', error: 'KML XML ayrıştırılamadı' };

    const polygons = doc.querySelectorAll('Polygon');
    if (polygons.length === 0) {
      return { geometry: null, source: '', error: 'KML içinde Polygon bulunamadı' };
    }

    // If multiple polygons, build a MultiPolygon; otherwise single Polygon.
    if (polygons.length === 1) {
      const ring = extractKmlRing(polygons[0]);
      if (ring.length < 3) return { geometry: null, source: '', error: 'Polygon koordinatları yetersiz' };
      return {
        geometry: { type: 'Polygon', coordinates: [ring] },
        source: 'kml',
      };
    }

    const multiRings: number[][][][] = [];
    for (const poly of polygons) {
      const ring = extractKmlRing(poly);
      if (ring.length >= 3) multiRings.push([ring]);
    }
    if (multiRings.length === 0) return { geometry: null, source: '', error: 'Hiçbir polygon koordinatı geçerli değil' };
    return {
      geometry: { type: 'MultiPolygon', coordinates: multiRings },
      source: 'kml',
    };
  } catch {
    return { geometry: null, source: '', error: 'KML ayrıştırma hatası' };
  }
}

// Extracts the outer boundary coordinates from a <Polygon> element.
// Returns array of [lon, lat] pairs (GeoJSON order).
function extractKmlRing(polyEl: Element): number[][] {
  const outer = polyEl.querySelector('outerBoundaryIs coordinates, outerBoundaryIs LinearRing coordinates');
  if (!outer || !outer.textContent) return [];
  return parseCoordinateText(outer.textContent);
}

function parseCoordinateText(text: string): number[][] {
  const coords: number[][] = [];
  const triples = text.trim().split(/\s+/);
  for (const t of triples) {
    const parts = t.split(',');
    if (parts.length >= 2) {
      const lon = parseFloat(parts[0]);
      const lat = parseFloat(parts[1]);
      if (Number.isFinite(lon) && Number.isFinite(lat)) {
        coords.push([lon, lat]);
      }
    }
  }
  return coords;
}

// Validates a parsed parcel geometry: checks WGS84 ranges, detects obvious
// lat/lon swaps, computes area and bounding box, and warns about mismatch
// with the expected area_m2 from the listing.
export function validateParcelGeometry(
  text: string,
  expectedAreaM2?: number,
): ParcelImportValidation {
  const parsed = parseParcelGeometry(text);
  const warnings: string[] = [];
  if (!parsed.geometry || parsed.error) {
    return {
      geometry: parsed.geometry,
      source: parsed.source,
      error: parsed.error,
      warnings,
      info: null,
    };
  }
  const ring = extractFirstRing(parsed.geometry);
  if (ring.length < 4) {
    return {
      geometry: parsed.geometry,
      source: parsed.source,
      error: 'Geometri en az 4 köşe gerektirir',
      warnings,
      info: null,
    };
  }
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
    warnings.push('Koordinatlar WGS84 aralığında değil — dosyada farklı bir koordinat sistemi kullanılmış olabilir.');
  }
  if (Math.abs(maxLat - minLat) > Math.abs(maxLon - minLon)) {
    warnings.push('Enlem aralığı boylamdan büyük — koordinatlar [lat, lon] sırasında olabilir. GeoJSON standartı [lon, lat] sırasıdır.');
  }
  const areaM2 = ringAreaM2(ring);
  if (expectedAreaM2 && expectedAreaM2 > 0 && areaM2 > 0) {
    const ratio = areaM2 / expectedAreaM2;
    if (ratio < 0.5 || ratio > 2) {
      warnings.push(`Dosyadaki parsel alanı ${Math.round(areaM2).toLocaleString('tr-TR')} m² — tapudaki ${Math.round(expectedAreaM2).toLocaleString('tr-TR')} m² ile ciddi farklılık var. Koordinatları kontrol edin.`);
    } else if (ratio < 0.85 || ratio > 1.15) {
      warnings.push(`Dosyadaki parsel alanı ${Math.round(areaM2).toLocaleString('tr-TR')} m², tapudaki ${Math.round(expectedAreaM2).toLocaleString('tr-TR')} m² — ufak farklılık var.`);
    }
  }
  let centerLat = 0, centerLon = 0;
  for (const [lon, lat] of ring) { centerLon += lon; centerLat += lat; }
  centerLat /= ring.length;
  centerLon /= ring.length;
  return {
    geometry: parsed.geometry,
    source: parsed.source,
    warnings,
    info: {
      areaM2,
      centerLat,
      centerLon,
      coordCount: ring.length,
      bbox: { minLon, minLat, maxLon, maxLat },
    },
  };
}

function extractFirstRing(geom: ParcelGeometry): number[][] {
  if (geom.type === 'Polygon' && geom.coordinates.length > 0) {
    return geom.coordinates[0];
  }
  if (geom.type === 'MultiPolygon' && geom.coordinates.length > 0) {
    return geom.coordinates[0][0];
  }
  return [];
}
