// Shared showcase image generator for listing cards and share previews.
// Generates three format-specific images:
//   - Story/Reels: 1080×1920 (9:16 vertical)
//   - Feed post:   1080×1350 (4:5)
//   - Link preview: 1200×630  (OG horizontal)
//
// All data is drawn from the listing record passed in. No cross-listing
// data is ever used. Photos are loaded from the listing's own cover_image
// or gallery_images[0].

import type { Listing } from '@/lib/supabase';
import { formatTRY, formatM2, pricePerM2 } from '@/lib/format';
import { INFRA_OPTIONS, INFRA_LABELS, type InfraKey } from '@/lib/descriptionParser';

export type ShowcaseFormat = 'story916' | 'feed45' | 'link';

export interface ShowcaseFormatDef {
  key: ShowcaseFormat;
  label: string;
  desc: string;
  w: number;
  h: number;
}

export const SHOWCASE_FORMATS: ShowcaseFormatDef[] = [
  { key: 'story916', label: 'Story / Reels', desc: '1080×1920 • 9:16 dikey', w: 1080, h: 1920 },
  { key: 'feed45', label: 'Akış Gönderisi', desc: '1080×1350 • 4:5', w: 1080, h: 1350 },
  { key: 'link', label: 'Bağlantı Önizleme', desc: '1200×630 • yatay kart', w: 1200, h: 630 },
];

// Safe-zone constants — Instagram/WhatsApp overlay UI at top and bottom.
const SAFE_TOP_STORY = 280;
const SAFE_BOTTOM_STORY = 380;
const SAFE_TOP_FEED = 60;
const SAFE_BOTTOM_FEED = 80;

// ── Verified badges only ──────────────────────────────────────────────
export function verifiedBadges(listing: Listing): { label: string }[] {
  const badges: { label: string }[] = [];
  const infra = listing.infrastructure ?? {};
  if (listing.is_verified) {
    const activeInfra: string[] = [];
    for (const k of INFRA_OPTIONS) {
      if (infra[k]) activeInfra.push(INFRA_LABELS[k]);
    }
    for (const label of activeInfra.slice(0, 3)) badges.push({ label });
  }
  if (listing.zoning_status && listing.is_verified) {
    badges.push({ label: listing.zoning_status });
  }
  if (listing.estimated_roi_percentage != null && Number(listing.estimated_roi_percentage) > 0 && listing.is_verified) {
    badges.push({ label: `%${listing.estimated_roi_percentage} Getiri` });
  }
  return badges.slice(0, 3);
}

// ── Helpers ───────────────────────────────────────────────────────────

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src || !/^https?:\/\//i.test(src)) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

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

// ── Drawing functions ─────────────────────────────────────────────────

