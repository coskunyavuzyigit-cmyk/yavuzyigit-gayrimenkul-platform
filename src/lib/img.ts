// Site Cloudflare Workers'tan yayınlanıyor (Kasım 2026'da Vercel'den taşındı; Vercel bağlantısı Aralık 2026'da
// kaldırıldı). Görsel küçültücü yok: ana site fotoğrafları yüklerken zaten küçültüyor (en çok 1920 px JPEG),
// bu yüzden görseller olduğu gibi verilir. İleride küçültücü gelirse buradaki iki işlev değişir, çağıranlar değil.

export function optimizedImage(url: string | null | undefined, width: number): string {
  void width; // küçültücü yokken genişlik kullanılmaz
  return url || '';
}

export function optimizedSrcSet(url: string | null | undefined): string | undefined {
  void url; // tek boy: srcset gerekmez
  return undefined;
}
