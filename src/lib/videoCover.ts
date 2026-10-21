import { formatTRY, formatM2, pricePerM2 } from '@/lib/format';
import { INFRA_OPTIONS, INFRA_LABELS, type InfraKey } from '@/lib/descriptionParser';
import type { Listing } from '@/lib/supabase';

export interface CoverListingData {
  title: string;
  district: string;
  neighborhood: string;
  price: number;
  area_m2: number;
  zoning_status: string | null;
  is_verified: boolean;
  infrastructure: Partial<Record<InfraKey, boolean>> | null;
  estimated_roi_percentage: number | null;
}

const COVER_W = 1080;
const COVER_H = 1350;
const VIDEO_FRAME_H = 760;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function activeInfraBadges(data: CoverListingData): string[] {
  if (!data.is_verified) return [];
  const infra = data.infrastructure ?? {};
  const active: string[] = [];
  for (const k of INFRA_OPTIONS) {
    if (infra[k]) active.push(INFRA_LABELS[k]);
  }
  if (data.zoning_status) active.push(data.zoning_status);
  if (data.estimated_roi_percentage != null && Number(data.estimated_roi_percentage) > 0) {
    active.push(`%${data.estimated_roi_percentage} Getiri`);
  }
  return active.slice(0, 3);
}

export async function extractVideoThumbnail(file: File | string, seekTime = 0.35): Promise<string | null> {
  const url = typeof file === 'string' ? file : URL.createObjectURL(file);
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      if (typeof file !== 'string') URL.revokeObjectURL(url);
    };
    const done = (result: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    video.onloadedmetadata = () => {
      const duration = video.duration || 2;
      const targetTime = Math.min(Math.max(seekTime, duration * 0.5), Math.max(0, duration - 0.1));
      video.currentTime = targetTime;
    };

    video.onseeked = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = COVER_W;
        canvas.height = VIDEO_FRAME_H;
        const ctx = canvas.getContext('2d');
        if (!ctx) return done(null);

        const ar = video.videoWidth / video.videoHeight;
        const targetAr = COVER_W / VIDEO_FRAME_H;
        let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
        if (ar > targetAr) {
          sw = video.videoHeight * targetAr;
          sx = (video.videoWidth - sw) / 2;
        } else {
          sh = video.videoWidth / targetAr;
          sy = (video.videoHeight - sh) / 2;
        }
        ctx.filter = 'brightness(1.12) saturate(1.08)';
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, COVER_W, VIDEO_FRAME_H);
        ctx.filter = 'none';
        done(canvas.toDataURL('image/jpeg', 0.92));
      } catch {
        done(null);
      }
    };

    video.onerror = () => done(null);
    video.src = url;
    video.load();

    setTimeout(() => done(null), 8000);
  });
}

export async function generateVideoCover(thumbnailDataUrl: string, data: CoverListingData): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = COVER_W;
  canvas.height = COVER_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = thumbnailDataUrl;
  });

  ctx.fillStyle = '#0c0a09';
  ctx.fillRect(0, 0, COVER_W, COVER_H);

  try {
    if (!img) return null;
    const backgroundRatio = COVER_W / COVER_H;
    const imageRatio = img.width / img.height;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;
    if (imageRatio > backgroundRatio) {
      sw = img.height * backgroundRatio;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / backgroundRatio;
      sy = (img.height - sh) / 2;
    }
    ctx.filter = 'brightness(1.28) saturate(1.1)';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, COVER_W, COVER_H);
    ctx.filter = 'none';
    ctx.drawImage(img, 0, 0, COVER_W, VIDEO_FRAME_H);
  } catch {
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, 0, COVER_W, COVER_H);
  }

  const panelTop = VIDEO_FRAME_H;
  const padX = 58;

  ctx.fillStyle = 'rgba(12, 10, 9, 0.58)';
  ctx.fillRect(0, panelTop, COVER_W, COVER_H - panelTop);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 30px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('ARSAPORTFÖY', padX, panelTop + 58);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 25px Inter, sans-serif';
  const loc = [data.district, data.neighborhood].filter(Boolean).join(' / ');
  if (loc) ctx.fillText(loc, padX, panelTop + 96);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 42px Inter, sans-serif';
  const titleLines = wrapText(ctx, data.title, COVER_W - padX * 2).slice(0, 3);
  let cursorY = panelTop + 146;
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += 49;
  }

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 58px Inter, sans-serif';
  ctx.fillText(formatTRY(data.price), padX, cursorY + 18);
  cursorY += 88;

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 30px Inter, sans-serif';
  const facts: string[] = [];
  const m2 = formatM2(data.area_m2);
  if (m2 !== 'Belirtilmemiş') facts.push(m2);
  const ppm2 = pricePerM2(data.price, data.area_m2);
  if (ppm2 > 0) facts.push(`${formatTRY(ppm2)}/m²`);
  if (facts.length > 0) ctx.fillText(facts.join('  •  '), padX, cursorY);

  const badges = activeInfraBadges(data);
  if (badges.length > 0) {
    let bx = padX;
    const by = cursorY + 38;
    for (const b of badges) {
      ctx.font = '600 24px Inter, sans-serif';
      const tw = ctx.measureText(b).width;
      const bw = tw + 42;
      const bh = 44;
      if (bx + bw > COVER_W - padX) break;
      ctx.fillStyle = 'rgba(245,158,11,0.12)';
      drawRoundedRect(ctx, bx, by, bw, bh, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245,158,11,0.7)';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, bx, by, bw, bh, 22);
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.textBaseline = 'middle';
      ctx.fillText(b, bx + 21, by + bh / 2 + 1);
      ctx.textBaseline = 'alphabetic';
      bx += bw + 14;
    }
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 25px Inter, sans-serif';
  ctx.fillText('Detaylı bilgi için iletişime geçin', padX, COVER_H - 72);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, COVER_H - 8, COVER_W, 8);

  return canvas.toDataURL('image/jpeg', 0.92);
}

export async function generateVideoCoverFromVideo(
  file: File | string,
  data: CoverListingData,
): Promise<string | null> {
  const thumbnail = await extractVideoThumbnail(file);
  if (!thumbnail) return null;
  return generateVideoCover(thumbnail, data);
}

export function coverDataFromListing(l: Pick<Listing, keyof CoverListingData>): CoverListingData {
  return {
    title: l.title,
    district: l.district,
    neighborhood: l.neighborhood,
    price: l.price,
    area_m2: l.area_m2,
    zoning_status: l.zoning_status,
    is_verified: l.is_verified,
    infrastructure: l.infrastructure,
    estimated_roi_percentage: l.estimated_roi_percentage,
  };
}