function drawListingCard(
  ctx: CanvasRenderingContext2D,
  listing: Listing,
  photo: HTMLImageElement | null,
  w: number,
  h: number,
  safeTop: number,
  safeBottom: number,
  settings?: { brandName?: string; phoneDisplay?: string },
): void {
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0c0a09');
  bg.addColorStop(0.5, '#1c1917');
  bg.addColorStop(1, '#0c0a09');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const photoH = safeTop > 200 ? safeTop - 40 : Math.round(h * 0.5);
  if (photo) {
    try {
      const ar = photo.width / photo.height;
      const targetW = w;
      const targetH = photoH;
      const targetAr = targetW / targetH;
      let sx = 0, sy = 0, sw = photo.width, sh = photo.height;
      if (ar > targetAr) {
        sw = photo.height * targetAr;
        sx = (photo.width - sw) / 2;
      } else {
        sh = photo.width / targetAr;
        sy = (photo.height - sh) / 2;
      }
      ctx.drawImage(photo, sx, sy, sw, sh, 0, 0, targetW, targetH);
    } catch {
      ctx.fillStyle = '#1c1917';
      ctx.fillRect(0, 0, w, photoH);
    }
  } else {
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, 0, w, photoH);
    ctx.strokeStyle = '#44403c';
    ctx.lineWidth = 2;
    for (let i = 0; i < w + photoH; i += 80) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - photoH, photoH);
      ctx.stroke();
    }
    ctx.fillStyle = '#78716c';
    ctx.font = '600 28px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Görsel bekleniyor', w / 2, photoH / 2);
  }

  const fade = ctx.createLinearGradient(0, photoH - 120, 0, photoH);
  fade.addColorStop(0, 'rgba(12,10,9,0)');
  fade.addColorStop(1, 'rgba(12,10,9,0.95)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, photoH - 120, w, 120);

  const contentTop = Math.max(photoH + 20, safeTop);
  const contentBottom = h - safeBottom;
  const padX = 60;

  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 32px Inter, sans-serif';
  ctx.textAlign = 'left';
  const brand = settings?.brandName ?? 'ARSAPORTFÖY';
  ctx.fillText(brand, padX, contentTop + 30);

  // Location below brand
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 26px Inter, sans-serif';
  const locText = [listing.district, listing.neighborhood].filter(Boolean).join(' / ');
  if (locText) ctx.fillText(locText, padX, contentTop + 64);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 44px Inter, sans-serif';
  const titleLines = wrapText(ctx, listing.title, w - padX * 2).slice(0, 2);
  let cursorY = contentTop + 110;
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += 52;
  }

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 56px Inter, sans-serif';
  ctx.fillText(formatTRY(listing.price), padX, cursorY + 20);
  cursorY += 90;

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 30px Inter, sans-serif';
  const facts: string[] = [];
  const m2 = formatM2(listing.area_m2);
  if (m2 !== 'Belirtilmemiş') facts.push(m2);
  const ppm2 = pricePerM2(listing.price, listing.area_m2);
  if (ppm2 > 0) facts.push(`${formatTRY(ppm2)}/m²`);
  const factText = facts.join('  •  ');
  const factLines = wrapText(ctx, factText, w - padX * 2).slice(0, 2);
  for (const line of factLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += 38;
  }
  cursorY += 20;

  const badges = verifiedBadges(listing);
  if (badges.length > 0) {
    let badgeX = padX;
    for (const b of badges) {
      ctx.font = '600 24px Inter, sans-serif';
      const textW = ctx.measureText(b.label).width;
      const badgeW = textW + 40;
      const badgeH = 44;
      ctx.fillStyle = 'rgba(245,158,11,0.15)';
      drawRoundedRect(ctx, badgeX, cursorY, badgeW, badgeH, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245,158,11,0.5)';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, badgeX, cursorY, badgeW, badgeH, 22);
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, badgeX + 20, cursorY + badgeH / 2 + 1);
      ctx.textBaseline = 'alphabetic';
      badgeX += badgeW + 16;
      if (badgeX > w - padX - 100) break;
    }
    cursorY += 70;
  }

  const ctaY = contentBottom - 20;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 26px Inter, sans-serif';
  ctx.textAlign = 'left';
  const ctaText = settings?.phoneDisplay
    ? `Detaylı bilgi: ${settings.phoneDisplay}`
    : 'İlanı incelemek için iletişime geçin';
  ctx.fillText(ctaText, padX, ctaY);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, h - 8, w, 8);
}

