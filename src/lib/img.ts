// Listing photos live on the main site and are full-size originals. Route them
// through Vercel's image optimizer (resized + WebP) so phones download ~10x less.
// Video covers (gunluk-video) are ~0.5 MB JPEGs; they go through the optimizer too.
// Every prefix here must also be listed under images.remotePatterns in vercel.json.
const ALLOWED = [
  'https://yavuzyigitgayrimenkul.com/api/public/',
  'https://jtguowhsagoihxdqqshf.supabase.co/storage/v1/object/public/gunluk-video/',
];
const allowed = (url: string) => ALLOWED.some((p) => url.startsWith(p));
const WIDTHS = [320, 480, 640, 828, 1080];

function snap(w: number): number {
  return WIDTHS.find((x) => x >= w) ?? WIDTHS[WIDTHS.length - 1];
}

export function optimizedImage(url: string | null | undefined, width: number): string {
  if (!url) return '';
  if (!allowed(url)) return url;
  return `/_vercel/image?url=${encodeURIComponent(url)}&w=${snap(width)}&q=70`;
}

export function optimizedSrcSet(url: string | null | undefined): string | undefined {
  if (!url || !allowed(url)) return undefined;
  return [480, 640, 828].map((w) => `${optimizedImage(url, w)} ${w}w`).join(', ');
}
