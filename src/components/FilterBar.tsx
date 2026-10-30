import { useMemo } from 'react';
import { Layers, Tag, Ruler, Home } from 'lucide-react';
import { CATEGORY_LABELS } from '@/lib/mainSource';
import type { Listing } from '@/lib/supabase';

export interface Filters {
  district: string;
  category: string;
  zoning: string;
  priceMin: number;
  priceMax: number;
  areaMin: number;
  areaMax: number;
}

export const defaultFilters: Filters = {
  district: '',
  category: '',
  zoning: '',
  priceMin: 0,
  priceMax: 0,
  areaMin: 0,
  areaMax: 0,
};

// Bands sized for the actual portfolio (mostly 0.5M – 5M ₺ land plots).
// max = 0 means "no upper limit".
export const PRICE_BANDS = [
  { label: 'Tüm fiyatlar', min: 0, max: 0 },
  { label: '1 milyon ₺ altı', min: 0, max: 1_000_000 },
  { label: '1 – 2 milyon ₺', min: 1_000_000, max: 2_000_000 },
  { label: '2 – 5 milyon ₺', min: 2_000_000, max: 5_000_000 },
  { label: '5 – 10 milyon ₺', min: 5_000_000, max: 10_000_000 },
  { label: '10 milyon ₺ üzeri', min: 10_000_000, max: 0 },
];

export const AREA_BANDS = [
  { label: 'Tüm büyüklükler', min: 0, max: 0 },
  { label: '500 m² altı', min: 0, max: 500 },
  { label: '500 – 1.000 m²', min: 500, max: 1_000 },
  { label: '1.000 – 5.000 m²', min: 1_000, max: 5_000 },
  { label: '5.000 m² üzeri', min: 5_000, max: 0 },
];

export function matchesFilters(l: Listing, f: Filters): boolean {
  if (f.district && l.district !== f.district) return false;
  if (f.category && (l.category ?? 'arsa') !== f.category) return false;
  if (f.zoning && (l.zoning_status ?? '').trim() !== f.zoning) return false;
  if (f.priceMin && l.price < f.priceMin) return false;
  if (f.priceMax && l.price >= f.priceMax) return false;
  if (f.areaMin && l.area_m2 < f.areaMin) return false;
  if (f.areaMax && l.area_m2 >= f.areaMax) return false;
  return true;
}

/** Number of active filters besides district (district has its own chips). */
export function extraFilterCount(f: Filters): number {
  return (f.category ? 1 : 0) + (f.zoning ? 1 : 0) + (f.priceMin || f.priceMax ? 1 : 0) + (f.areaMin || f.areaMax ? 1 : 0);
}

export function bandLabel(bands: typeof PRICE_BANDS, min: number, max: number): string | null {
  if (!min && !max) return null;
  return bands.find((b) => b.min === min && b.max === max)?.label ?? null;
}

interface FilterFieldsProps {
  filters: Filters;
  onChange: (f: Filters) => void;
  listings: Listing[];
}

/** İmar / fiyat / alan selects. Laid out by the parent (panel or row). */
export default function FilterFields({ filters, onChange, listings }: FilterFieldsProps) {
  const zoningOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of listings) {
      const z = l.zoning_status?.trim();
      if (z) counts.set(z, (counts.get(z) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [listings]);

  const priceValue = PRICE_BANDS.find((b) => b.min === filters.priceMin && b.max === filters.priceMax)?.label ?? PRICE_BANDS[0].label;
  const areaValue = AREA_BANDS.find((b) => b.min === filters.areaMin && b.max === filters.areaMax)?.label ?? AREA_BANDS[0].label;

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of listings) if (l.category) counts.set(l.category, (counts.get(l.category) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [listings]);

  return (
    <>
      {categoryOptions.length > 1 && (
        <Field label="Tür" icon={<Home className="h-3.5 w-3.5" />}>
          <select
            className="input-field !py-2"
            value={filters.category}
            onChange={(e) => onChange({ ...filters, category: e.target.value })}
          >
            <option value="">Tüm türler</option>
            {categoryOptions.map(([c, n]) => (
              <option key={c} value={c}>{CATEGORY_LABELS[c] ?? c} ({n})</option>
            ))}
          </select>
        </Field>
      )}
      <Field label="İmar" icon={<Layers className="h-3.5 w-3.5" />}>
        <select
          className="input-field !py-2"
          value={filters.zoning}
          onChange={(e) => onChange({ ...filters, zoning: e.target.value })}
        >
          <option value="">Tüm imar tipleri</option>
          {zoningOptions.map(([z, n]) => (
            <option key={z} value={z}>{z} ({n})</option>
          ))}
        </select>
      </Field>

      <Field label="Fiyat" icon={<Tag className="h-3.5 w-3.5" />}>
        <select
          className="input-field !py-2"
          value={priceValue}
          onChange={(e) => {
            const band = PRICE_BANDS.find((b) => b.label === e.target.value) ?? PRICE_BANDS[0];
            onChange({ ...filters, priceMin: band.min, priceMax: band.max });
          }}
        >
          {PRICE_BANDS.map((b) => <option key={b.label} value={b.label}>{b.label}</option>)}
        </select>
      </Field>

      <Field label="Büyüklük" icon={<Ruler className="h-3.5 w-3.5" />}>
        <select
          className="input-field !py-2"
          value={areaValue}
          onChange={(e) => {
            const band = AREA_BANDS.find((b) => b.label === e.target.value) ?? AREA_BANDS[0];
            onChange({ ...filters, areaMin: band.min, areaMax: band.max });
          }}
        >
          {AREA_BANDS.map((b) => <option key={b.label} value={b.label}>{b.label}</option>)}
        </select>
      </Field>
    </>
  );
}

function Field({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        <span className="text-amber-500">{icon}</span>
        {label}
      </span>
      {children}
    </label>
  );
}
