// /drone — Uydu görüntüsünü gerçekçi drone fotoğrafına çeviren, telefondan kullanılan sade araç.
// Adımlar: 1 yükle → 2 kırp (Google Earth arayüzü otomatik atılır, oran korunur) → 3 parsel çizgisini ayrı
// katmana al → 4 dönüştür (iyileştirme + drone görünümü, isteğe bağlı yapay zekâ) → 5 önce/sonra + PNG.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, ImageUp, Loader2, Share2, Sparkles, Undo2, Wand2 } from 'lucide-react';
import CropEditor from '@/components/drone/CropEditor';
import BeforeAfter from '@/components/drone/BeforeAfter';
import {
  aiConvert,
  aiStatus,
  canvasBlob,
  drawPolygon,
  drone,
  fileToImg,
  imgToCanvas,
  imgToObjectUrl,
  type Point,
} from '@/lib/drone/client';
import { warpPoint, type Img, type LookOptions, type OverlayStyle, type ParcelColor, type Rect } from '@/lib/drone/imageOps';
import { usePageTitle } from '@/lib/brand';

type Step = 1 | 2 | 3 | 4 | 5;
type AspectKey = 'orig' | '4:3' | '3:2' | '16:9' | '1:1' | 'free';
type ParcelMode = 'auto' | 'pick' | 'draw' | 'none';

const MAX_LONG = 3200; // telefon belleği için çıktı üst sınırı (uzun kenar)

const PRESETS: Record<string, LookOptions & { label: string }> = {
  dogal: { label: 'Doğal', enhance: 0.7, drone: 0.5, warmth: 0, oblique: 0, grain: 0.2 },
  gunesli: { label: 'Güneşli', enhance: 0.75, drone: 0.8, warmth: 0.45, oblique: 0, grain: 0.25 },
  canli: { label: 'Canlı', enhance: 0.9, drone: 1, warmth: 0.15, oblique: 0, grain: 0.2 },
};

const COLORS: { key: string; label: string; mode: OverlayStyle['mode']; rgb: [number, number, number] }[] = [
  { key: 'original', label: 'Orijinal', mode: 'original', rgb: [255, 255, 255] },
  { key: 'white', label: 'Beyaz', mode: 'color', rgb: [255, 255, 255] },
  { key: 'yellow', label: 'Sarı', mode: 'color', rgb: [255, 214, 0] },
  { key: 'red', label: 'Kırmızı', mode: 'color', rgb: [235, 40, 40] },
  { key: 'hidden', label: 'Gizle', mode: 'hidden', rgb: [0, 0, 0] },
];

const KEY_STORE = 'drone-ai-anahtar';
const lsGet = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* özel pencere */ } };

