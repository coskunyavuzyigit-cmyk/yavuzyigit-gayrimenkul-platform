// Google Photorealistic 3D Tiles + parcel boundary overlay helpers for CesiumJS.
// Falls back gracefully to Cesium Ion's default 3D buildings when no Google API key is set.

// Minimal GeoJSON geometry types (avoids depending on @types/geojson).
export type ParcelGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] };

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Cesium?: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    __yavuzyigitTileset?: any;
  }
}

// Reads the Google Maps API key from env. Optional — without it we keep the
// default Cesium Ion world imagery + buildings.
export function getGoogleMapsApiKey(): string {
  const v = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
  return v?.VITE_GOOGLE_MAPS_API_KEY ?? v?.VITE_GOOGLE_TILES_API_KEY ?? '';
}

export interface GoogleTilesResult {
  ok: boolean;
  mode: 'google' | 'ion-default' | 'none';
  error?: string;
}

// Loads Google Photorealistic 3D Tiles into the given Cesium viewer.
// Optionally accepts an explicit API key (e.g. from site_settings DB row);
// falls back to the env var, then to Cesium Ion's default globe.
export async function loadGooglePhotorealistic3DTiles(
  viewer: unknown,
  explicitApiKey?: string,
): Promise<GoogleTilesResult> {
  const Cesium = window.Cesium;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const v = viewer as any;
  if (!Cesium || !v) return { ok: false, mode: 'none', error: 'viewer missing' };

  const apiKey = (explicitApiKey ?? getGoogleMapsApiKey()).trim();
  if (!apiKey) {
    // No key configured — keep the default Cesium world (Ion imagery + globe).
    return { ok: false, mode: 'ion-default', error: 'no api key' };
  }

  try {
    // Remove any previously-added tileset.
    if (window.__yavuzyigitTileset) {
      try {
        v.scene.primitives.remove(window.__yavuzyigitTileset);
      } catch {
        /* noop */
      }
      window.__yavuzyigitTileset = undefined;
    }

    const resource = new Cesium.Resource({
      url: 'https://tile.googleapis.com/v1/3dtiles/root.json',
      queryParameters: { key: apiKey },
      headers: { 'Content-Type': 'application/json' },
    });

    const tileset = await Cesium.Cesium3DTileset.fromUrl(resource, {
      showCreditsOnScreen: false,
      // Render the photorealistic mesh with realistic lighting.
      dynamicScreenSpaceError: true,
    });
    v.scene.primitives.add(tileset);
    window.__yavuzyigitTileset = tileset;

    // Tune color so it blends nicely with the dark UI / lighting.
    try {
      const style = new Cesium.Cesium3DTileStyle({
        color: "color('white', 1.0)",
      });
      tileset.style = style;
    } catch {
      /* style optional */
    }

    // Ultra-sharp 3D mesh and building texture quality when zoomed in near the parcel.
    try {
      tileset.maximumScreenSpaceError = 1;
    } catch {
      /* noop */
    }

    return { ok: true, mode: 'google' };
  } catch (err) {
    return { ok: false, mode: 'ion-default', error: err instanceof Error ? err.message : String(err) };
  }
}

// Approximates a parcel boundary polygon around the listing centroid.
// Without real cadastral polygon data, we synthesize a square footprint from
// area_m2 — the side length in meters = sqrt(area). The polygon is then
// clamped to the 3D terrain so it sits on top of buildings/ground as the
// camera descends.
export interface ParcelBoundaryHandle {
  remove: () => void;
}

export interface ParcelListingInfo {
  latitude: number;
  longitude: number;
  area_m2: number;
  title?: string;
  ada?: string | null;
  parsel?: string | null;
  district?: string | null;
  price?: number | null;
  parcel_geometry?: ParcelGeometry | null;
  parcel_geometry_verified?: boolean;
}

// Result of resolving a parcel boundary. `verified` is true only when a real
// polygon geometry (KML/GeoJSON/TAKBİS) was available; otherwise the corners
// are an approximate footprint derived from area + centroid.
export interface ParcelBoundaryResult extends ParcelBoundaryHandle {
  verified: boolean;
  center: { lat: number; lon: number };
  // Outermost ring as [lon, lat] pairs (for camera framing/fit).
  ring: Array<[number, number]>;
}

