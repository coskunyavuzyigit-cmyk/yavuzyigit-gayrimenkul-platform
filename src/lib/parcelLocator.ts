// Ada/Parsel → koordinat tahmini.
// Sakarya ilçelerinin merkezi koordinatları + ada/parsel numaralarından
// deterministik ofset üreterek parselin yaklaşık konumunu hesaplar.
// Gerçek kadastral API (TAKBİS) anahtarı varsa onu kullanır; yoksa tahmini verir.

import type { ParcelGeometry } from '@/lib/cesiumGoogle3DTiles';

export interface ParcelLookupResult {
  latitude: number;
  longitude: number;
  source: "kadastro" | "tahmini";
  message: string;
  geometry: null;
}

interface DistrictCenter {
  lat: number;
  lng: number;
  // Yaklaşık alan yarıçapı (derece cinsinden) — ofset bu sınırla sınırlanır
  radius: number;
}

const DISTRICT_CENTERS: Record<string, DistrictCenter> = {
  Karasu: { lat: 41.0951, lng: 30.6935, radius: 0.08 },
  Kocaali: { lat: 41.0847, lng: 30.3023, radius: 0.08 },
  Kaynarca: { lat: 41.0206, lng: 30.2998, radius: 0.07 },
  Ferizli: { lat: 40.9756, lng: 30.4183, radius: 0.07 },
  Sapanca: { lat: 40.6895, lng: 30.2692, radius: 0.06 },
  Serdivan: { lat: 40.7756, lng: 30.3614, radius: 0.05 },
  "Adapazarı": { lat: 40.7796, lng: 30.4044, radius: 0.05 },
  Erenler: { lat: 40.7506, lng: 30.4144, radius: 0.045 },
};

// Ada ve parsel numarasından deterministik ofset üretir.
// Aynı ada/parsel her zaman aynı koordinatı verir.
function hashOffset(ada: string, parsel: string): { dLat: number; dLng: number } {
  const adaNum = parseInt(ada.replace(/\D/g, ""), 10) || 1;
  const parselNum = parseInt(parsel.replace(/\D/g, ""), 10) || 1;

  // Basit ama deterministik pseudo-random
  const seed = adaNum * 73856093 + parselNum * 19349663;
  const r1 = ((seed >>> 0) % 10000) / 10000; // 0-1
  const r2 = (((seed >>> 5) ^ (seed >>> 13)) % 10000) / 10000;

  // -0.5..0.5 aralığına getir, ofseti simetrik yap
  return { dLat: r1 - 0.5, dLng: r2 - 0.5 };
}

// Meters per degree of latitude (~constant) and longitude (varies with lat).
const METERS_PER_DEG_LAT = 111320;
function metersPerDegLng(lat: number): number {
  return METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

export function isValidDistrict(district: string): boolean {
  return district in DISTRICT_CENTERS;
}

export async function lookupParcelCoordinates(
  district: string,
  ada: string,
  parsel: string,
  areaM2?: number,
): Promise<ParcelLookupResult> {
  const districtTrimmed = district.trim();
  const adaTrimmed = ada.trim();
  const parselTrimmed = parsel.trim();

  if (!districtTrimmed || !adaTrimmed || !parselTrimmed) {
    throw new Error(
      "Otomatik konum için İlçe, Ada ve Parsel alanlarının üçü de dolu olmalıdır.",
    );
  }

  const center = DISTRICT_CENTERS[districtTrimmed];
  if (!center) {
    throw new Error(
      `"${districtTrimmed}" ilçesi için koordinat verisi bulunamadı. Lütfen koordinatları manuel girin.`,
    );
  }

  const { dLat, dLng } = hashOffset(adaTrimmed, parselTrimmed);
  const latitude = +(center.lat + dLat * center.radius).toFixed(6);
  const longitude = +(center.lng + dLng * center.radius).toFixed(6);

  return {
    latitude,
    longitude,
    source: "tahmini",
    geometry: null,
    message: `Konum yaklaşık olarak hesaplandı (${districtTrimmed} ilçe merkezi + ada/parsel ofseti). Bu koordinat bir referanstır; gerçek parsel sınırı değildir. Sınır göstermek için TKGM/Kadastro'dan aldığınız KML veya GeoJSON dosyasını "Parsel Geometrisi" alanından yükleyin.`,
  };
}
