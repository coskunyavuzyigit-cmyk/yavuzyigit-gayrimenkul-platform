import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Download, Check, Share2, Link2, Loader2 } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { buildShareText, buildShortShareUrl } from '@/lib/ogShare';
import { useSiteSettings } from '@/lib/siteSettings';

interface ShareListingModalProps {
  listing: Listing;
  onClose: () => void;
}

function fileName(title: string): string {
  return (title || 'ilan').replace(/[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'ilan';
}

/**
 * Visitor share: one vertical (9:16) picture that looks like the listing card
 * on the home page, sent to the phone's share sheet together with the listing
 * link (full screen in WhatsApp Status). Devices without file sharing download
 * the picture and can copy the link.
 */
export default function ShareListingModal({ listing, onClose }: ShareListingModalProps) {
  const { settings } = useSiteSettings();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [canShareFile, setCanShareFile] = useState(false);
  const shareUrl = buildShortShareUrl(listing, 'cihaz');
  const phone = settings.phone_display;

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    import('@/lib/shareStory')
      .then(({ renderStoryCard }) => renderStoryCard(listing, phone || undefined))
      .then((blob) => {
        if (cancelled) return;
        if (!blob) { setFailed(true); return; }
        const f = new File([blob], `${fileName(listing.title)}.jpg`, { type: 'image/jpeg' });
        setFile(f);
        setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
        setCanShareFile(typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [f] }));
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [listing, phone]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const share = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: listing.title, text: `${buildShareText(listing)}\n${shareUrl}` });
      onClose();
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setCanShareFile(false);
    }
  };

  const download = () => {
    if (!file || !preview) return;
    const a = document.createElement('a');
    a.href = preview;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  // Portal: the listing card moves on hover (transform), which would trap a fixed overlay inside it.
  return createPortal(
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/85 p-3 backdrop-blur-sm"
      onClick={(e) => { e.stopPropagation(); onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label="İlanı paylaş"
    >
      <div className="glass-card flex max-h-[94vh] w-full max-w-sm flex-col gap-3 overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-white">
            <Share2 className="h-5 w-5 text-amber-500" />
            <h3 className="text-base font-bold">İlanı Paylaş</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 transition-colors hover:text-white" aria-label="Kapat">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="-mt-1 text-xs text-slate-400">Görsel ve ilan linki birlikte gönderilir.</p>

        <div className="mx-auto aspect-[9/16] w-full max-w-[15rem] overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
          {preview ? (
            <img src={preview} alt={`${listing.title} paylaşım görseli`} className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full w-full place-items-center text-sm text-slate-400">
              {failed ? 'Görsel hazırlanamadı.' : (
                <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-amber-400" /> Hazırlanıyor…</span>
              )}
            </div>
          )}
        </div>

        {canShareFile ? (
          <button type="button" onClick={() => void share()} disabled={!file} className="btn-primary w-full !py-3 !text-base disabled:opacity-50">
            <Share2 className="h-5 w-5" /> Paylaş
          </button>
        ) : (
          <button type="button" onClick={download} disabled={!file} className="btn-primary w-full !py-3 !text-base disabled:opacity-50">
            <Download className="h-5 w-5" /> Görseli indir
          </button>
        )}
        <button type="button" onClick={() => void copy()} className="btn-ghost w-full !py-2.5 !text-sm">
          {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Link2 className="h-4 w-4" />}
          {copied ? 'Link kopyalandı' : 'Linki kopyala'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
