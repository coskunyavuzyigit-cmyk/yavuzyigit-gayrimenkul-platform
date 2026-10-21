import { useMemo, useState } from 'react';
import { Calculator, TrendingUp, Wallet, Building2 } from 'lucide-react';
import { formatTRY, roiPercentage } from '@/lib/format';

interface RoiCalculatorProps {
  defaultPrice?: number;
  compact?: boolean;
}

// Budget & ROI calculator for Sakarya land investment estimation.
export default function RoiCalculator({ defaultPrice = 10000000, compact = false }: RoiCalculatorProps) {
  const safeDefaultPrice = Number.isFinite(defaultPrice) && defaultPrice > 0 ? defaultPrice : 1_000_000;
  const [purchase, setPurchase] = useState(safeDefaultPrice);
  const [construction, setConstruction] = useState(Math.round(safeDefaultPrice * 0.45 / 50_000) * 50_000);
  const [saleTarget, setSaleTarget] = useState(Math.max(safeDefaultPrice, Math.round(safeDefaultPrice * 1.7 / 50_000) * 50_000));

  const { totalCost, netProfit, roi } = useMemo(() => {
    const safePurchase = Math.max(0, Number.isFinite(purchase) ? purchase : 0);
    const safeConstruction = Math.max(0, Number.isFinite(construction) ? construction : 0);
    const safeSaleTarget = Math.max(0, Number.isFinite(saleTarget) ? saleTarget : 0);
    const cost = safePurchase + safeConstruction;
    const profit = safeSaleTarget - cost;
    return { totalCost: cost, netProfit: profit, roi: roiPercentage(profit, cost) };
  }, [purchase, construction, saleTarget]);

  // Slider ranges scale with the listing price so the initial values always
  // fall within range and a single keyboard step moves by a small increment.
  const purchaseMax = Math.max(safeDefaultPrice * 10, 50_000_000);
  const constructionMax = Math.max(safeDefaultPrice * 5, 20_000_000);
  const saleMax = Math.max(safeDefaultPrice * 15, 100_000_000);

  return (
    <div className={`glass-card p-6 ${compact ? '' : 'p-7'}`}>
      <div className="mb-4 flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
          <Calculator className="h-5 w-5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-white">Bütçe & ROI Hesaplayıcı</h3>
          <p className="text-xs text-slate-400">Sakarya arsa yatırım tahmini</p>
        </div>
      </div>

      <div className="space-y-5">
        <SliderField
          icon={<Wallet className="h-4 w-4" />}
          label="Arsa Alış Fiyatı"
          value={purchase}
          min={Math.min(safeDefaultPrice * 0.2, 100_000)}
          max={purchaseMax}
          step={50_000}
          onChange={setPurchase}
        />
        <SliderField
          icon={<Building2 className="h-4 w-4" />}
          label="İnşaat / Geliştirme Maliyeti"
          value={construction}
          min={0}
          max={constructionMax}
          step={50_000}
          onChange={setConstruction}
        />
        <SliderField
          icon={<TrendingUp className="h-4 w-4" />}
          label="Hedef Satış Cirosu"
          value={saleTarget}
          min={Math.min(safeDefaultPrice * 0.5, 100_000)}
          max={saleMax}
          step={50_000}
          onChange={setSaleTarget}
        />
      </div>

      <div className="mt-6 grid grid-cols-3 gap-3">
        <Result label="Toplam Maliyet" value={formatTRY(totalCost)} tone="neutral" />
        <Result label="Net Kâr (tahmini)" value={formatTRY(netProfit)} tone={netProfit >= 0 ? 'success' : 'error'} />
        <Result label="ROI (tahmini)" value={`%${roi.toFixed(1)}`} tone={roi >= 0 ? 'success' : 'error'} highlight />
      </div>
      <p className="mt-3 text-center text-[11px] text-slate-500">
        Hesaplama tahminidir; resmi ekspertiz veya garanti değildir.
      </p>
    </div>
  );
}

function SliderField({
  icon,
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-slate-300">
          <span className="text-amber-500">{icon}</span>
          {label}
        </span>
        <span className="font-semibold text-white">{formatTRY(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-700 accent-amber-500"
      />
    </div>
  );
}

function Result({
  label,
  value,
  tone,
  highlight,
}: {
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
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-sm font-extrabold ${color}`}>{value}</div>
    </div>
  );
}
