// Ana sitenin (yavuzyigitgayrimenkul.com) anahtarsız, salt okunur kapıları.
// karasukocaali.com ilanları, parselleri ve videoları buradan okur — ana site nereden
// gösteriyorsa (Cloudflare R2 kopyası + D1) bu site de oradan gösterir; Supabase'e gitmez.
// Neden: Kasım 2026'da Supabase kotası doldu ve kilitlendi; ana site Cloudflare'e taşındı.
export const ANA = 'https://yavuzyigitgayrimenkul.com/api/public/';

export type Row = Record<string, unknown>;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

/** Ana sitenin kapısından JSON (Cloudflare önbelleği 60 sn). Hata/erişilemezse null. */
export async function anaJson<T>(yol: string, ttl = 60): Promise<T | null> {
  try {
    const r = await fetch(ANA + yol, {
      headers: { accept: 'application/json', 'user-agent': 'karasukocaali.com' },
      cf: { cacheTtl: ttl, cacheEverything: true },
    } as RequestInit);
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

/** Ziyaretçiye açık ilanlar (ana sitedeki liste; gizli/taslak/satılmış zaten yok). */
export async function anaIlanlar(): Promise<Row[]> {
  const d = await anaJson<Row[] | { listings?: Row[] }>('ilan-listesi');
  const liste = Array.isArray(d) ? d : (d?.listings ?? []);
  return liste.filter((r) => !['passive', 'sold', 'draft'].includes(str(r.status) || 'published'));
}

/** Slug ya da kimlikle ilan; adı değişmiş ilanda eski slug'ın sonundaki kimlik parçasıyla bulur. */
export async function anaIlanBul(key: string): Promise<Row | null> {
  if (!key) return null;
  const liste = await anaIlanlar();
  const tam = liste.find((r) => str(r.slug) === key || str(r.id) === key);
  if (tam) return tam;
  const tail = key.match(/-(ilan_\d+|\d{6})$/)?.[1];
  return tail ? (liste.find((r) => str(r.slug).endsWith(`-${tail}`)) ?? null) : null;
}

export type AnaVideo = {
  id: string;
  baslik: string | null;
  aciklama: string | null;
  hashtagler: string[] | null;
  video_url: string;
  kapak_url: string | null;
  ilan: Row | null;
};

export async function anaVideo(id: string): Promise<AnaVideo | null> {
  const d = await anaJson<{ video?: AnaVideo }>(`videolar?id=${encodeURIComponent(id)}`);
  return d?.video ?? null;
}

export async function anaVideoKod(kod: string): Promise<string | null> {
  const d = await anaJson<{ id?: string | null }>(`videolar?kod=${encodeURIComponent(kod)}`);
  return d?.id ?? null;
}
