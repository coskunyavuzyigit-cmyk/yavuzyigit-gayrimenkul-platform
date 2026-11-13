import type { Listing } from '@/lib/supabase';
import { formatTRY } from '@/lib/format';

function publicSiteOrigin(): string {
  if (typeof window !== 'undefined') return window.location.origin;
  return import.meta.env.VITE_PUBLIC_SITE_URL ?? '';
}

// The URL whose Open Graph tags social crawlers (WhatsApp, Facebook,
// Telegram, Twitter) read to render the preview card. /ilan/<slug> is served
// by the on-origin edge function (api/ilan.ts) with the listing's photo card,
// so every share button uses the same listing URL — no separate preview URL.
export function buildOgPreviewUrl(listing: Listing): string {
  return buildListingAppUrl(listing);
}

// Builds the direct SPA listing URL (where the user lands after clicking
// the preview card). Uses hash routing to stay compatible with the SPA.
export function buildListingAppUrl(listing: Listing): string {
  if (typeof window === 'undefined') return '';
  const origin = publicSiteOrigin();
  const key = encodeURIComponent(listing.slug || listing.id);
  return origin ? `${origin}/ilan/${key}` : `/ilan/${key}`;
}

// Short share link (/i/<kod>, see api/kisa.ts): one line in WhatsApp; it
// redirects to /ilan/<slug>, whose photo preview card the crawler reads.
// <kod> = end of the listing id, same rule as the main site's shortKey.
export function buildShortShareUrl(listing: Listing, kanal = 'cihaz'): string {
  if (typeof window === 'undefined') return '';
  const tail = String(listing.id).split('_').pop() ?? String(listing.id);
  const kod = tail.length > 6 ? tail.slice(-6) : tail;
  return `${publicSiteOrigin()}/i/${encodeURIComponent(kod)}?k=${kanal}`;
}

// Builds the share text used with the native Web Share API.
// This is what appears in the share sheet's text field — it includes
// the OG preview URL so platforms that don't crawl OG tags still show
// a link, and platforms that DO crawl will show the rich preview.
// Kept short (title · price): photo, m² and place are already on the preview card.
export function buildShareText(listing: Listing): string {
  const title = listing.title || 'İlan';
  return Number(listing.price) > 0 ? `${title} · ${formatTRY(listing.price)}` : title;
}

// Shares a listing via the native device share sheet with the OG preview URL,
// or falls back to clipboard. Returns the outcome so callers can show
// the appropriate UI feedback.
export async function shareListing(
  listing: Listing,
): Promise<'shared' | 'copied' | 'failed'> {
  const text = buildShareText(listing);
  const shareUrl = buildShortShareUrl(listing, 'cihaz');

  // Only the short link is shared (no file, no extra text): WhatsApp then shows the
  // listing page's large vertical cover preview, like an Instagram link.
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: text, url: shareUrl });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return 'failed';
    }
  }

  // Fallback: copy to clipboard.
  const clipboardText = shareUrl;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(clipboardText);
      return 'copied';
    } catch { /* fall through to legacy method */ }
  }

  // Last-resort: temporary textarea + execCommand (older in-app webviews).
  try {
    const ta = document.createElement('textarea');
    ta.value = clipboardText;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok ? 'copied' : 'failed';
  } catch {
    return 'failed';
  }
}
