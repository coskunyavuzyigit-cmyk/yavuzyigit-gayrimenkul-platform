import { useEffect, useMemo, useState } from 'react';
import { Scale, X, Trash2 } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, formatM2, formatNumber, pricePerM2 } from '@/lib/format';
import { optimizedImage } from '@/lib/img';
import { navigate, listingKey } from '@/lib/router';
import { useCompare, toggleCompare, clearCompare, COMPARE_MAX } from '@/lib/shortlist';
import { seaDistanceShort, listingSpecs } from '@/lib/listingSpecs';

// Karşılaştırma: en fazla 3 ilan. Altta beliren şerit + tablo. Her satırda yalnız kayıtlı
// değerler karşılaştırılır; en az iki ilanda değer varsa ve hepsi aynı değilse en iyisi yeşil.

type Better = 'low' | 'high' | null;
type Row = { label: string; better: Better; value: (l: Listing) => number | null; show: (l: Listing) => string };

const INFRA_SPECS = ['power', 'water', 'road'];
const infraLabels = (l: Listing) => listingSpecs(l).filter((x) => INFRA_SPECS.includes(x.key)).map((x) => x.label);

function seaMeters(l: Listing): number | null {
  const m = (l.sea_distance ?? '').toLocaleLowerCase('tr').match(/(\d+(?:[.,]\d+)?)\s*(km|kilometre|metre|mt|m)\b/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return m[2] === 'km' || m[2] === 'kilometre' ? n * 1000 : n;
}

const num = (v: number | null | undefined) => (v != null && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

const ROWS: Row[] = [
  { label: 'İlan fiyatı', better: 'low', value: (l) => num(l.price), show: (l) => (l.price > 0 ? formatTRY(l.price) : 'Fiyat sorunuz') },
  { label: 'Alan', better: 'high', value: (l) => num(l.area_m2), show: (l) => (l.area_m2 > 0 ? formatM2(l.area_m2) : '—') },
  {
    label: 'm² fiyatı', better: 'low',
    value: (l) => num(pricePerM2(l.price, l.area_m2)),
    show: (l) => { const v = pricePerM2(l.price, l.area_m2); return v > 0 ? formatTRY(v) : '—'; },
  },
  { label: 'Emsal (KAKS)', better: 'high', value: (l) => num(l.kaks_emsal), show: (l) => (num(l.kaks_emsal) ? formatNumber(l.kaks_emsal, 2) : '—') },
  { label: 'TAKS', better: 'high', value: (l) => num(l.taks), show: (l) => (num(l.taks) ? formatNumber(l.taks, 2) : '—') },
  { label: 'Gabari', better: null, value: () => null, show: (l) => l.gabari || '—' },
  { label: 'Denize mesafe', better: 'low', value: seaMeters, show: (l) => seaDistanceShort(l.sea_distance).replace(/^Denize /, '') || '—' },
  {
    label: 'Altyapı', better: 'high',
    value: (l) => infraLabels(l).length || null,
    show: (l) => infraLabels(l).join(', ') || '—',
  },
  { label: 'Konum', better: null, value: () => null, show: (l) => [l.district, l.neighborhood].filter(Boolean).join(' · ') || '—' },
  { label: 'Ada / Parsel', better: null, value: () => null, show: (l) => (l.ada && l.parsel ? `${l.ada} / ${l.parsel}` : '—') },
];

function bestIndexes(row: Row, items: Listing[]): Set<number> {
  if (!row.better) return new Set();
  const vals = items.map(row.value);
  const present = vals.filter((v): v is number => v != null);
  if (present.length < 2) return new Set();
  const target = row.better === 'low' ? Math.min(...present) : Math.max(...present);
  if (present.every((v) => v === target)) return new Set();
  return new Set(vals.flatMap((v, i) => (v === target ? [i] : [])));
}

export default function CompareTray({ listings }: { listings: Listing[] }) {
  const ids = useCompare();
  const [open, setOpen] = useState(false);
  const items = useMemo(
    () => ids.map((id) => listings.find((l) => l.id === id)).filter((l): l is Listing => !!l),
    [ids, listings],
  );

  useEffect(() => { if (items.length === 0) setOpen(false); }, [items.length]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <>
      <div className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] left-3 right-[4.5rem] z-40 md:bottom-4 md:left-1/2 md:right-auto md:w-[min(640px,calc(100%-2rem))] md:-translate-x-1/2">
        <div className="flex items-center gap-2 rounded-2xl border border-sky-400/40 bg-slate-950/95 p-2 shadow-2xl backdrop-blur-xl">
          <div className="flex min-w-0 flex-1 gap-1.5">
            {items.map((l) => (
              <span key={l.id} className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-800">
                {l.cover_image && <img src={optimizedImage(l.cover_image, 120)} alt="" className="h-full w-full object-cover" />}
                <button
                  type="button"
                  onClick={() => toggleCompare(l.id)}
                  aria-label={`${l.title} karşılaştırmadan çıkar`}
                  className="absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-bl bg-slate-950/80 text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {Array.from({ length: COMPARE_MAX - items.length }).map((_, i) => (
              <span key={i} className="hidden h-11 w-11 shrink-0 rounded-lg border border-dashed border-slate-700 sm:block" aria-hidden />
            ))}
            <span className="ml-1 hidden self-center text-[11px] text-slate-400 sm:block">
              {items.length < 2 ? 'Bir ilan daha seçin' : `${items.length}/${COMPARE_MAX} ilan`}
            </span>
          </div>
          <button type="button" onClick={clearCompare} aria-label="Karşılaştırmayı temizle" className="grid h-10 w-10 place-items-center rounded-xl text-slate-400 hover:text-white">
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={items.length < 2}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-sky-400 px-4 text-sm font-bold text-slate-950 disabled:opacity-50"
          >
            <Scale className="h-4 w-4" /> Karşılaştır ({items.length})
          </button>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="İlan karşılaştırma" onClick={() => setOpen(false)}>
          <div className="max-h-[92vh] w-full max-w-4xl overflow-auto rounded-t-3xl border border-white/10 bg-slate-950 p-4 sm:rounded-3xl sm:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-white">İlanları karşılaştır</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Kapat" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table style={{ minWidth: 96 + items.length * 140 }} className="w-full border-separate border-spacing-0 text-sm">
                <thead>
                  <tr>
                    <th className="w-24" />
                    {items.map((l) => (
                      <th key={l.id} className="px-2 pb-3 text-left align-top font-normal">
                        <button type="button" onClick={() => { setOpen(false); navigate({ name: 'listing', id: listingKey(l) }); }} className="group block text-left">
                          <span className="block aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-800">
                            {l.cover_image && <img src={optimizedImage(l.cover_image, 320)} alt="" className="h-full w-full object-cover" />}
                          </span>
                          <span className="mt-1.5 line-clamp-2 text-xs font-semibold text-slate-200 group-hover:text-amber-300">{l.title}</span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((row) => {
                    const best = bestIndexes(row, items);
                    return (
                      <tr key={row.label}>
                        <th scope="row" className="border-t border-white/[0.06] py-2.5 pr-2 text-left text-xs font-semibold text-slate-400">{row.label}</th>
                        {items.map((l, i) => (
                          <td
                            key={l.id}
                            className={`border-t border-white/[0.06] px-2 py-2.5 tabular-nums ${best.has(i) ? 'font-bold text-emerald-300' : 'text-slate-200'}`}
                          >
                            <span className={best.has(i) ? 'rounded-md bg-emerald-500/15 px-1.5 py-0.5' : ''}>{row.show(l)}</span>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-xs text-slate-400">
              Yeşil: o satırdaki en düşük fiyat ya da en yüksek değer. Fiyatlar ilan fiyatıdır. İmar bilgisini belediyeden teyit edin.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