export function addParcelBoundary(viewer: unknown, listing: ParcelListingInfo): ParcelBoundaryResult {
  const Cesium = window.Cesium;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const v = viewer as any;
  const noop: ParcelBoundaryResult = {
    remove: () => {},
    verified: false,
    center: { lat: listing.latitude, lon: listing.longitude },
    ring: [],
  };
  if (!Cesium || !v) return noop;

  const verified = !!listing.parcel_geometry && !!listing.parcel_geometry_verified;
  // Only draw the boundary when real verified geometry is available.
  // Do NOT fabricate corners from ada/parsel + area — that creates a
  // fake parcel boundary that misrepresents the actual cadastral shape.
  if (!verified) return noop;
  const ring = extractOuterRing(listing.parcel_geometry);
  if (ring.length < 3) return noop;
  const corners: Array<[number, number]> = ring;
  const positions = corners.map(([lon, lat]) => Cesium.Cartesian3.fromDegrees(lon, lat));
  const center = polygonCenter(corners);

  // Verified boundary: red polygon over satellite imagery, per spec.
  const fillAlpha = 0.20;
  const edgeAlpha = 0.95;
  const glowAlpha = 0.45;
  const redFill = Cesium.Color.fromCssColorString('#ef4444').withAlpha(fillAlpha);
  const redEdge = Cesium.Color.fromCssColorString('#f87171').withAlpha(edgeAlpha);
  const redGlow = Cesium.Color.fromCssColorString('#ef4444').withAlpha(glowAlpha);

  const entities: unknown[] = [];
  const infoHtml = buildParcelInfoHtml(listing, verified);

  // Main semi-transparent parcel polygon — clamped to terrain / 3D tiles.
  const parcelEntity = v.entities.add({
    name: listing.title ? `Parsel: ${listing.title}` : 'Parsel',
    description: infoHtml,
    polygon: {
      hierarchy: new Cesium.PolygonHierarchy(positions),
      material: redFill,
      outline: true,
      outlineColor: redEdge,
      classification: Cesium.ClassificationType.BOTH,
      shadows: Cesium.ShadowMode.DISABLED,
    },
  });
  entities.push(parcelEntity);

  // Bright outline polyline (glowing top edge) clamped to ground.
  entities.push(
    v.entities.add({
      polyline: {
        positions: [...positions, positions[0]],
        width: 6,
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.25,
          taperPower: 1,
          color: redGlow,
        }),
        clampToGround: true,
        classificationType: Cesium.ClassificationType.BOTH,
      },
    }),
  );

  // Corner beacons — small glow points at each corner.
  for (const [lon, lat] of corners) {
    entities.push(
      v.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat),
        point: {
          pixelSize: 10,
          color: redEdge,
          outlineColor: Cesium.Color.fromCssColorString('#0f172a'),
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      }),
    );
  }

  // Ada/Parsel label at the parcel center — visible in close-up and orbit.
  entities.push(
    v.entities.add({
      position: Cesium.Cartesian3.fromDegrees(center.lon, center.lat),
      label: {
        text: `Ada ${listing.ada ?? '-'} / Parsel ${listing.parsel ?? '-'}`,
        font: '600 13px Inter, sans-serif',
        fillColor: Cesium.Color.fromCssColorString('#fca5a5'),
        outlineColor: Cesium.Color.fromCssColorString('#0f172a'),
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        showBackground: true,
        backgroundColor: Cesium.Color.fromCssColorString('#0f172a').withAlpha(0.85),
        backgroundPadding: new Cesium.Cartesian2(10, 7),
        pixelOffset: new Cesium.Cartesian2(0, -14),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    }),
  );

  return {
    remove: () => {
      for (const e of entities) {
        try { v.entities.remove(e); } catch { /* noop */ }
      }
    },
    verified,
    center,
    ring: corners,
  };
}

