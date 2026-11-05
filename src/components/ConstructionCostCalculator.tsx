import { useMemo, useState } from 'react';
import { Calculator, MessageCircle, Building2, FileText, Wallet, Maximize, Info } from 'lucide-react';
import { formatTRY } from '@/lib/format';

interface ConstructionCostCalculatorProps {
  whatsappPhone?: string;
}

interface BuildingType {
  label: string;
  shortLabel: string;
  baseCostPerM2: number;
}

const BUILDING_TYPES: BuildingType[] = [
  { label: 'Müstakil Villa / Lüks Konut', shortLabel: 'Villa', baseCostPerM2: 24000 },
  { label: 'Standart Konut / Daire', shortLabel: 'Standart Konut', baseCostPerM2: 18000 },
  { label: 'Ticari Depo / Sanayi', shortLabel: 'Ticari Depo', baseCostPerM2: 14000 },
];

const QUALITY_MULTIPLIERS: { label: string; multiplier: number }[] = [
  { label: 'Standart Kalite', multiplier: 1.0 },
  { label: 'Lüks / A+ Kalite', multiplier: 1.3 },
];

const PERMIT_RATE = 0.08;

// Construction cost calculator: estimates build budget for a project on a land parcel,
// including rough+fine construction and permit/architecture fees.
export default function ConstructionCostCalculator({ whatsappPhone = '905326276194' }: ConstructionCostCalculatorProps) {
  const [buildingType, setBuildingType] = useState(0);
  const [areaM2, setAreaM2] = useState(200);
  const [quality, setQuality] = useState(0);

  const { constructionCost, permitCost, totalBudget } = useMemo(() => {
    const base = BUILDING_TYPES[buildingType].baseCostPerM2;
    const mult = QUALITY_MULTIPLIERS[quality].multiplier;
    const construction = base * mult * areaM2;
    const permit = construction * PERMIT_RATE;
    return { constructionCost: construction, permitCost: permit, totalBudget: construction + permit };
  }, [buildingType, areaM2, quality]);

  const waMessage = `Merhaba Coşkun Bey, ${areaM2} m² inşaat alanına uygun arsa portföyleriniz hakkında bilgi almak istiyorum.`;
  const waUrl = `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(waMessage)}`;

  return (
    <div className="glass-card p-7">
      <div className="mb-5 flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
          <Calculator className="h-5 w-5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-white">İnşaat Maliyeti Hesaplayıcı</h3>
          <p className="text-xs text-slate-400">Arsanıza yapmayı düşündüğünüz projenin tahmini yapım ve proje maliyetini hesaplayın.</p>
        </div>
      </div>

      {/* Quick preset buttons */}
      <div className="mb-5 grid grid-cols-3 gap-3">
        {BUILDING_TYPES.map((b, i) => (
          <button
            key={i}
            onClick={() => { setBuildingType(i); setQuality(0); }}
            className={`rounded-xl border p-3 text-left transition-all ${
              buildingType === i
                ? 'border-amber-500/50 bg-amber-500/10'
                : 'border-slate-700 bg-slate-800/40 hover:border-slate-600'
            }`}
          >
            <div className="flex items-center gap-2">
              <Building2 className={`h-4 w-4 ${buildingType === i ? 'text-amber-400' : 'text-slate-400'}`} />
              <span className={`text-sm font-semibold ${buildingType === i ? 'text-amber-300' : 'text-slate-300'}`}>
                {b.shortLabel}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Baz: {formatTRY(b.baseCostPerM2)}/m²
            </div>
          </button>
        ))}
      </div>

      <div className="space-y-5">
        {/* Building type dropdown */}
        <div>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
            <Building2 className="h-4 w-4 text-amber-500" />
            Yapı Tipi
          </label>
          <select
            aria-label="Yapı tipi"
            className="input-field mt-2"
            value={buildingType}
            onChange={(e) => { setBuildingType(Number(e.target.value)); setQuality(0); }}
          >
            {BUILDING_TYPES.map((b, i) => (
              <option key={i} value={i}>
                {b.label} (Baz: {formatTRY(b.baseCostPerM2)}/m²)
              </option>
            ))}
          </select>
        </div>

        {/* Area slider */}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-slate-300">
              <span className="text-amber-500"><Maximize className="h-4 w-4" /></span>
              Toplam Kapalı İnşaat Alanı
            </span>
            <span className="font-semibold text-white">{areaM2.toLocaleString('tr-TR')} m²</span>
          </div>
          <input
            type="range"
            aria-label="Toplam kapalı inşaat alanı (m²)"
            min={100}
            max={2000}
            step={10}
            value={areaM2}
            onChange={(e) => setAreaM2(Number(e.target.value))}
            className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-700 accent-amber-500"
          />
          <div className="mt-1 flex justify-between text-[10px] text-slate-500">
            <span>100 m²</span>
            <span>2.000 m²</span>
          </div>
        </div>

        {/* Quality */}
        <div>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
            <FileText className="h-4 w-4 text-amber-500" />
            İnşaat Kalitesi / Sınıfı
          </label>
          <select
            aria-label="İnşaat kalitesi"
            className="input-field mt-2"
            value={quality}
            onChange={(e) => setQuality(Number(e.target.value))}
          >
            {QUALITY_MULTIPLIERS.map((q, i) => (
              <option key={i} value={i}>
                {q.label} ({q.multiplier.toFixed(1)}x)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Prominent result */}
      <div className="mt-6 rounded-2xl border-2 border-amber-500/50 bg-gradient-to-br from-amber-500/15 via-amber-600/10 to-amber-700/5 p-5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-300">
          <Wallet className="h-4 w-4" />
          Tahmini Yapım Bütçesi
        </div>
        <div className="mt-2 text-3xl font-extrabold text-amber-400">{formatTRY(totalBudget)}</div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border border-slate-700/50 bg-slate-900/40 px-3 py-2">
            <div className="text-slate-500">İnşaat Maliyeti</div>
            <div className="mt-0.5 font-bold text-white">{formatTRY(constructionCost)}</div>
          </div>
          <div className="rounded-lg border border-slate-700/50 bg-slate-900/40 px-3 py-2">
            <div className="text-slate-500">Ruhsat & Mimar (~%8)</div>
            <div className="mt-0.5 font-bold text-white">{formatTRY(permitCost)}</div>
          </div>
        </div>
      </div>

      {/* Simulation disclaimer */}
      <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-700/50 bg-slate-800/30 px-3 py-2 text-[11px] text-slate-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
        <span>
          <strong className="text-slate-300">Tahmini simülasyon.</strong> Maliyet tahminleri {new Date().getFullYear()} yılı bölgesel ortalama birim fiyatlarına dayanmaktadır ve nihai teklif yerine geçmez. Gerçekleşecek maliyet arsa konumu, zemin etüdü, malzeme seçimi ve piyasa koşullarına göre değişir.
        </span>
      </div>

      {/* CTA */}
      <a
        href={waUrl}
        target="_blank"
        rel="noreferrer"
        className="btn-whatsapp mt-5 w-full justify-center"
      >
        <MessageCircle className="h-4 w-4" />
        Bu Proje İçin Uygun Arsa Önerisi Al (WhatsApp)
      </a>
    </div>
  );
}
