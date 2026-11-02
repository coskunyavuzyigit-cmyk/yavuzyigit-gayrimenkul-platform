import { useMemo, useState } from 'react';
import { Calculator, TrendingUp, Wallet, Building2, Ruler, Hammer } from 'lucide-react';
import { formatTRY, roiPercentage } from '@/lib/format';

interface RoiCalculatorProps {
  defaultPrice?: number;
  compact?: boolean;
}

// Yapı alanı hesapta en fazla 250 m² ile sınırlıdır.
const MAX_AREA_M2 = 250;
const MIN_AREA_M2 = 50;
const DEFAULT_AREA_M2 = 120;

// Temsili inşaat birim maliyeti (TL/m²) — standart segment.
const DEFAULT_UNIT_COST = 19_000;
const MIN_UNIT_COST = 12_000;
const MAX_UNIT_COST = 35_000;

const roundTo = (n: number, step: number) => Math.round(n / step) * step;

// Bütçe & ROI hesaplayıcı: Sakarya arsa + ev yatırım tahmini.
// İnşaat maliyeti = yapı alanı (m², en fazla 250) × birim maliyet (TL/m²).
export default function RoiCalculator({ defaultPrice = 10000000, compact = false }: RoiCalculatorProps) {
  const safeDefaultPrice = Number.isFinite(defaultPrice) && defaultPrice > 0 ? defaultPrice : 1_000_000;
  const [purchase, setPurchase] = useState(safeDefaultPrice);
  const [areaM2, setAreaM2] = useState(DEFAULT_AREA_M2);
  const [unitCost, setUnitCost] = useState(DEFAULT_UNIT_COST);
  const [saleTarget, setSaleTarget] = useState(() =>
    Math.max(
      safeDefaultPrice,
      roundTo((safeDefaultPrice + DEFAULT_AREA_M2 * DEFAULT_UNIT_COST) * 1.25, 50_000),
    ),
  );

  const { construction, totalCost, netProfit, roi } = useMemo(() => {
    const safePurchase = Math.max(0, Number.isFinite(purchase) ? purchase : 0);
    const safeArea = Math.min(MAX_AREA_M2, Math.max(0, Number.isFinite(areaM2) ? areaM2 : 0));
    const safeUnit = Math.max(0, Number.isFinite(unitCost) ? unitCost : 0);
    const safeSaleTarget = Math.max(0, Number.isFinite(saleTarget) ? saleTarget : 0);
    const build = safeArea * safeUnit;
    const cost = safePurchase + build;
    const profit = safeSaleTarget - cost;
    return { construction: build, totalCost: cost, netProfit: profit, roi: roiPercentage(profit, cost) };
  }, [purchase, areaM2, unitCost, saleTarget]);

  // Kaydırıcı aralıkları ilan fiyatına göre ölçeklenir; başlangıç değerleri hep aralığın içinde kalır.
  const purchaseMax = Math.max(safeDefaultPrice * 3, 10_000_000);
  const saleMax = Math.max(safeDefaultPrice * 4, 30_000_000, saleTarget);

  return (
    <div className={`glass-card p-6 ${compact ? '' : 'p-7'}`}>
      <div className="mb-4 flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
          <Calculator className="h-5 w-5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-white">Bütçe & ROI Hesaplayıcı</h3>
          <p className="text-xs text-slate-400">Sakarya arsa + ev yatırım tahmini (en fazla {MAX_AREA_M2} m²)</p>
        </div>
      </div>

      <div className="space-y-5">
        <SliderField
          icon={<Wallet className="h-4 w-4" />}
          label="Arsa Alış Fiyatı"
          display={formatTRY(purchase)}
          value={purchase}
          min={Math.min(safeDefaultPrice * 0.2, 100_000)}
          max={purchaseMax}
          step={50_000}
          onChange={setPurchase}
        />
        <SliderField
          icon={<Ruler className="h-4 w-4" />}
          label="Yapı Alanı"
          display={`${areaM2} m²`}
          value={areaM2}
          min={MIN_AREA_M2}
          max={MAX_AREA_M2}
          step={5}
          onChange={(v) => setAreaM2(Math.min(MAX_AREA_M2, v))}
          hint={`En fazla ${MAX_AREA_M2} m² ile hesaplanır`}
        />
        <SliderField
          icon={<Hammer className="h-4 w-4" />}
          label="İnşaat Birim Maliyeti"
          display={`${formatTRY(unitCost)}/m²`}
          value={unitCost}
          min={MIN_UNIT_COST}
          max={MAX_UNIT_COST}
          step={500}
          onChange={setUnitCost}
          hint={`İnşaat maliyeti: ${areaM2} m² × ${formatTRY(unitCost)} = ${formatTRY(construction)}`}
        />
        <SliderField
          icon={<TrendingUp className="h-4 w-4" />}
          label="Hedef Satış Cirosu"
          display={formatTRY(saleTarget)}
          value={saleTarget}
          min={Math.min(safeDefaultPrice * 0.5, 100_000)}
          max={saleMax}
          step={50_000}
          onChange={setSaleTarget}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Result
          icon={<Building2 className="h-3.5 w-3.5" />}
          label="Toplam Maliyet"
          value={formatTRY(totalCost)}
          tone="neutral"
        />
        <Result label="Net Kâr (tahmini)" value={formatTRY(netProfit)} tone={netProfit >= 0 ? 'success' : 'error'} />
        <Result label="ROI (tahmini)" value={`%${roi.toFixed(1)}`} tone={roi >= 0 ? 'success' : 'error'} highlight />
      </div>
      <p className="mt-3 text-center text-[11px] text-slate-500">
        Hesaplama tahminidir; resmi ekspertiz veya garanti değildir. Birim maliyet ve satış değeri bölgeye,
        imar durumuna ve malzemeye göre değişir.
      </p>
    </div>
  );
}

function SliderField({
  icon,
  label,
  display,
  value,
  min,
  max,
  step,
  onChange,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  display: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 text-slate-300">
          <span className="text-amber-500">{icon}</span>
          {label}
        </span>
        <span className="whitespace-nowrap font-semibold text-white">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-700 accent-amber-500"
      />
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

function Result({
  icon,
  label,
  value,
  tone,
  highlight,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  tone: 'neutral' | 'success' | 'error';
  highlight?: boolean;
}) {
  const color =
    tone === 'success' ? 'text-emerald-400' : tone === 'error' ? 'text-red-400' : 'text-white';
  return (
    <div
      className={`rounded-xl border p-3 text-center ${
        highlight
          ? tone === 'success'
            ? 'border-emerald-500/40 bg-emerald-500/10'
            : 'border-red-500/40 bg-red-500/10'
          : 'border-slate-800 bg-slate-800/40'
      }`}
    >
      <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </div>
      <div className={`mt-1 break-words text-base font-extrabold sm:text-sm ${color}`}>{value}</div>
    </div>
  );
}