// Fits the Cesium camera to the parcel ring's bounding box with margin.
// Used at initial load so the map opens directly on the parcel, not a
// generic region view. Falls back to the listing centroid if no ring.
export function fitCameraToParcel(
  viewer: unknown,
  ring: Array<[number, number]>,
  fallbackLat: number,
  fallbackLon: number,
  duration = 0,
): void {
  const Cesium = window.Cesium;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const v = viewer as any;
  if (!Cesium || !v) return;
  if (ring.length < 3) {
    v.scene.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(fallbackLon, fallbackLat, 1800),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-45), roll: 0 },
      duration,
    });
    return;
  }
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const cLon = (minLon + maxLon) / 2;
  const cLat = (minLat + maxLat) / 2;
  const latSpan = Math.max(maxLat - minLat, 0.0005);
  const lonSpan = Math.max(maxLon - minLon, 0.0005);
  const metersPerDegLat = 111320;
  const metersPerDegLon = metersPerDegLat * Math.cos((cLat * Math.PI) / 180);
  const widthM = lonSpan * metersPerDegLon;
  const heightM = latSpan * metersPerDegLat;
  const maxDim = Math.max(widthM, heightM);
  const alt = Math.max(400, maxDim * 2.2);
  v.scene.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(cLon, cLat, alt),
    orientation: { heading: 0, pitch: Cesium.Math.toRadians(-45), roll: 0 },
    duration,
  });
}

// Extracts the outer ring [lon,lat][] from a GeoJSON Polygon or MultiPolygon.
// Returns [] if the geometry is missing or not a polygon type.
function extractOuterRing(geom: ParcelGeometry | null | undefined): Array<[number, number]> {
  if (!geom) return [];
  if (geom.type === 'Polygon' && geom.coordinates.length > 0) {
    return geom.coordinates[0].map(([lon, lat]) => [lon, lat] as [number, number]);
  }
  if (geom.type === 'MultiPolygon' && geom.coordinates.length > 0) {
    // Use the largest polygon's outer ring.
    let largest = geom.coordinates[0][0];
    let largestArea = 0;
    for (const poly of geom.coordinates) {
      const ring = poly[0];
      const area = ringArea(ring);
      if (area > largestArea) { largestArea = area; largest = ring; }
    }
    return largest.map(([lon, lat]) => [lon, lat] as [number, number]);
  }
  return [];
}

function ringArea(ring: number[][]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += (x2 - x1) * (y2 + y1);
  }
  return Math.abs(sum);
}

// Centroid of a polygon (average of vertices — sufficient for camera framing).
function polygonCenter(corners: Array<[number, number]>): { lat: number; lon: number } {
  if (corners.length === 0) return { lat: 0, lon: 0 };
  let lon = 0, lat = 0;
  for (const [clon, clat] of corners) { lon += clon; lat += clat; }
  return { lat: lat / corners.length, lon: lon / corners.length };
}

// InfoWindow HTML shown when the parcel polygon is clicked on the 3D globe.
function buildParcelInfoHtml(l: ParcelListingInfo, verified: boolean): string {
  const fmtTRY = (n: number) =>
    new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      maximumFractionDigits: 0,
    }).format(n);
  const fmtM2 = (n: number) =>
    `${new Intl.NumberFormat('tr-TR').format(n)} m²`;
  const rows: string[] = [];
  if (l.district) rows.push(`<tr><td style="color:#94a3b8;padding:2px 8px 2px 0">İlçe</td><td style="font-weight:600;color:#f8fafc">${l.district}</td></tr>`);
  rows.push(`<tr><td style="color:#94a3b8;padding:2px 8px 2px 0">Ada / Parsel</td><td style="font-weight:600;color:#f8fafc">${l.ada || '-'} / ${l.parsel || '-'}</td></tr>`);
  if (l.area_m2) rows.push(`<tr><td style="color:#94a3b8;padding:2px 8px 2px 0">Alan</td><td style="font-weight:600;color:#f8fafc">${fmtM2(Number(l.area_m2))}</td></tr>`);
  if (l.price) rows.push(`<tr><td style="color:#94a3b8;padding:2px 8px 2px 0">Fiyat</td><td style="font-weight:700;color:#fbbf24">${fmtTRY(Number(l.price))}</td></tr>`);
  const statusBadge = verified
    ? '<span style="color:#34d399;font-weight:600">✓ Doğrulanmış sınır</span>'
    : '<span style="color:#fcd34d;font-weight:600">Sınır doğrulanmamış</span>';
  void statusBadge;
  return `<div style="font-family:Inter,system-ui,sans-serif;min-width:200px">
    <div style="font-size:13px;font-weight:700;color:#fbbf24;margin-bottom:6px;border-bottom:1px solid #334155;padding-bottom:6px">${l.title ?? 'Parsel'}</div>
    <table style="font-size:12px;border-collapse:collapse">${rows.join('')}</table>
  </div>`;
}