function drawLinkPreview(
  ctx: CanvasRenderingContext2D,
  listing: Listing,
  photo: HTMLImageElement | null,
  w: number,
  h: number,
): void {
  ctx.fillStyle = '#0c0a09';
  ctx.fillRect(0, 0, w, h);

  const photoW = Math.round(w * 0.6);
  if (photo) {
    try {
      const ar = photo.width / photo.height;
      const targetAr = photoW / h;
      let sx = 0, sy = 0, sw = photo.width, sh = photo.height;
      if (ar > targetAr) {
        sw = photo.height * targetAr;
        sx = (photo.width - sw) / 2;
      } else {
        sh = photo.width / targetAr;
        sy = (photo.height - sh) / 2;
      }
      ctx.drawImage(photo, sx, sy, sw, sh, 0, 0, photoW, h);
    } catch {
      ctx.fillStyle = '#1c1917';
      ctx.fillRect(0, 0, photoW, h);
    }
  } else {
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, 0, photoW, h);
    ctx.fillStyle = '#78716c';
    ctx.font = '600 24px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Görsel bekleniyor', photoW / 2, h / 2);
  }

  const textX = photoW + 40;
  const textW = w - textX - 40;

  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 28px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('ARSAPORTFÖY', textX, 80);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 22px Inter, sans-serif';
  const loc = [listing.district, listing.neighborhood].filter(Boolean).join(' / ');
  if (loc) ctx.fillText(loc, textX, 112);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 40px Inter, sans-serif';
  const titleLines = wrapText(ctx, listing.title, textW).slice(0, 2);
  let y = 170;
  for (const line of titleLines) {
    ctx.fillText(line, textX, y);
    y += 48;
  }
  y += 20;

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 48px Inter, sans-serif';
  ctx.fillText(formatTRY(listing.price), textX, y);
  y += 60;

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 26px Inter, sans-serif';
  const facts: string[] = [];
  const m2 = formatM2(listing.area_m2);
  if (m2 !== 'Belirtilmemiş') facts.push(m2);
  for (const line of wrapText(ctx, facts.join('  •  '), textW).slice(0, 2)) {
    ctx.fillText(line, textX, y);
    y += 34;
  }

  const badges = verifiedBadges(listing);
  if (badges.length > 0) {
    y += 10;
    let bx = textX;
    for (const b of badges) {
      ctx.font = '600 22px Inter, sans-serif';
      const tw = ctx.measureText(b.label).width;
      const bw = tw + 32;
      const bh = 38;
      ctx.fillStyle = 'rgba(245,158,11,0.15)';
      drawRoundedRect(ctx, bx, y, bw, bh, 19);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245,158,11,0.5)';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, bx, y, bw, bh, 19);
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, bx + 16, y + bh / 2 + 1);
      ctx.textBaseline = 'alphabetic';
      bx += bw + 12;
      if (bx > textX + textW - 80) break;
    }
  }

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, h - 6, w, 6);
}

// ── Public API ────────────────────────────────────────────────────────

export interface ShowcaseSettings {
  brandName?: string;
  phoneDisplay?: string;
}

// Returns the listing's own cover photo URL (never another listing's).
export function listingPhotoUrl(listing: Listing): string | null {
  return listing.cover_image ?? listing.gallery_images?.[0] ?? null;
}

// Generates a showcase image data URL for the given format.
// Returns null if canvas is unavailable.
export async function generateShowcaseImage(
  listing: Listing,
  format: ShowcaseFormat,
  settings?: ShowcaseSettings,
): Promise<string | null> {
  const def = SHOWCASE_FORMATS.find((f) => f.key === format)!;
  const canvas = document.createElement('canvas');
  canvas.width = def.w;
  canvas.height = def.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const photoUrl = listingPhotoUrl(listing);
  const photo = photoUrl ? await loadImage(photoUrl) : null;

  if (format === 'link') {
    drawLinkPreview(ctx, listing, photo, def.w, def.h);
  } else if (format === 'story916') {
    drawListingCard(ctx, listing, photo, def.w, def.h, SAFE_TOP_STORY, SAFE_BOTTOM_STORY, settings);
  } else {
    drawListingCard(ctx, listing, photo, def.w, def.h, SAFE_TOP_FEED, SAFE_BOTTOM_FEED, settings);
  }

  return canvas.toDataURL('image/png');
}

// React hook: generates a showcase image and re-generates when the
// listing's key fields change. Returns { url, loading, error }.
import { useEffect, useState } from 'react';

export function useShowcaseImage(
  listing: Listing,
  format: ShowcaseFormat,
  settings?: ShowcaseSettings,
): { url: string | null; loading: boolean } {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Dependency key: re-generate when any field that appears on the image changes.
  const depKey = [
    listing.id,
    listing.title,
    listing.price,
    listing.area_m2,
    listing.district,
    listing.neighborhood,
    listing.cover_image,
    listing.gallery_images?.[0],
    listing.is_verified,
    listing.zoning_status,
    listing.estimated_roi_percentage,
    JSON.stringify(listing.infrastructure),
  ].join('|');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    generateShowcaseImage(listing, format, settings).then((result) => {
      if (cancelled) return;
      setUrl(result);
      setLoading(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey, format, settings?.brandName, settings?.phoneDisplay]);

  return { url, loading };
}
