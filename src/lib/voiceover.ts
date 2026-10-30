import { supabase } from '@/lib/supabase';
import type { Listing } from '@/lib/supabase';
import { BRAND_NAME } from '@/lib/brand';

export type VoiceProfileKey = 'corporate_male' | 'warm_female';

export interface VoiceProfile {
  key: VoiceProfileKey;
  label: string;
  description: string;
}

export const VOICE_PROFILES: VoiceProfile[] = [
  {
    key: 'corporate_male',
    label: 'Kurumsal & Tok Erkek Sesi',
    description: 'Lüks villa ve lansman projeleri için güven veren anlatım',
  },
  {
    key: 'warm_female',
    label: 'Sıcak & Dinamik Kadın Sesi',
    description: 'Konut ve yaşam alanı tanıtımları için akıcı anlatım',
  },
];

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

/**
 * Metni seslendirmeye uygun hale getirir: fiyat ve sayıları Türkçe okunuşa
 * çevirir, cümle aralarına duraksama ekler. Sunucu tarafındaki formatter ile
 * aynı kuralları uygular (admin panelinde önizleme için).
 */
export function formatPriceWords(text: string): string {
  let out = text.replace(
    /(\d{1,3}(?:[.,]\d{3})+)(\s*(?:₺|TL|TRY|türk lirası|türk lirasi))?/gi,
    (m: string, digits: string, suffix: string) => {
      const plain = parseInt(digits.replace(/[.,]/g, ''), 10);
      if (Number.isNaN(plain)) return m;
      const words = numberToWordsTurkish(plain);
      return suffix ? `${words} Türk Lirası` : words;
    },
  );
  out = out.replace(/%\s*(\d+(?:[.,]\d+)?)/g, (m: string, num: string) => {
    const val = parseFloat(num.replace(',', '.'));
    if (Number.isNaN(val)) return m;
    return `Yüzde ${numberToWordsTurkish(Math.floor(val))}`;
  });
  out = out.replace(/([.!?])\s+/g, '$1 ... ');
  return out;
}

const ONES = ['', 'Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz'];
const TENS = ['', 'On', 'Yirmi', 'Otuz', 'Kırk', 'Elli', 'Altmış', 'Yetmiş', 'Seksen', 'Doksan'];
const GROUPS = ['', 'Bin', 'Milyon', 'Milyar', 'Trilyon'];

function threeDigitsToWords(n: number): string {
  const hundreds = Math.floor(n / 100);
  const tens = Math.floor((n % 100) / 10);
  const ones = n % 10;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(hundreds === 1 ? 'Yüz' : `${ONES[hundreds]} Yüz`);
  if (tens > 0) parts.push(TENS[tens]);
  if (ones > 0) parts.push(ONES[ones]);
  return parts.join(' ');
}

function numberToWordsTurkish(value: number): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return 'Sıfır';
  const groups: number[] = [];
  let rest = n;
  while (rest > 0) {
    groups.push(rest % 1000);
    rest = Math.floor(rest / 1000);
  }
  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    if (i === 0) {
      words.push(threeDigitsToWords(g));
    } else if (g === 1 && i === 1) {
      words.push('Bin');
    } else {
      words.push(`${threeDigitsToWords(g)} ${GROUPS[i]}`);
    }
  }
  return words.join(' ');
}

/** İlan verilerinden varsayılan seslendirme script'i üretir. */
export function buildDefaultVoiceoverScript(l: Listing): string {
  const parts: string[] = [];
  parts.push(`${l.district} ${l.neighborhood} konumunda, ${l.title}.`);
  if (l.area_m2 > 0) {
    parts.push(`${new Intl.NumberFormat('tr-TR').format(l.area_m2)} metrekare.`);
  }
  if (l.description && l.description.trim()) {
    const short = l.description.trim().slice(0, 400);
    parts.push(short);
  }
  if (l.price > 0) {
    parts.push(`Liste fiyatı ${new Intl.NumberFormat('tr-TR').format(l.price)} Türk Lirası.`);
  }
  parts.push(`${BRAND_NAME} güvencesiyle detaylı bilgi ve yer görme randevusu için bizimle iletişime geçin.`);
  return parts.join(' ');
}

export interface GenerateVoiceoverResult {
  audioUrl: string;
  formattedScript: string;
}

/**
 * Manus AI ses motoru ile MP3 üretir ve Supabase Storage'daki property-audio bucket'ına
 * yükler. Dönen URL veritabanındaki audio alanına kaydedilir; böylece aynı
 * ilan için tekrarlanan API maliyeti oluşmaz.
 */
export async function generateAndUploadVoiceover(
  script: string,
  voice: VoiceProfileKey,
  listingId: string,
): Promise<GenerateVoiceoverResult> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) throw new Error('Seslendirme oluşturmak için giriş yapmalısınız.');

  const res = await fetch(`${SUPABASE_URL}/functions/v1/generate-voiceover`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Apikey: ANON_KEY,
    },
    body: JSON.stringify({ text: script, voice }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Seslendirme isteği başarısız oldu (${res.status}).`);
  }

  const data = await res.json();
  if (!data?.audioBase64 || typeof data.audioBase64 !== 'string') {
    throw new Error('Ses dosyası alınamadı.');
  }

  const binary = atob(data.audioBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'audio/mpeg' });

  const path = `${listingId}/overview-${Date.now()}.mp3`;
  const { error: uploadError } = await supabase.storage
    .from('property-audio')
    .upload(path, blob, { contentType: 'audio/mpeg', upsert: false });
  if (uploadError) throw new Error(`Ses dosyası yüklenemedi: ${uploadError.message}`);

  const { data: publicUrl } = supabase.storage.from('property-audio').getPublicUrl(path);
  if (!publicUrl?.publicUrl) throw new Error('Ses dosyası adresi alınamadı.');

  return { audioUrl: publicUrl.publicUrl, formattedScript: data.formattedScript ?? script };
}

// =================== Manus AI — script & description enrichment ===================

export interface ManusListingPayload {
  title: string;
  district: string;
  neighborhood: string;
  price: number;
  area_m2: number;
  ada?: string | null;
  parsel?: string | null;
  zoning_status?: string | null;
  description?: string | null;
  infrastructure?: Record<string, boolean> | string[] | null;
  estimated_roi_percentage?: number | null;
}

async function callManusAi(action: "voiceover_script" | "enrich_description", payload: ManusListingPayload): Promise<string> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) throw new Error("Manus AI kullanmak için giriş yapmalısınız.");

  const res = await fetch(`${SUPABASE_URL}/functions/v1/manus-ai`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Apikey: ANON_KEY,
    },
    body: JSON.stringify({ action, payload }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Manus AI isteği başarısız oldu (${res.status}).`);
  }

  const data = await res.json();
  const output: string | undefined = data?.output;
  if (!output || typeof output !== "string") {
    throw new Error("Manus AI çıktı üretmedi. Lütfen tekrar deneyin.");
  }
  return output.trim();
}

/** Manus AI ile profesyonel seslendirme script'i üretir. */
export async function generateManusVoiceoverScript(listing: ManusListingPayload): Promise<string> {
  return callManusAi("voiceover_script", listing);
}

/** Manus AI ile ham ilan verilerinden SEO uyumlu açıklama üretir. */
export async function enrichDescriptionWithManus(listing: ManusListingPayload): Promise<string> {
  return callManusAi("enrich_description", listing);
}
