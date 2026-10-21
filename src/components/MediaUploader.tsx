import { useCallback, useRef, useState } from 'react';
import { UploadCloud, X, Loader2, Film, Image as ImageIcon, AlertTriangle } from 'lucide-react';
import {
  uploadMedia,
  removeMedia,
  pathFromUrl,
  validateFile,
  type MediaKind,
} from '@/lib/mediaUpload';
import { generateVideoCoverFromVideo, type CoverListingData } from '@/lib/videoCover';

interface MediaUploaderProps {
  listingId: string | null;
  coverImage: string | null;
  galleryImages: string[];
  galleryVideos: string[];
  listingData: CoverListingData | null;
  onChange: (next: {
    cover_image: string | null;
    gallery_images: string[];
    gallery_videos: string[];
  }) => void;
}

interface PendingUpload {
  id: string;
  file: File;
  kind: MediaKind;
  previewUrl: string;
  status: 'uploading' | 'done' | 'error';
  error?: string;
}

export default function MediaUploader({
  listingId,
  coverImage,
  galleryImages,
  galleryVideos,
  listingData,
  onChange,
}: MediaUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [generatingCover, setGeneratingCover] = useState(false);
  const tempIdRef = useRef<string | null>(null);
  const effectiveId = listingId ?? (() => {
    if (!tempIdRef.current) tempIdRef.current = crypto.randomUUID();
    return tempIdRef.current;
  })();

  const commit = useCallback(
    (next: { cover_image: string | null; gallery_images: string[]; gallery_videos: string[] }) => {
      onChange(next);
    },
    [onChange],
  );

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      setGlobalError(null);
      const arr = Array.from(files);
      if (arr.length === 0) return;

      const newPending: PendingUpload[] = [];
      for (const file of arr) {
        const check = validateFile(file);
        if (!check.ok) {
          setGlobalError(check.reason);
          continue;
        }
        newPending.push({
          id: `${file.name}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          kind: check.kind,
          previewUrl: URL.createObjectURL(file),
          status: 'uploading',
        });
      }
      if (newPending.length === 0) return;
      setPending((prev) => [...prev, ...newPending]);

      const nextImages = [...galleryImages];
      const nextVideos = [...galleryVideos];
      let firstCover = coverImage;

      for (const item of newPending) {
        try {
          const uploaded = await uploadMedia(item.file, effectiveId, item.kind);
          if (item.kind === 'image') {
            nextImages.push(uploaded.url);
            if (!firstCover) firstCover = uploaded.url;
          } else {
            nextVideos.push(uploaded.url);
            // Auto-generate a cover image from the video with listing info overlay
            if (!firstCover && listingData) {
              setGeneratingCover(true);
              try {
                const coverDataUrl = await generateVideoCoverFromVideo(item.file, listingData);
                if (coverDataUrl) {
                  const coverBlob = await (await fetch(coverDataUrl)).blob();
                  const coverFile = new File([coverBlob], `cover-${Date.now()}.jpg`, { type: 'image/jpeg' });
                  const coverUploaded = await uploadMedia(coverFile, effectiveId, 'image');
                  firstCover = coverUploaded.url;
                  nextImages.push(coverUploaded.url);
                }
              } catch {
                // Cover generation failed — video itself remains, just no auto cover
              } finally {
                setGeneratingCover(false);
              }
            }
          }
          setPending((prev) =>
            prev.map((p) => (p.id === item.id ? { ...p, status: 'done' } : p)),
          );
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          setPending((prev) =>
            prev.map((p) => (p.id === item.id ? { ...p, status: 'error', error: msg } : p)),
          );
          setGlobalError(msg);
        }
      }

      commit({
        cover_image: firstCover,
        gallery_images: nextImages,
        gallery_videos: nextVideos,
      });

      // Clean up preview object URLs for completed items.
      setPending((prev) => {
        for (const p of prev) {
          if (p.status === 'done' || p.status === 'error') {
            URL.revokeObjectURL(p.previewUrl);
          }
        }
        return prev.filter((p) => p.status === 'uploading');
      });
    },
    [effectiveId, galleryImages, galleryVideos, coverImage, commit, listingData],
  );

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
  };

  const removeExisting = async (url: string, kind: 'image' | 'video') => {
    const path = pathFromUrl(url);
    if (path) {
      try {
        await removeMedia(path);
      } catch {
        // Continue removing from listing even if storage delete fails.
      }
    }
    if (kind === 'image') {
      const nextImages = galleryImages.filter((u) => u !== url);
      const nextCover = coverImage === url ? (nextImages[0] ?? null) : coverImage;
      commit({ cover_image: nextCover, gallery_images: nextImages, gallery_videos: galleryVideos });
    } else {
      const nextVideos = galleryVideos.filter((u) => u !== url);
      commit({ cover_image: coverImage, gallery_images: galleryImages, gallery_videos: nextVideos });
    }
  };

  const setCover = (url: string) => {
    commit({ cover_image: url, gallery_images: galleryImages, gallery_videos: galleryVideos });
  };

  const openPicker = () => inputRef.current?.click();

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
          dragActive
            ? 'border-amber-500/70 bg-amber-500/10'
            : 'border-slate-700 bg-slate-900/40 hover:border-slate-600'
        }`}
      >
        <UploadCloud className={`mx-auto h-8 w-8 ${dragActive ? 'text-amber-400' : 'text-slate-400'}`} />
        <p className="mt-2 text-sm font-medium text-slate-200">
          Görsel (JPG/PNG) veya video (MP4) dosyalarını buraya sürükleyin
        </p>
        <p className="mt-1 text-xs text-slate-400">veya bilgisayarınızdan seçmek için tıklayın · Görsel 12MB, video 80MB</p>
        <button
          type="button"
          onClick={openPicker}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:border-amber-500/70 hover:text-amber-200"
        >
          <ImageIcon className="h-3.5 w-3.5" />
          Dosya Seç
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>



      {globalError && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {globalError}
        </div>
      )}

      {generatingCover && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          Videodan otomatik kapak görseli hazırlanıyor...
        </div>
      )}

      {/* Existing + pending images */}
      {(galleryImages.length > 0 || pending.some((p) => p.kind === 'image')) && (
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <ImageIcon className="h-3.5 w-3.5" /> Görseller
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {galleryImages.map((url) => (
              <div key={url} className="group relative overflow-hidden rounded-lg border border-slate-700">
                <img src={url} alt="Galeri görseli" className="aspect-square h-full w-full object-cover" loading="lazy" />
                {coverImage === url && (
                  <span className="absolute left-1 top-1 rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-slate-950">
                    KAPAK
                  </span>
                )}
                <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-slate-950/70 opacity-0 transition-opacity group-hover:opacity-100">
                  {coverImage !== url && (
                    <button
                      type="button"
                      onClick={() => setCover(url)}
                      className="rounded bg-amber-500 px-2 py-1 text-[10px] font-bold text-slate-950 hover:bg-amber-400"
                    >
                      Kapak Yap
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void removeExisting(url, 'image')}
                    className="grid h-7 w-7 place-items-center rounded-full bg-red-500/80 text-white hover:bg-red-500"
                    aria-label="Görseli sil"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {pending
              .filter((p) => p.kind === 'image')
              .map((p) => (
                <div key={p.id} className="relative aspect-square overflow-hidden rounded-lg border border-slate-700">
                  <img src={p.previewUrl} alt={p.file.name} className="h-full w-full object-cover" />
                  <div className="absolute inset-0 grid place-items-center bg-slate-950/60">
                    {p.status === 'uploading' ? (
                      <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
                    ) : p.status === 'error' ? (
                      <AlertTriangle className="h-5 w-5 text-red-400" />
                    ) : null}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Existing + pending videos */}
      {(galleryVideos.length > 0 || pending.some((p) => p.kind === 'video')) && (
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <Film className="h-3.5 w-3.5" /> Videolar
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {galleryVideos.map((url) => (
              <div key={url} className="group relative overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
                <video src={url} className="aspect-video h-full w-full object-cover" preload="metadata" muted />
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/50 opacity-0 transition-opacity group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => void removeExisting(url, 'video')}
                    className="grid h-7 w-7 place-items-center rounded-full bg-red-500/80 text-white hover:bg-red-500"
                    aria-label="Videoyu sil"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {pending
              .filter((p) => p.kind === 'video')
              .map((p) => (
                <div key={p.id} className="relative aspect-video overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
                  {p.previewUrl ? (
                    <video src={p.previewUrl} className="h-full w-full object-cover" muted />
                  ) : null}
                  <div className="absolute inset-0 grid place-items-center bg-slate-950/60">
                    {p.status === 'uploading' ? (
                      <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
                    ) : p.status === 'error' ? (
                      <AlertTriangle className="h-5 w-5 text-red-400" />
                    ) : null}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {galleryImages.length === 0 &&
        galleryVideos.length === 0 &&
        pending.length === 0 && (
          <p className="text-xs text-slate-500">
            Henüz medya yüklenmedi. Yüklenen ilk görsel otomatik olarak kapak olur. Video yüklediğinizde, video karesinden ilan bilgili otomatik kapak görseli oluşturulur.
          </p>
        )}
    </div>
  );
}
