import {
  BadgeCheck, BadgePercent, Bath, BedDouble, Building2, CalendarClock, Car, Droplets, FileCheck2,
  Flame, House, Layers, Mountain, MoveHorizontal, Route, Ruler, ScrollText, Sofa, Waves, Zap,
  type LucideIcon,
} from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { listingSpecs, type SpecIcon } from '@/lib/listingSpecs';

export const ICONS: Record<SpecIcon, LucideIcon> = {
  rooms: BedDouble,
  bath: Bath,
  area: Ruler,
  floor: Layers,
  age: CalendarClock,
  heat: Flame,
  pool: Waves,
  site: Building2,
  view: Mountain,
  parking: Car,
  furnished: Sofa,
  credit: BadgePercent,
  zoning: FileCheck2,
  permit: BadgeCheck,
  road: Route,
  power: Zap,
  water: Droplets,
  deed: ScrollText,
  sea: Waves,
  flat: MoveHorizontal,
  front: MoveHorizontal,
  house: House,
};

/**
 * Spec chips: amber line icon + short value in small, tight boxes (same set
 * as the main site). `skip` hides keys already shown elsewhere on the card,
 * `max` limits the count and `rows` clips to 1–2 lines so cards stay aligned.
 */
export default function SpecChips({
  listing, max, rows, skip = [], className = '',
}: { listing: Listing; max?: number; rows?: 1 | 2; skip?: string[]; className?: string }) {
  const specs = listingSpecs(listing).filter((x) => !skip.includes(x.key)).slice(0, max);
  if (specs.length === 0) return null;
  const clip = rows === 1 ? 'max-h-[1.625rem] overflow-hidden' : rows === 2 ? 'max-h-[3.375rem] overflow-hidden' : '';
  return (
    <ul aria-label="İlan özellikleri" className={`flex flex-wrap gap-1 ${clip} ${className}`}>
      {specs.map((x) => {
        const Icon = ICONS[x.icon];
        return (
          <li
            key={x.key}
            className="inline-flex h-[1.625rem] items-center gap-1 whitespace-nowrap rounded-md border border-amber-400/25 bg-amber-400/10 px-1.5 text-[12px] font-semibold leading-none text-slate-100"
          >
            <Icon className="h-3.5 w-3.5 shrink-0 text-amber-400" strokeWidth={2.25} aria-hidden />
            {x.label}
          </li>
        );
      })}
    </ul>
  );
}
