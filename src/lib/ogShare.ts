import type { Listing } from '@/lib/supabase';
import { formatTRY } from '@/lib/format';

function publicSiteOrigin(): string {
  if (typeof window !== 'undefined') return window.location.origin;
  return import.meta.env.VITE_PUBLIC_SITE_URL ?? '';
}

// Builds the edge function URL that serves OG metadata + preview image.
// Social crawlers (WhatsApp, Facebook, Telegram, Twitter) fetch this URL
// and read the Open Graph meta tags to render the preview card.
// The `site` param tells the edge function where the actual SPA is hosted,
// so it can redirect human visitors to the real listing page.
export function buildOgPreviewUrl(listing: Listing): string {
  // Listings mirrored from the main site have no preview function here;
  // share the listing page itself.
  if (listing.import_source === 'yavuzyigitgayrimenkul.com') return buildListingAppUrl(listing);
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
  const siteOrigin = publicSiteOrigin();
  return `${supabaseUrl}/functions/v1/listing-og?id=${encodeURIComponent(listing.id)}&site=${encodeURIComponent(siteOrigin)}`;
}

// Builds the direct SPA listing URL (where the user lands after clicking
// the preview card). Uses hash routing to stay compatible with the SPA.
export function buildListingAppUrl(listing: Listing): string {
  if (typeof window === 'undefined') return '';
  const origin = publicSiteOrigin();
  const key = encodeURIComponent(listing.slug || listing.id);
  return origin ? `${origin}/ilan/${key}` : `/ilan/${key}`;
}

// Builds the share text used with the native Web Share API.
// This is what appears in the share sheet's text field — it includes
// the OG preview URL so platforms that don't crawl OG tags still show
// a link, and platforms that DO crawl will show the rich preview.
export function buildShareText(listing: Listing): string {
  const title = listing.title || 'İlan';
  const price = formatTRY(listing.price);
  const location = `${listing.district} / ${listing.neighborhood}`;
  return `${title} — ${location} • ${price}`;
}

// Shares a listing via the native device share sheet with the OG preview URL,
// or falls back to clipboard. Returns the outcome so callers can show
// the appropriate UI feedback.
export async function shareListing(
  listing: Listing,
): Promise<'shared' | 'copied' | 'failed'> {
  const ogUrl = buildOgPreviewUrl(listing);
  const text = buildShareText(listing);
  const shareUrl = buildListingAppUrl(listing);

  // Try the native Web Share API first (mobile + supported desktop browsers).
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: text, text, url: shareUrl });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return 'failed';
    }
  }

  // Fallback: copy to clipboard.
  const clipboardText = `${text}\n${shareUrl}`;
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
