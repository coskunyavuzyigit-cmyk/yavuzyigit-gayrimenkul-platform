import { useMemo } from 'react';
import { Search, SlidersHorizontal, MapPin, Layers, Tag } from 'lucide-react';
import { DISTRICTS } from '@/lib/format';
import type { Listing } from '@/lib/supabase';

export interface Filters {
  district: string;
  zoning: string;
  priceMin: number;
  priceMax: number;
}

export const defaultFilters: Filters = {
  district: '',
  zoning: '',
  priceMin: 0,
  priceMax: 0,
};

interface FilterBarProps {
  filters: Filters;
  onChange: (f: Filters) => void;
  listings: Listing[];
  onReset?: () => void;
}

const PRICE_BANDS = [
  { label: 'Tümü', min: 0, max: 0 },
  { label: '< 10M ₺', min: 0, max: 10_000_000 },
  { label: '10M – 25M ₺', min: 10_000_000, max: 25_000_000 },
  { label: '25M – 50M ₺', min: 25_000_000, max: 50_000_000 },
  { label: '50M ₺ ve üzeri', min: 50_000_000, max: 0 },
];

export default function FilterBar({ filters, onChange, listings, onReset }: FilterBarProps) {
  const zoningOptions = useMemo(() => {
    const fromListings = listings.map((l) => l.zoning_status?.trim()).filter((z): z is string => Boolean(z));
    return Array.from(new Set(fromListings));
  }, [listings]);

  return (
    <div className="glass-card flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:gap-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-amber-400 sm:pr-2">
        <SlidersHorizontal className="h-4 w-4" />
        Filtrele
      </div>

      <Field label="İlçe" icon={<MapPin className="h-3.5 w-3.5" />}>
        <select
          className="input-field !py-2"
          value={filters.district}
          onChange={(e) => onChange({ ...filters, district: e.target.value })}
        >
          <option value="">Tüm İlçeler</option>
          {DISTRICTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </Field>

      <Field label="İmar Durumu" icon={<Layers className="h-3.5 w-3.5" />}>
        <select
          className="input-field !py-2"
          value={filters.zoning}
          onChange={(e) => onChange({ ...filters, zoning: e.target.value })}
        >
          <option value="">Tüm İmar Tipleri</option>
          {zoningOptions.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Fiyat Aralığı" icon={<Tag className="h-3.5 w-3.5" />}>
        <select
          className="input-field !py-2"
          value={
            PRICE_BANDS.find(
              (b) => b.min === filters.priceMin && b.max === filters.priceMax,
            )?.label ?? 'Tümü'
          }
          onChange={(e) => {
            const band = PRICE_BANDS.find((b) => b.label === e.target.value) ?? PRICE_BANDS[0];
            onChange({ ...filters, priceMin: band.min, priceMax: band.max });
          }}
        >
          {PRICE_BANDS.map((b) => (
            <option key={b.label} value={b.label}>
              {b.label}
            </option>
          ))}
        </select>
      </Field>

      <button
        onClick={() => { onChange(defaultFilters); onReset?.(); }}
        className="btn-ghost !py-2 sm:ml-auto"
      >
        <Search className="h-4 w-4" />
        Sıfırla
      </button>
    </div>
  );
}

function Field({
  label,
  icon,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-1 flex-col gap-1">
      <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        <span className="text-amber-500">{icon}</span>
        {label}
      </span>
      {children}
    </label>
  );
}
