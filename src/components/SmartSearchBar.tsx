import { useMemo, useState, useRef, useEffect } from 'react';
import { Sparkles, Search, X, ArrowRight, MapPin, Waves, Building2, Wallet, Loader2 } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, formatM2 } from '@/lib/format';
import { parseQuery, scoreListings, explainQuery, type ParsedQuery, type ScoredListing } from '@/lib/smartSearch';
import { navigate, listingKey } from '@/lib/router';

interface SmartSearchBarProps {
  listings: Listing[];
  onResults?: (results: ScoredListing[] | null) => void;
  resetKey?: number;
}

const SUGGESTIONS = [
  '2 milyon bütçem var, denize yakın ev yapılabilecek arsa',
  'Karasu turizm imarlı, plaja yakın arsa',
  'Konut imarlı, 2 kat villa izni olan arsa',
  '10 milyonun altında, merkeze yakın ticari arsa',
  '500 m² ve üzeri, denize yürüme mesafesinde arsa',
];

export default function SmartSearchBar({ listings, onResults, resetKey = 0 }: SmartSearchBarProps) {
  const [query, setQuery] = useState('');
  const [parsed, setParsed] = useState<ParsedQuery | null>(null);
  const [results, setResults] = useState<ScoredListing[] | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runSearch = (text: string) => {
    if (!text.trim()) {
      setParsed(null);
      setResults(null);
      onResults?.(null);
      return;
    }
    const p = parseQuery(text);
    setParsed(p);
    const scored = scoreListings(p, listings);
    setResults(scored);
    onResults?.(scored);
  };

  useEffect(() => {
    setQuery('');
    setParsed(null);
    setResults(null);
    onResults?.(null);
  }, [resetKey]);

  // Debounced live search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => runSearch(query), 250);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, listings]);

  const explanation = parsed ? explainQuery(parsed) : '';
  const hasResults = results && results.length > 0;
  const noResults = results && results.length === 0 && query.trim().length > 3;

  const clearSearch = () => {
    setQuery('');
    setParsed(null);
    setResults(null);
    onResults?.(null);
    inputRef.current?.focus();
  };

  return (
    <div className="relative w-full">
      {/* Search input */}
      <div className={`glass-card flex items-center gap-3 p-2 transition-all ${focused ? 'ring-2 ring-amber-500/40' : ''}`}>
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-500/20 to-amber-600/10 text-amber-400">
          <Sparkles className="h-5 w-5" />
        </div>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => { setFocused(true); setShowSuggestions(true); }}
          onBlur={() => { setFocused(false); setTimeout(() => setShowSuggestions(false), 200); }}
          placeholder="Aradığınız arsayı kendi kelimelerinizle yazın…"
          aria-label="Portföyde ilan ara"
          className="flex-1 bg-transparent py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none sm:text-base"
        />
        {query && (
          <button onClick={clearSearch} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        )}
        {query.trim() && (
          <button
            onClick={() => runSearch(query)}
            className="btn-primary !py-2 !px-4 !text-xs"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ara</span>
          </button>
        )}
      </div>

      {/* Explanation chips */}
      {parsed && query.trim() && (
        <div className="mt-2 flex flex-wrap items-center gap-2 px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Anladım:</span>
          {explanation.split(' • ').map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300"
            >
              {chipIcon(chip)}
              {chip}
            </span>
          ))}
        </div>
      )}

      {/* Suggestions */}
      {showSuggestions && !query && (
        <div className="absolute left-0 right-0 top-full z-20 mt-2 glass-card overflow-hidden p-3">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <Sparkles className="h-3 w-3 text-amber-400" />
            Örnek aramalar
          </div>
          <div className="space-y-1.5">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onMouseDown={(e) => { e.preventDefault(); setQuery(s); inputRef.current?.focus(); }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-300 transition-colors hover:bg-slate-800/60 hover:text-white"
              >
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span className="line-clamp-1">{s}</span>
                <ArrowRight className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-600" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results dropdown */}
      {hasResults && (
        <div className="absolute left-0 right-0 top-full z-20 mt-2 glass-card max-h-[70vh] overflow-y-auto p-3">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">
              {results.length} uygun arsa bulundu
            </span>
            <span className="text-[10px] text-slate-500">En yüksek uyum ilk sırada</span>
          </div>
          <div className="space-y-2">
            {results.slice(0, 8).map((r, i) => (
              <ResultRow key={r.listing.id} rank={i + 1} scored={r} />
            ))}
          </div>
          {results.length > 8 && (
            <div className="mt-3 text-center text-[11px] text-slate-500">
              Tüm sonuçları görmek için portföye göz atın
            </div>
          )}
        </div>
      )}

      {/* No results */}
      {noResults && (
        <div className="absolute left-0 right-0 top-full z-20 mt-2 glass-card p-6 text-center">
          <p className="text-sm text-slate-300">
            Bu kriterlere uygun arsa şu an portföyde yok.
          </p>
          <p className="mt-1 text-xs text-slate-500">
 İsteklerinizi WhatsApp üzerinden iletelim, size özel arşivimizde arayalım.
          </p>
        </div>
      )}
    </div>
  );
}

function ResultRow({ rank, scored }: { rank: number; scored: ScoredListing }) {
  const { listing, score, matchReasons, budgetFit } = scored;
  const scorePercent = Math.min(100, Math.round((score / 100) * 100));

  return (
    <button
      onClick={() => navigate({ name: 'listing', id: listingKey(listing) })}
      className="group flex w-full items-center gap-3 rounded-xl border border-slate-800 bg-slate-800/40 p-3 text-left transition-all hover:border-amber-500/40 hover:bg-slate-800/70"
    >
      {/* Rank badge */}
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-xs font-bold text-amber-400">
        #{rank}
      </div>

      {/* Thumbnail */}
      {listing.cover_image && (
        <div className="hidden h-14 w-20 shrink-0 overflow-hidden rounded-lg sm:block">
          <img src={listing.cover_image} alt={listing.title} className="h-full w-full object-cover" loading="lazy" />
        </div>
      )}

      {/* Info */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h4 className="truncate text-sm font-bold text-white group-hover:text-amber-300">{listing.title}</h4>
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
          <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{listing.district}</span>
          <span>•</span>
          <span>{formatM2(listing.area_m2)}</span>
          <span>•</span>
          <span className={`font-semibold ${budgetFit === 'over' ? 'text-red-400' : 'text-emerald-400'}`}>
            {formatTRY(listing.price)}
          </span>
        </div>
        {/* Match reasons */}
        {matchReasons.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {matchReasons.slice(0, 3).map((r) => (
              <span key={r} className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                {r}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Score bar */}
      <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
        <div className="text-[10px] font-bold text-amber-400">%{scorePercent} uyum</div>
        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-700">
          <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-400" style={{ width: `${scorePercent}%` }} />
        </div>
      </div>
    </button>
  );
}

function chipIcon(chip: string): React.ReactNode {
  const c = chip.toLowerCase();
  if (c.includes('deniz')) return <Waves className="h-3 w-3" />;
  if (c.includes('merkez')) return <MapPin className="h-3 w-3" />;
  if (c.includes('konut') || c.includes('ticari') || c.includes('turizm') || c.includes('sanayi') || c.includes('tarım') || c.includes('yapılabilir')) return <Building2 className="h-3 w-3" />;
  if (c.includes('m') || c.includes('₺') || c.includes('kat')) return <Wallet className="h-3 w-3" />;
  return null;
}
