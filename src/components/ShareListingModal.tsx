import { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  Copy,
  Check,
  Share2,
  Instagram,
  MessageCircle,
  Link2,
  Image as ImageIcon,
  Loader2,
  AlertTriangle,
  Smartphone,
} from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { buildOgPreviewUrl, buildShareText, buildShortShareUrl } from '@/lib/ogShare';
import {
  generateShowcaseImage,
  SHOWCASE_FORMATS,
  type ShowcaseFormat,
  type ShowcaseSettings,
} from '@/lib/showcaseImage';

// ── Component ─────────────────────────────────────────────────────────

interface ShareListingModalProps {
  listing: Listing;
  onClose: () => void;
  brandName?: string;
  phoneDisplay?: string;
}

export default function ShareListingModal({
  listing,
  onClose,
  brandName,
  phoneDisplay,
}: ShareListingModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<ShowcaseFormat>('story916');
  const [previews, setPreviews] = useState<Partial<Record<ShowcaseFormat, string>>>({});
  const [generating, setGenerating] = useState<ShowcaseFormat | null>(null);
  const [downloaded, setDownloaded] = useState<ShowcaseFormat | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'text' | 'link'>('idle');
  const [canShareFiles, setCanShareFiles] = useState(false);
  const [shareError, setShareError] = useState('');
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const shareUrl = buildShortShareUrl(listing, 'cihaz');
  const shareText = buildShareText(listing);
  const ogUrl = buildOgPreviewUrl(listing);
  const settings: ShowcaseSettings = { brandName, phoneDisplay };

  // Check navigator.canShare({files}) support
  useEffect(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
      try {
        const test = new File([new Blob(['test'], { type: 'text/plain' })], 'test.txt');
        setCanShareFiles(navigator.canShare({ files: [test] }));
      } catch {
        setCanShareFiles(false);
      }
    }
  }, []);

  // Generate preview for the selected format using the shared library
  const generatePreview = useCallback(
    async (format: ShowcaseFormat): Promise<string | null> => {
      return generateShowcaseImage(listing, format, settings);
    },
    [listing, settings],
  );

  // Auto-generate preview when format changes.
  useEffect(() => {
    if (previews[selectedFormat]) return;
    let cancelled = false;
    setGenerating(selectedFormat);
    generatePreview(selectedFormat).then((url) => {
      if (cancelled || !url) { setGenerating(null); return; }
      setPreviews((p) => ({ ...p, [selectedFormat]: url }));
      setGenerating(null);
    });
    return () => { cancelled = true; };
  }, [selectedFormat, previews, generatePreview]);

  // Render the selected preview to the visible canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const url = previews[selectedFormat];
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      // Scale to fit container while keeping aspect ratio
      const maxW = canvas.width;
      const maxH = canvas.height;
      const ar = img.width / img.height;
      const car = maxW / maxH;
      let dw, dh, dx, dy;
      if (ar > car) {
        dw = maxW;
        dh = maxW / ar;
        dx = 0;
        dy = (maxH - dh) / 2;
      } else {
        dh = maxH;
        dw = maxH * ar;
        dx = (maxW - dw) / 2;
        dy = 0;
      }
      ctx.fillStyle = '#0c0a09';
      ctx.fillRect(0, 0, maxW, maxH);
      ctx.drawImage(img, dx, dy, dw, dh);
    };
    img.src = url;
  }, [selectedFormat, previews]);

  // Download the generated image
  const handleDownload = useCallback(
    async (format: ShowcaseFormat) => {
      const url = previews[format];
      if (!url) return;
      const def = SHOWCASE_FORMATS.find((f) => f.key === format)!;
      const a = document.createElement('a');
      a.href = url;
      const safeTitle = (listing.title || 'ilan').replace(/[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40);
      a.download = `${safeTitle}-${def.w}x${def.h}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setDownloaded(format);
      window.setTimeout(() => setDownloaded(null), 2500);
    },
    [previews, listing.title],
  );

  // Share via native share sheet (with file if supported)
  const handleSystemShare = useCallback(
    async (format: ShowcaseFormat) => {
      const url = previews[format];
      if (!url) return;
      setShareError('');
      try {
        const blob = await (await fetch(url)).blob();
        const def = SHOWCASE_FORMATS.find((f) => f.key === format)!;
        const safeTitle = (listing.title || 'ilan').replace(/[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40);
        const file = new File([blob], `${safeTitle}-${def.w}x${def.h}.png`, { type: 'image/png' });

        if (canShareFiles && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            text: `${shareText}\n${shareUrl}`,
            title: listing.title,
          });
        } else if (typeof navigator.share === 'function') {
          await navigator.share({ text: `${shareText}\n${shareUrl}`, title: listing.title });
        } else {
          setShareError('Bu cihazda sistem paylaşım menüsü yok. Görseli indirip ilgili uygulamada elle ekleyin.');
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setShareError('Paylaşım açılamadı. Görseli indirip elle ekleyin.');
      }
    },
    [previews, canShareFiles, shareText, shareUrl, listing.title],
  );

  const copyToClipboard = useCallback(
    async (text: string, which: 'text' | 'link') => {
      try {
        await navigator.clipboard.writeText(text);
        setCopyState(which);
        window.setTimeout(() => setCopyState('idle'), 2200);
      } catch {
        // Legacy fallback
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopyState(which);
        window.setTimeout(() => setCopyState('idle'), 2200);
      }
    },
    [],
  );

  const currentDef = SHOWCASE_FORMATS.find((f) => f.key === selectedFormat)!;
  const currentPreview = previews[selectedFormat];

  // WhatsApp Status share — opens WhatsApp with pre-filled text
  const whatsappStatusUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${buildShortShareUrl(listing, 'whatsapp')}`)}`;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/85 p-3 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div
        className="glass-card flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2 text-white">
            <Share2 className="h-5 w-5 text-amber-500" />
            <h3 className="text-base font-bold sm:text-lg">İlanı Paylaş</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 transition-colors hover:text-white" aria-label="Kapat">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body — scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
            {/* ── Preview area ── */}
            <div className="flex flex-col items-center">
              <div className="mb-3 flex flex-wrap gap-2">
                {SHOWCASE_FORMATS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setSelectedFormat(f.key)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                      selectedFormat === f.key
                        ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                        : 'border-slate-700 bg-slate-800/50 text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {f.key === 'story916' ? <Smartphone className="h-4 w-4" /> : f.key === 'feed45' ? <ImageIcon className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                    <span className="hidden sm:inline">{f.label}</span>
                    <span className="sm:hidden">{f.key === 'story916' ? '9:16' : f.key === 'feed45' ? '4:5' : 'Link'}</span>
                  </button>
                ))}
              </div>

              <p className="mb-3 text-xs text-slate-400">{currentDef.desc}</p>

              {/* Canvas preview — aspect ratio matches the format */}
              <div
                className="relative w-full max-w-[280px] overflow-hidden rounded-xl border border-slate-700 bg-slate-950"
                style={{
                  aspectRatio: `${currentDef.w} / ${currentDef.h}`,
                  maxHeight: '420px',
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  width={520}
                  height={selectedFormat === 'story916' ? 924 : selectedFormat === 'feed45' ? 650 : 273}
                  className="h-full w-full"
                />
                {generating === selectedFormat && !currentPreview && (
                  <div className="absolute inset-0 grid place-items-center bg-slate-950/80">
                    <div className="flex flex-col items-center gap-2">
                      <Loader2 className="h-6 w-6 animate-spin text-amber-500" />
                      <span className="text-xs text-slate-400">Önizleme hazırlanıyor…</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Preview info — what's on the card */}
              <div className="mt-4 w-full max-w-[280px] rounded-lg border border-slate-800 bg-slate-800/30 p-3 text-[11px] text-slate-400">
                <p className="mb-1 font-semibold text-slate-300">Kartta görünenler:</p>
                <ul className="space-y-0.5">
                  <li>• Başlık, fiyat, m², konum</li>
                  <li>• {listing.is_verified ? 'Doğrulanmış rozetler (en fazla 3)' : 'Doğrulanmamış ilan — rozet yok'}</li>
                  <li>• Marka adı ve iletişim çağrısı</li>
                  {!listing.cover_image && !listing.gallery_images?.length && (
                    <li className="text-amber-400/80">• Bu ilanda fotoğraf yok — görsel kartta 'Görsel bekleniyor' görünecek</li>
                  )}
                </ul>
              </div>
            </div>

            {/* ── Actions panel ── */}
            <div className="flex flex-col gap-4">
              {/* Download image */}
              <div className="rounded-xl border border-slate-800 bg-slate-800/30 p-4">
                <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                  <Download className="h-4 w-4 text-amber-500" />
                  Görsel İndir
                </h4>
                <button
                  type="button"
                  onClick={() => handleDownload(selectedFormat)}
                  disabled={!currentPreview || generating === selectedFormat}
                  className="btn-primary w-full !py-2.5 !text-sm disabled:opacity-50"
                >
                  {downloaded === selectedFormat ? <Check className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                  {downloaded === selectedFormat ? 'İndirildi' : `${currentDef.w}×${currentDef.h} İndir`}
                </button>
                <p className="mt-2 text-[11px] text-slate-500">
 İndirdikten sonra WhatsApp Durumu veya Instagram Hikâye'sine ilgili uygulamada elle ekleyin.
                </p>
              </div>

              {/* System share (if supported) */}
              {canShareFiles && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <h4 className="mb-2 flex items-center gap-2 text-sm font-bold text-emerald-300">
                    <Smartphone className="h-4 w-4" />
                    Sistem Paylaşım Menüsü
                  </h4>
                  <button
                    type="button"
                    onClick={() => handleSystemShare(selectedFormat)}
                    disabled={!currentPreview}
                    className="btn-ghost w-full !py-2.5 !text-sm disabled:opacity-50"
                  >
                    <Share2 className="h-4 w-4" />
                    Paylaşım Menüsünü Aç
                  </button>
                  <p className="mt-2 text-[11px] text-slate-400">
                    Görsel ve bağlantı telefonunuzun paylaşım menüsüne gönderilir.
                  </p>
                </div>
              )}

              {/* Copy text and link */}
              <div className="rounded-xl border border-slate-800 bg-slate-800/30 p-4">
                <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                  <Copy className="h-4 w-4 text-amber-500" />
                  Metin ve Bağlantı
                </h4>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => copyToClipboard(shareText, 'text')}
                    className="flex w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2.5 text-xs text-slate-300 transition-colors hover:border-amber-500/40 hover:text-white"
                  >
                    <span className="truncate">Paylaşım metni</span>
                    {copyState === 'text' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(shareUrl, 'link')}
                    className="flex w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2.5 text-xs text-slate-300 transition-colors hover:border-amber-500/40 hover:text-white"
                  >
                    <span className="truncate">İlan bağlantısı</span>
                    {copyState === 'link' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Link2 className="h-3.5 w-3.5 text-slate-400" />}
                  </button>
                </div>
              </div>

              {/* Direct platform options */}
              <div className="rounded-xl border border-slate-800 bg-slate-800/30 p-4">
                <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                  <MessageCircle className="h-4 w-4 text-amber-500" />
                  Platformlarda Paylaş
                </h4>
                <div className="space-y-2">
                  <a
                    href={whatsappStatusUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
                  >
                    <MessageCircle className="h-4 w-4" />
                    WhatsApp Durumu
                    <span className="ml-auto text-[10px] opacity-70">metin + link</span>
                  </a>
                  <a
                    href={`https://www.instagram.com/`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center gap-2 rounded-lg border border-pink-500/30 bg-pink-500/10 px-3 py-2.5 text-xs font-semibold text-pink-300 transition-colors hover:bg-pink-500/20"
                  >
                    <Instagram className="h-4 w-4" />
                    Instagram'ı Aç
                    <span className="ml-auto text-[10px] opacity-70">görseli elle ekle</span>
                  </a>
                </div>
                <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-relaxed text-slate-500">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500/70" />
                  Görseli indirip ilgili uygulamada elle eklemeniz gerekir. Otomatik yayın yapılmaz.
                </p>
              </div>

              {shareError && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {shareError}
                </div>
              )}

              {/* Link preview info */}
              {selectedFormat === 'link' && (
                <div className="rounded-xl border border-slate-800 bg-slate-800/30 p-4">
                  <h4 className="mb-2 text-sm font-bold text-white">Bağlantı Önizlemesi</h4>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    WhatsApp, Instagram ve Facebook bu bağlantıyı paylaştığınızda otomatik olarak ilan başlığı, açıklama ve görseli gösterir. Önizleme şu URL'den alınır:
                  </p>
                  <code className="mt-2 block truncate rounded bg-slate-900/60 px-2 py-1.5 text-[10px] text-amber-400/80">{ogUrl}</code>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
