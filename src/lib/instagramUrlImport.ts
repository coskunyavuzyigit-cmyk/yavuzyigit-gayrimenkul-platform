import { supabase } from '@/lib/supabase';
// Instagram Reels/Gönderi URL'sinden tek ilan içe aktarma.
// Admin panelindeki "Instagram'dan İlan Aktar" sekmesi tarafından çağrılır.
// Sunucu tarafındaki import-instagram-url edge fonksiyonunu kullanır.

export interface IgUrlImportPreview {
  ok: boolean;
  listing_id?: string;
  title: string;
  caption: string | null;
  video_url: string | null;
  cover_image: string | null;
  gallery_images: string[];
  gallery_videos: string[];
  extracted: {
    price: number;
    area_m2: number;
    district: string;
    neighborhood: string;
    ada: string;
    parsel: string;
    zoning_status: string;
  };
  status: 'draft' | 'published';
  warnings: string[];
  error?: string;
}

export async function importInstagramUrl(
  url: string,
  publish: boolean,
): Promise<IgUrlImportPreview> {
  const sessionToken = (await supabase.auth.getSession()).data.session?.access_token;
  if (!sessionToken) throw new Error('Bu işlem için yönetici girişi gerekli.');
  const endpoint = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/import-instagram-url`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
      Apikey: (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '') as string,
    },
    body: JSON.stringify({ url, publish }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error ?? `İçe aktarım başarısız (${res.status})`);
  }
  if (!data.ok && data.error) {
    throw new Error(data.error);
  }
  return data as IgUrlImportPreview;
}

export function isValidInstagramUrl(url: string): boolean {
  return /^https?:\/\/(www\.)?instagram\.com\//i.test(url.trim());
}
