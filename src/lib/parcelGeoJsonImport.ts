// Parses KML or GeoJSON text into a valid GeoJSON Polygon or MultiPolygon.
// Returns null if the input doesn't contain a usable polygon geometry.
import type { ParcelGeometry } from '@/lib/cesiumGoogle3DTiles';

export interface ParcelImportResult {
  geometry: ParcelGeometry | null;
  source: string;
  error?: string;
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
