// Listing photos live on the main site and are full-size originals. Route them
// through Vercel's image optimizer (resized + WebP) so phones download ~10x less.
const ALLOWED = 'https://yavuzyigitgayrimenkul.com/api/public/';
const WIDTHS = [320, 480, 640, 828, 1080];

function snap(w: number): number {
  return WIDTHS.find((x) => x >= w) ?? WIDTHS[WIDTHS.length - 1];
}

export function optimizedImage(url: string | null | undefined, width: number): string {
  if (!url) return '';
  if (!url.startsWith(ALLOWED)) return url;
  return `/_vercel/image?url=${encodeURIComponent(url)}&w=${snap(width)}&q=70`;
}

export function optimizedSrcSet(url: string | null | undefined): string | undefined {
  if (!url || !url.startsWith(ALLOWED)) return undefined;
  return [480, 640, 828].map((w) => `${optimizedImage(url, w)} ${w}w`).join(', ');
}