export default function DroneStudioPage() {
  usePageTitle('Drone Fotoğrafı Dönüştürücü');
  useEffect(() => {
    const m = document.createElement('meta');
    m.name = 'robots'; m.content = 'noindex';
    document.head.appendChild(m);
    return () => { m.remove(); };
  }, []);

  const [step, setStep] = useState<Step>(1);
  const [busy, setBusy] = useState<string>('');
  const [err, setErr] = useState('');

  // 1-2: kaynak ve kırpma
  const [srcUrl, setSrcUrl] = useState('');
  const [srcSize, setSrcSize] = useState({ w: 0, h: 0 });
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [aspectKey, setAspectKey] = useState<AspectKey>('orig');
  const [keepSize, setKeepSize] = useState(true);

  // 3: parsel
  const [workUrl, setWorkUrl] = useState('');
  const [workSize, setWorkSize] = useState({ w: 0, h: 0 });
  const [pmode, setPmode] = useState<ParcelMode>('auto');
  const [tol, setTol] = useState(0.5);
  const [mask, setMask] = useState<Uint8Array | null>(null);
  const [pcolor, setPcolor] = useState<ParcelColor | null>(null);
  const [pinfo, setPinfo] = useState('');
  const [poly, setPoly] = useState<Point[]>([]);
  const previewRef = useRef<HTMLCanvasElement>(null);

  // 4: dönüşüm
  const [look, setLook] = useState<LookOptions>(PRESETS.gunesli);
  const [preset, setPreset] = useState('gunesli');
  const [ai, setAi] = useState({ aktif: false, sifreli: false });
  const [useAi, setUseAi] = useState(false);
  const [aiKey, setAiKey] = useState(lsGet(KEY_STORE));

  // 5: sonuç
  const [afterUrl, setAfterUrl] = useState('');
  const [colorKey, setColorKey] = useState('original');
  const [lineW, setLineW] = useState(4);
  const [glow, setGlow] = useState(true);
  const [fill, setFill] = useState(0.12);
  const H = useRef<number[] | null>(null);
  const finalCanvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => { aiStatus().then(setAi); }, []);

  const srcAspect = srcSize.w && srcSize.h ? srcSize.w / srcSize.h : 1;
  const aspect = useMemo<number | null>(() => {
    switch (aspectKey) {
      case 'orig': return srcAspect;
      case '4:3': return 4 / 3;
      case '3:2': return 3 / 2;
      case '16:9': return 16 / 9;
      case '1:1': return 1;
      default: return null;
    }
  }, [aspectKey, srcAspect]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setErr(''); setBusy(label);
    try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(''); }
  };

  const replaceUrl = (setter: (u: string) => void, prev: string, next: string) => {
    if (prev) URL.revokeObjectURL(prev);
    setter(next);
  };

  // ------------------------------------------------ 1) yükle
  const onFile = (f: File | undefined) => {
    if (!f) return;
    run('Görüntü okunuyor…', async () => {
      const img = await fileToImg(f, 4096);
      const size = { w: img.w, h: img.h };
      const url = await imgToObjectUrl(img, 'image/jpeg', 0.85);
      setBusy('Google Earth arayüzü aranıyor…');
      const { rect: r } = await drone.load(img);
      replaceUrl(setSrcUrl, srcUrl, url);
      setSrcSize(size);
      setRect(r);
      setAspectKey('orig');
      setMask(null); setPoly([]); setPinfo(''); setPcolor(null);
      setStep(2);
    });
  };

  // ------------------------------------------------ 2) kırp
  const redoAutoCrop = (key: AspectKey) => {
    setAspectKey(key);
    const a = key === 'orig' ? srcAspect : key === '4:3' ? 4 / 3 : key === '3:2' ? 3 / 2 : key === '16:9' ? 16 / 9 : key === '1:1' ? 1 : null;
    run('Arayüz aranıyor…', async () => setRect((await drone.autoCrop(a)).rect));
  };

  const confirmCrop = () =>
    run('Kırpılıyor…', async () => {
      const minLong = keepSize ? Math.max(srcSize.w, srcSize.h) : 0;
      const { img } = await drone.prepare(rect, MAX_LONG, minLong);
      replaceUrl(setWorkUrl, workUrl, await imgToObjectUrl(img, 'image/jpeg', 0.9));
      setWorkSize({ w: img.w, h: img.h });
      setLineW(Math.max(2, Math.round(Math.max(img.w, img.h) / 450)));
      setPoly([]);
      setStep(3);
      setBusy('Parsel çizgisi aranıyor…');
      await detect('auto', undefined, tol);
    });

  // ------------------------------------------------ 3) parsel
  const detect = async (mode: 'auto' | 'pick' | 'none', at?: Point, t = tol, color: ParcelColor | null = null) => {
    const r = await drone.parcel({ mode, x: at?.x, y: at?.y, tol: t, color });
    setMask(r.mask);
    setPcolor(r.color);
    if (mode === 'none') setPinfo('Parsel katmanı kullanılmayacak.');
    else if (r.found) setPinfo(`Parsel çizgisi ayrı katmana alındı (${(r.pixels ?? 0).toLocaleString('tr-TR')} piksel). Görüntüden silindi, sonunda tekrar bindirilecek.`);
    else setPinfo(mode === 'auto' ? 'Belirgin renkli bir parsel çizgisi bulunamadı. "Renge dokun" ya da "Elle çiz" deneyin.' : 'Bu renkte çizgi bulunamadı, toleransı artırın ya da çizginin tam üstüne dokunun.');
  };

  const changeParcelMode = (m: ParcelMode) => {
    setPmode(m);
    if (m === 'auto') run('Parsel çizgisi aranıyor…', () => detect('auto'));
    else if (m === 'none') { setPoly([]); run('…', () => detect('none')); }
    else if (m === 'draw') { run('…', () => detect('none')); setPinfo('Parsel köşelerine sırayla dokunun.'); }
    else setPinfo('Görüntüde parsel çizgisinin üstüne dokunun.');
  };

  // önizleme tuvali: çalışma görüntüsü + maske (macenta) + çokgen
  useEffect(() => {
    const c = previewRef.current;
    if (!c || !workUrl || step !== 3) return;
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 1400 / Math.max(workSize.w, workSize.h));
      c.width = Math.round(workSize.w * k); c.height = Math.round(workSize.h * k);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(im, 0, 0, c.width, c.height);
      if (mask) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, 0, c.width, c.height);
        const mc = document.createElement('canvas');
        mc.width = workSize.w; mc.height = workSize.h;
        const id = new ImageData(workSize.w, workSize.h);
        for (let i = 0; i < mask.length; i++) if (mask[i]) { id.data[i * 4] = 255; id.data[i * 4 + 1] = 0; id.data[i * 4 + 2] = 220; id.data[i * 4 + 3] = 255; }
        mc.getContext('2d')!.putImageData(id, 0, 0);
        // ince çizgi küçültmede kaybolmasın
        for (let j = 0; j < 2; j++) ctx.drawImage(mc, 0, 0, c.width, c.height);
      }
      if (poly.length) {
        const sp = poly.map((p) => ({ x: p.x * k, y: p.y * k }));
        drawPolygon(c, sp, { mode: 'color', color: [255, 0, 220], width: 3, glow: true, fill: 0.15 });
        ctx.fillStyle = '#fff';
        sp.forEach((p) => { ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill(); });
      }
    };
    im.src = workUrl;
  }, [workUrl, workSize, mask, poly, step]);

  const onPreviewTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const p = { x: ((e.clientX - b.left) / b.width) * workSize.w, y: ((e.clientY - b.top) / b.height) * workSize.h };
    if (pmode === 'draw') setPoly((s) => [...s, p]);
    else if (pmode === 'pick') run('Çizgi ayıklanıyor…', () => detect('pick', p));
  };

  // ------------------------------------------------ 4-5) dönüştür ve bindir
  const style = (): OverlayStyle => {
    const c = COLORS.find((x) => x.key === colorKey)!;
    return { mode: c.mode, color: c.rgb, width: lineW, glow, fill };
  };

  const showResult = async (img: Img) => {
    const c = imgToCanvas(img, finalCanvas.current ?? undefined);
    finalCanvas.current = c;
    if (poly.length > 1) {
      const pts = H.current ? poly.map((p) => { const [x, y] = warpPoint(H.current!, p.x, p.y); return { x, y }; }) : poly;
      const st = style();
      drawPolygon(c, pts, st.mode === 'original' ? { ...st, mode: 'color', color: [255, 255, 255] } : st);
    }
    replaceUrl(setAfterUrl, afterUrl, URL.createObjectURL(await canvasBlob(c, 'image/jpeg', 0.9)));
  };

  const convert = () =>
    run('Dönüştürülüyor…', async () => {
      if (useAi) {
        if (ai.sifreli && aiKey) lsSet(KEY_STORE, aiKey);
        setBusy('Yapay zekâya hazırlanıyor…');
        const { img } = await drone.aiInput(1440);
        const out = await aiConvert(img, aiKey, setBusy);
        await drone.aiResult(out);
      } else {
        await drone.aiResult(null);
      }
      setBusy('Drone görünümü uygulanıyor…');
      const r = await drone.render(look, style());
      H.current = r.H;
      await showResult(r.img);
      setStep(5);
    });

  // stil değişince yeniden bindir (dönüşümü tekrar etmeden)
  const firstOverlay = useRef(true);
  useEffect(() => {
    if (step !== 5) { firstOverlay.current = true; return; }
    if (firstOverlay.current) { firstOverlay.current = false; return; }
    const t = setTimeout(() => {
      run('Parsel bindiriliyor…', async () => showResult((await drone.overlay(style())).img));
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorKey, lineW, glow, fill]);

  const pngBlob = async () => {
    if (!finalCanvas.current) throw new Error('Sonuç yok');
    return canvasBlob(finalCanvas.current, 'image/png');
  };
  const fileName = () => `drone-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;

  const download = () =>
    run('PNG hazırlanıyor…', async () => {
      const b = await pngBlob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = fileName();
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });

  const share = () =>
    run('Paylaşım hazırlanıyor…', async () => {
      const f = new File([await pngBlob()], fileName(), { type: 'image/png' });
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: 'Drone görünümü' }).catch(() => undefined);
      else throw new Error('Bu tarayıcı dosya paylaşmayı desteklemiyor; "PNG indir"i kullanın.');
    });

  const hasParcel = !!mask || poly.length > 1;
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

  // ------------------------------------------------ arayüz
  const Chip = ({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) => (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3.5 py-2 text-sm font-medium transition ${on ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200 active:bg-slate-700'}`}
    >
      {children}
    </button>
  );

  const Slider = ({ label, value, min = 0, max = 1, step: st = 0.05, onChange, fmt }: {
    label: string; value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void; fmt?: (v: number) => string;
  }) => (
    <label className="block">
      <div className="mb-1 flex justify-between text-sm text-slate-300">
        <span>{label}</span>
        <span className="tabular-nums text-slate-400">{fmt ? fmt(value) : Math.round(value * 100)}</span>
      </div>
      <input type="range" min={min} max={max} step={st} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-amber-400" />
    </label>
  );

  const Primary = ({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) => (
    <button
      type="button"
      disabled={disabled || !!busy}
      onClick={onClick}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3.5 text-base font-semibold text-slate-950 active:bg-amber-300 disabled:opacity-50"
    >
      {children}
    </button>
  );

  const STEPS = ['Yükle', 'Kırp', 'Parsel', 'Dönüştür', 'Sonuç'];

  return (
    <div className="min-h-screen bg-slate-950 pb-16 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          {step > 1 && (
            <button type="button" aria-label="Geri" onClick={() => setStep((s) => (s - 1) as Step)} className="rounded-lg p-1.5 active:bg-slate-800">
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <h1 className="text-base font-semibold">Uydu → Drone Fotoğrafı</h1>
        </div>
        <ol className="mx-auto mt-2 flex max-w-xl gap-1">
          {STEPS.map((s, i) => (
            <li key={s} className="flex-1">
              <div className={`h-1 rounded-full ${i + 1 <= step ? 'bg-amber-400' : 'bg-slate-800'}`} />
              <div className={`mt-1 text-center text-[11px] ${i + 1 === step ? 'text-amber-300' : 'text-slate-500'}`}>{s}</div>
            </li>
          ))}
        </ol>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 pt-4">
        {err && <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{err}</div>}

        {step === 1 && (
          <section className="space-y-4">
            <label className="flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-slate-700 bg-slate-900 text-center active:bg-slate-800">
              <ImageUp className="h-12 w-12 text-amber-400" />
              <span className="text-lg font-semibold">Uydu görüntüsü seç</span>
              <span className="px-6 text-sm text-slate-400">Google Earth ekran görüntüsü, TKGM parsel sorgu görüntüsü ya da herhangi bir uydu fotoğrafı</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            <ul className="space-y-1.5 text-sm text-slate-400">
              <li>• Google Earth araç çubukları, düğmeler ve yazılar otomatik kırpılır.</li>
              <li>• Parsel sınırı ayrı katmana alınır, dönüşümden sonra aynı yere geri bindirilir.</li>
              <li>• İşlem telefonunuzda yapılır; görüntü bir yere gönderilmez (yapay zekâ seçeneği hariç).</li>
            </ul>
          </section>
        )}

        {step === 2 && srcUrl && (
          <section className="space-y-4">
            <CropEditor src={srcUrl} imgW={srcSize.w} imgH={srcSize.h} rect={rect} aspect={aspect} onChange={setRect} />
            <div>
              <div className="mb-2 text-sm text-slate-400">Oran</div>
              <div className="flex flex-wrap gap-2">
                {([['orig', 'Orijinal'], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', '16:9'], ['1:1', '1:1'], ['free', 'Serbest']] as [AspectKey, string][]).map(([k, l]) => (
                  <Chip key={k} on={aspectKey === k} onClick={() => redoAutoCrop(k)}>{l}</Chip>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-3 text-sm text-slate-300">
              <input type="checkbox" checked={keepSize} onChange={(e) => setKeepSize(e.target.checked)} className="h-5 w-5 accent-amber-400" />
              Kırpılan bölgeyi orijinal çözünürlüğe büyüt
            </label>
            <div className="flex gap-2">
              <button type="button" disabled={!!busy} onClick={() => redoAutoCrop(aspectKey)} className="flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-3.5 text-sm font-medium active:bg-slate-700">
                <Wand2 className="h-4 w-4" /> Otomatik
              </button>
              <Primary onClick={confirmCrop}>Kırp ve devam et</Primary>
            </div>
            <p className="text-xs text-slate-500">
              Kutuyu sürükleyerek taşıyın, köşelerden boyutlandırın. {Math.round(rect.w)}×{Math.round(rect.h)} px
            </p>
          </section>
        )}

        {step === 3 && workUrl && (
          <section className="space-y-4">
            <canvas
              ref={previewRef}
              onPointerDown={onPreviewTap}
              className={`block w-full rounded-xl bg-black ${pmode === 'pick' || pmode === 'draw' ? 'cursor-crosshair' : ''}`}
            />
            <div className="flex flex-wrap gap-2">
              <Chip on={pmode === 'auto'} onClick={() => changeParcelMode('auto')}>Otomatik bul</Chip>
              <Chip on={pmode === 'pick'} onClick={() => changeParcelMode('pick')}>Renge dokun</Chip>
              <Chip on={pmode === 'draw'} onClick={() => changeParcelMode('draw')}>Elle çiz</Chip>
              <Chip on={pmode === 'none'} onClick={() => changeParcelMode('none')}>Parsel yok</Chip>
            </div>
            {pinfo && (
              <p className="flex items-start gap-2 text-sm text-slate-300">
                {pcolor && pmode !== 'draw' && pmode !== 'none' && (
                  <span className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded border border-white/40" style={{ background: `hsl(${pcolor.h} ${pcolor.s * 100}% ${pcolor.v * 50}%)` }} />
                )}
                {pinfo}
              </p>
            )}
            {(pmode === 'auto' || pmode === 'pick') && pcolor && (
              <Slider
                label="Renk toleransı"
                value={tol}
                onChange={(v) => { setTol(v); run('Çizgi ayıklanıyor…', () => detect(pmode === 'pick' ? 'pick' : 'auto', undefined, v, pcolor)); }}
              />
            )}
            {pmode === 'draw' && (
              <div className="flex gap-2">
                <button type="button" onClick={() => setPoly((s) => s.slice(0, -1))} className="flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 text-sm"><Undo2 className="h-4 w-4" /> Geri al</button>
                <button type="button" onClick={() => setPoly([])} className="rounded-xl bg-slate-800 px-4 py-2.5 text-sm">Temizle</button>
                <span className="self-center text-sm text-slate-400">{poly.length} köşe</span>
              </div>
            )}
            <Primary onClick={() => setStep(4)}>Devam et</Primary>
          </section>
        )}

        {step === 4 && (
          <section className="space-y-5">
            {workUrl && <img src={workUrl} alt="Kırpılmış görüntü" className="w-full rounded-xl" />}
            <div className="flex flex-wrap gap-2">
              {Object.entries(PRESETS).map(([k, p]) => (
                <Chip key={k} on={preset === k} onClick={() => { setPreset(k); setLook((l) => ({ ...p, oblique: l.oblique })); }}>{p.label}</Chip>
              ))}
            </div>
            <div className="space-y-4 rounded-2xl bg-slate-900 p-4">
              <Slider label="Görüntü iyileştirme (pus, netlik, renk dengesi)" value={look.enhance} onChange={(v) => { setPreset(''); setLook({ ...look, enhance: v }); }} />
              <Slider label="Drone görünümü (ışık, canlılık, lens)" value={look.drone} onChange={(v) => { setPreset(''); setLook({ ...look, drone: v }); }} />
              <Slider label="Sıcaklık" value={look.warmth} min={-1} max={1} onChange={(v) => { setPreset(''); setLook({ ...look, warmth: v }); }} />
              <Slider label="Gren (doğal sensör dokusu)" value={look.grain} onChange={(v) => setLook({ ...look, grain: v })} />
              <Slider label="Eğik drone açısı (0 = coğrafya birebir)" value={look.oblique} onChange={(v) => setLook({ ...look, oblique: v })} />
              {look.oblique > 0 && <p className="text-xs text-slate-400">Eğik açıda görüntü ve parsel katmanı aynı perspektifle eğilir; çizgi yine tam yerine oturur.</p>}
            </div>

            {ai.aktif && (
              <div className="space-y-3 rounded-2xl bg-slate-900 p-4">
                <label className="flex items-center gap-3">
                  <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="h-5 w-5 accent-amber-400" />
                  <span className="flex items-center gap-1.5 font-medium"><Sparkles className="h-4 w-4 text-amber-400" /> Yapay zekâ ile gerçekçi doku</span>
                </label>
                <p className="text-xs text-slate-400">
                  Parsel çizgisi silinmiş görüntü sunucudaki modele gönderilir (≈30-60 sn, ücretli). Model yerleşimi korumaya
                  zorlanır; parsel katmanı yine kendi piksel konumundan bindirilir.
                </p>
                {useAi && ai.sifreli && (
                  <input
                    type="password"
                    value={aiKey}
                    onChange={(e) => setAiKey(e.target.value)}
                    placeholder="Yapay zekâ şifresi"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm"
                  />
                )}
              </div>
            )}

            <Primary onClick={convert} disabled={useAi && ai.sifreli && !aiKey}>Dönüştür</Primary>
          </section>
        )}

        {step === 5 && afterUrl && workUrl && (
          <section className="space-y-4">
            <BeforeAfter before={workUrl} after={afterUrl} />
            {hasParcel && (
              <div className="space-y-4 rounded-2xl bg-slate-900 p-4">
                <div>
                  <div className="mb-2 text-sm text-slate-400">Parsel sınırı</div>
                  <div className="flex flex-wrap gap-2">
                    {COLORS.map((c) => <Chip key={c.key} on={colorKey === c.key} onClick={() => setColorKey(c.key)}>{c.label}</Chip>)}
                  </div>
                </div>
                {colorKey !== 'hidden' && (
                  <>
                    {(colorKey !== 'original' || poly.length > 1) && (
                      <Slider label="Çizgi kalınlığı" value={lineW} min={1} max={16} step={1} onChange={setLineW} fmt={(v) => `${v} px`} />
                    )}
                    <label className="flex items-center gap-3 text-sm text-slate-300">
                      <input type="checkbox" checked={glow} onChange={(e) => setGlow(e.target.checked)} className="h-5 w-5 accent-amber-400" />
                      Gölge (her zeminde okunur)
                    </label>
                    {poly.length > 2 && <Slider label="Parsel içi dolgu" value={fill} max={0.5} step={0.02} onChange={setFill} />}
                  </>
                )}
              </div>
            )}
            <div className="flex gap-2">
              <Primary onClick={download}><Download className="h-5 w-5" /> PNG indir</Primary>
              {canShare && (
                <button type="button" disabled={!!busy} onClick={share} aria-label="Paylaş" className="rounded-xl bg-slate-800 px-4 active:bg-slate-700">
                  <Share2 className="h-5 w-5" />
                </button>
              )}
            </div>
            <button type="button" onClick={() => setStep(1)} className="w-full py-2 text-sm text-slate-400 underline">Yeni görüntü</button>
          </section>
        )}
      </main>

      {busy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="flex items-center gap-3 rounded-2xl bg-slate-900 px-5 py-4 text-sm shadow-xl">
            <Loader2 className="h-5 w-5 animate-spin text-amber-400" /> {busy}
          </div>
        </div>
      )}
    </div>
  );
}
