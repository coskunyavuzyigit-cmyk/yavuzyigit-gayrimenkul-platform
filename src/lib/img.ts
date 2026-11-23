// Kasım 2026: site Vercel'den Cloudflare'e taşındı; Vercel görsel küçültücüsü (/_vercel/image)
// yok. Ana site fotoğrafları yüklerken zaten küçültüyor (en çok 1920 px JPEG), bu yüzden
// görseller olduğu gibi verilir. Küçültücü geri gelirse KUCULTUCU açılabilir.
const ALLOWED = [
  'https://yavuzyigitgayrimenkul.com/api/public/',
  'https://jtguowhsagoihxdqqshf.supabase.co/storage/v1/object/public/gunluk-video/',
];
const KUCULTUCU = false;
const allowed = (url: string) => KUCULTUCU && ALLOWED.some((p) => url.startsWith(p));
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
