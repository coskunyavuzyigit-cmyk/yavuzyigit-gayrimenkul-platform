import type { Listing } from '@/lib/supabase';
import { normalizeZoningCoefficient, hasValidCoordinates, distanceKm } from '@/lib/format';

export interface HealthCheck {
  score: number;
  issues: string[];
  warnings: string[];
}

// Computes a 0–100 completeness/quality score for a listing.
// Each missing critical field reduces the score; warnings are non-blocking.
// Data-consistency warnings flag contradictions between related fields
// (e.g. TAKS stored as percentage vs coefficient) without modifying data.
export function computeListingHealth(l: Listing): HealthCheck {
  const issues: string[] = [];
  const warnings: string[] = [];

  if (!hasValidCoordinates(l.latitude, l.longitude)) {
    issues.push('GPS koordinat eksik');
  }
  if (!l.cover_image) issues.push('Kapak görseli yok');
  if (!Array.isArray(l.gallery_images) || l.gallery_images.length === 0) {
    issues.push('Galeri görseli yok');
  }
  if (l.kaks_emsal == null || l.kaks_emsal === 0) issues.push('KAKS/Emsal girilmemiş');
  if (l.taks == null || l.taks === 0) issues.push('TAKS girilmemiş');
  if (!l.ada || !l.parsel) issues.push('Ada/Parsel eksik');
  if (!l.zoning_status) issues.push('İmar durumu belirtilmemiş');
  if (!l.description || l.description.trim().length < 20) issues.push('Açıklama çok kısa');
  if (!l.price || l.price <= 0) issues.push('Fiyat sıfır');
  if (!l.area_m2 || l.area_m2 <= 0) issues.push('Alan sıfır');

  // Warnings (don't tank the score but flag for review)
  if (l.estimated_roi_percentage == null || l.estimated_roi_percentage === 0) {
    warnings.push('ROI tahmini girilmemiş');
  }
  const infra = l.infrastructure ?? {};
  const missingInfra = (['road', 'electricity', 'water', 'gas'] as const).filter(
    (k) => !infra[k],
  );
  if (missingInfra.length > 0) {
    warnings.push(`Altyapı bilgisi eksik: ${missingInfra.join(', ')}`);
  }
  if (!l.gabari) warnings.push('Gabari girilmemiş');

  // Data-consistency warnings: detect unit mismatches without modifying data.
  // TAKS/KAKS stored as percentages (e.g. 20) instead of coefficients (0.20)
  // produce nonsensical footprints (356×20=7120 m²). Flag these as warnings.
  const kaksRaw = Number(l.kaks_emsal);
  const taksRaw = Number(l.taks);
  const area = Number(l.area_m2) || 0;

  if (kaksRaw > 1) {
    warnings.push(
      `KAKS/Emsal değeri ${kaksRaw} — katsayı yerine yüzde olarak kayıtlı olabilir. Doğrulayın.`,
    );
  }
  if (taksRaw > 1) {
    warnings.push(
      `TAKS değeri ${taksRaw} — katsayı yerine yüzde olarak kayıtlı olabilir. Doğrulayın.`,
    );
  }

  // Cross-field: TAKS footprint should not exceed parcel area.
  const taksNorm = normalizeZoningCoefficient(l.taks);
  if (taksNorm != null && area > 0 && taksNorm * area > area) {
    warnings.push(
      `TAKS taban oturumu (${Math.round(taksNorm * area)} m²) parsel alanından (${area} m²) büyük — değerleri kontrol edin.`,
    );
  }

  // Cross-field: KAKS total construction area should be plausible relative to area.
  const kaksNorm = normalizeZoningCoefficient(l.kaks_emsal);
  if (kaksNorm != null && area > 0 && kaksNorm * area > area * 20) {
    warnings.push(
      `KAKS toplam inşaat hakkı (${Math.round(kaksNorm * area)} m²) parsel alanına göre aşırı yüksek — değerleri kontrol edin.`,
    );
  }

  // Description should mention zoning-related info if zoning is set.
  if (l.zoning_status && l.description && l.description.trim().length >= 20) {
    const descLower = l.description.toLocaleLowerCase('tr-TR');
    const zoningWords = ['imar', 'kaks', 'taks', 'emsal', 'gabari', 'kat', 'yapı', 'parsel'];
    if (!zoningWords.some((w) => descLower.includes(w))) {
      warnings.push('Açıklama, imar durumuna referans içermiyor');
    }
  }

  // ── Cross-field consistency checks ──

  // 1. Distance mismatch: description claims "denize X km" but GPS computes differently.
  if (hasValidCoordinates(l.latitude, l.longitude) && l.description) {
    const descSeaMatch = l.description.match(/denize?\s+(\d+(?:[.,]\d+)?)\s*km/i);
    if (descSeaMatch) {
      const descKm = parseFloat(descSeaMatch[1].replace(',', '.'));
      // Karasu Plajı reference point
      const seaDist = distanceKm(l.latitude, l.longitude, 41.0958, 30.6933);
      if (Number.isFinite(descKm) && Math.abs(descKm - seaDist) > 5) {
        warnings.push(
          `Mesafe çelişkisi: açıklamada denize ${descKm} km, GPS'ten hesaplanan ≈${seaDist.toFixed(0)} km. Doğrulayın.`,
        );
      }
    }
  }

  // 2. Location mismatch: neighborhood in description doesn't match listing neighborhood.
  if (l.description && l.neighborhood) {
    const descLower = l.description.toLocaleLowerCase('tr-TR');
    const neighLower = l.neighborhood.toLocaleLowerCase('tr-TR');
    // Look for "Mahallesi" or "Mah." in description that doesn't match the listing neighborhood
    const mahMatch = descLower.match(/([a-zçğıöşü]+)\s*mah(?:allesi|\.)/i);
    if (mahMatch) {
      const descMah = mahMatch[1].trim();
      const neighClean = neighLower.replace(/mahallesi|mah\./g, '').trim();
      if (descMah !== neighClean && descMah.length > 2) {
        warnings.push(
          `Konum çelişkisi: açıklamada "${mahMatch[0]}" geçiyor, ilan mahallesi "${l.neighborhood}". Doğrulayın.`,
        );
      }
    }
  }

  // 3. Ruhsat/proje claim without verified zoning — flag as unverified claim.
  if (l.description) {
    const descLower = l.description.toLocaleLowerCase('tr-TR');
    const ruhsatClaim = /ruhsat|proje\s+hazır|hemen\s+inşaata|inşaat\s+ruhsatı/i.test(descLower);
    if (ruhsatClaim && !l.is_verified) {
      warnings.push(
        'Açıklamada "ruhsat/proje hazır" iddiası var ancak ilan doğrulanmamış. Bu iddia kesin bilgi gibi gösterilmesin.',
      );
    }
  }

  // 4. ROI mismatch: title claims a different ROI than the stored estimated_roi_percentage.
  if (l.estimated_roi_percentage != null && l.title) {
    const titleRoiMatch = l.title.match(/%(\d+(?:[.,]\d+)?)\s*(?:getiri|roi)/i);
    if (titleRoiMatch) {
      const titleRoi = parseFloat(titleRoiMatch[1].replace(',', '.'));
      const storedRoi = Number(l.estimated_roi_percentage);
      if (Number.isFinite(titleRoi) && Number.isFinite(storedRoi) && Math.abs(titleRoi - storedRoi) > 1) {
        warnings.push(
          `Getiri çelişkisi: başlıkta %${titleRoi}, kayıtlı ROI %${storedRoi}. Tek kaynaktan beslendiğinden emin olun.`,
        );
      }
    }
  }

  // Score: start at 100, each issue -10 (min 0), each warning -3
  const score = Math.max(
    0,
    Math.min(100, 100 - issues.length * 10 - warnings.length * 3),
  );

  return { score, issues, warnings };
}

export function healthColor(score: number): 'emerald' | 'amber' | 'red' {
  if (score >= 80) return 'emerald';
  if (score >= 50) return 'amber';
  return 'red';
}
