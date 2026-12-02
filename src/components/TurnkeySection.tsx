import { optimizedImage } from '@/lib/img';
import { useMemo } from 'react';
import { MapPinned, PencilRuler, FileCheck2, HardHat, KeyRound, ArrowRight, Calculator, Sparkles } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, formatNumber, whatsappUrl } from '@/lib/format';
import { navigate, listingKey } from '@/lib/router';
import { BRAND_NAME } from '@/lib/brand';

// Karasu Mertyapı's core offer: a permit-ready plot + the house built on it,
// as one package price. Shown high on the homepage.

const STEPS = [
  { icon: MapPinned, title: 'Arsanızı seçin', text: 'Ruhsatı hazır, imarlı arsalar arasından size uygun olanı birlikte belirleyelim.' },
  { icon: PencilRuler, title: 'Ev modelini seçin', text: 'Hazır projelerimizden seçin ya da ihtiyacınıza göre birlikte çizelim.' },
  { icon: FileCheck2, title: 'Arsa peşin, sözleşme', text: 'Arsa bedeli peşin ödenir; ev için paket fiyat sözleşmede baştan net.' },
  { icon: HardHat, title: 'Önce iş, sonra ödeme', text: 'İnşaat 6 eşit aşamaya bölünür; her aşama bitince bir taksit ödenir (hakediş usulü).' },
  { icon: KeyRound, title: '6 ayda anahtar teslim', text: 'Eviniz 6 ayda oturuma hazır şekilde teslim edilir.' },
];

const text = (l: Listing) =>
  [l.title, l.description, l.zoning_status, ...(l.badges ?? [])].join(' ').toLocaleLowerCase('tr');

/** Plots ready to build on: mention a permit / project, or already "arsa + ev". */
export function isBuildReady(l: Listing): boolean {
  if (l.category === 'ev') return false;
  return l.category === 'arsa-ev' || /ruhsat|proje(si)?\s*(hazır|onaylı)|inşaata\s*(hazır|uygun|başla)/.test(text(l));
}

export default function TurnkeySection({
  listings,
  whatsappPhone,
  onShowCalculator,
}: {
  listings: Listing[];
  whatsappPhone?: string;
  onShowCalculator: () => void;
}) {
  const ready = useMemo(() => listings.filter(isBuildReady), [listings]);
  const picks = useMemo(
    () => [...ready].sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || (a.price || 9e15) - (b.price || 9e15)).slice(0, 3),
    [ready],
  );
  const waHref = whatsappUrl(
    'Merhaba, "önce iş sonra ödeme" anahtar teslim ev kampanyası hakkında bilgi almak istiyorum (arsa peşin, ev 6 taksit). Düşündüğüm bölge ve bütçe:',
    whatsappPhone,
  );

  return (
    <section id="anahtar-teslim" className="mx-auto max-w-7xl scroll-mt-16 px-4 pb-4 pt-2 sm:px-6 lg:px-8">
      <div className="relative overflow-hidden rounded-3xl border border-amber-400/25 bg-gradient-to-br from-amber-500/[0.14] via-slate-900 to-slate-950 p-5 sm:p-8">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl" />

        <div className="relative grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:gap-10">
          {/* pitch */}
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-950">
              <Sparkles className="h-3.5 w-3.5" /> Anahtar Teslim
            </span>
            <h2 className="mt-3 text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl">
              Önce iş, <span className="text-gradient-gold">sonra ödeme.</span>
            </h2>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-300 sm:text-base">
              Ruhsatı hazır arsanızı seçin, evinizi {BRAND_NAME} yapsın. Arsa peşin, ev 6 taksit;
              her iş aşaması bitince ödersiniz. 6 ayda anahtarınızı alın.
            </p>

            {/* the offer at a glance */}
            <dl className="mt-4 grid max-w-lg grid-cols-3 gap-2">
              {[
                { k: 'Arsa', v: 'Peşin' },
                { k: 'Ev', v: '6 taksit' },
                { k: 'Teslim', v: '6 ayda' },
              ].map((x) => (
                <div key={x.k} className="rounded-2xl border border-amber-400/25 bg-slate-950/50 px-3 py-2.5 text-center">
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{x.k}</dt>
                  <dd className="mt-0.5 text-base font-extrabold text-amber-300 sm:text-lg">{x.v}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-5 flex flex-wrap gap-2">
              <a href={waHref} target="_blank" rel="noreferrer" className="btn-primary !py-2.5 !text-sm">
                Projemi konuşalım <ArrowRight className="h-4 w-4" />
              </a>
              <button onClick={onShowCalculator} className="btn-ghost !py-2.5 !text-sm">
                <Calculator className="h-4 w-4" /> Maliyeti hesapla
              </button>
            </div>

            {ready.length > 0 && (
              <p className="mt-4 text-xs text-slate-400">
                Şu an <span className="font-bold text-amber-300">{ready.length}</span> arsa inşaata hazır.
              </p>
            )}
          </div>

          {/* steps */}
          <ol className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-3 rounded-2xl border border-white/[0.06] bg-slate-950/40 p-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-400/15 text-amber-300">
                  <s.icon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white">
                    <span className="mr-1.5 text-amber-400/70">{i + 1}.</span>{s.title}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        {/* permit-ready plots */}
        {picks.length > 0 && (
          <div className="relative mt-6 border-t border-white/[0.06] pt-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">İnşaata hazır arsalar</h3>
              <span className="text-[11px] text-slate-500">Bu arsalara evinizi yapabiliriz</span>
            </div>
            <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:grid sm:grid-cols-3 sm:overflow-visible">
              {picks.map((l) => (
                <button
                  key={l.id}
                  onClick={() => navigate({ name: 'listing', id: listingKey(l) })}
                  className="group flex w-64 shrink-0 snap-start gap-3 rounded-2xl border border-white/[0.07] bg-slate-950/50 p-2 text-left transition hover:border-amber-400/40 sm:w-auto"
                >
                  <span className="h-20 w-[60px] shrink-0 overflow-hidden rounded-xl bg-slate-800">
                    {l.cover_image && <img src={optimizedImage(l.cover_image, 640)} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />}
                  </span>
                  <span className="min-w-0 py-0.5">
                    <span className="block truncate text-xs text-slate-400">{[l.district, l.neighborhood].filter(Boolean).join(' · ')}</span>
                    <span className="mt-0.5 block text-sm font-bold text-white">{l.price > 0 ? formatTRY(l.price) : 'Fiyat sorunuz'}</span>
                    <span className="block text-[11px] text-slate-400">{l.area_m2 > 0 ? `${formatNumber(l.area_m2)} m² arsa` : ''}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
