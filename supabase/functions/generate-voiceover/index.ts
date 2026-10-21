// Manus AI seslendirme proxy'si — API anahtarı sunucu tarafında tutulur.
// POST { text, voice: 'corporate_male' | 'warm_female' }
// Returns { audioBase64, mimeType, formattedScript }

import { createClient as createSupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { requireAdmin, withCors } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const VOICES: Record<string, string> = {
  corporate_male: "onwK4e9ZLuTAKqWW03F9", // Daniel — kurumsal & tok erkek sesi
  warm_female: "EXAVITQu4vr4xnSDxMaL", // Sarah — sıcak & dinamik kadın sesi
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  const auth = await requireAdmin(req);
  if (!auth.ok) return withCors(auth.response, corsHeaders);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    let apiKey = (Deno.env.get("ELEVENLABS_API_KEY") ?? "").trim();
    if (!apiKey && supabaseUrl && serviceKey) {
      const { data } = await createSupabaseClient(supabaseUrl, serviceKey)
        .from("site_settings")
        .select("elevenlabs_api_key")
        .eq("id", 1)
        .maybeSingle();
      apiKey = (data?.elevenlabs_api_key ?? "").trim();
    }
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: "Manus AI ses anahtarı yapılandırılmamış. Yönetim paneli > Sistem Ayarları bölümünden ekleyin." }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (req.method !== "POST") {
      return new Response(
        JSON.stringify({ error: "Yalnızca POST desteklenir." }),
        { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = await req.json().catch(() => null);
    const rawText: string = typeof body?.text === "string" ? body.text : "";
    const voiceKey: string = typeof body?.voice === "string" ? body.voice : "corporate_male";

    if (!rawText.trim()) {
      return new Response(
        JSON.stringify({ error: "Seslendirme metni boş olamaz." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (rawText.length > 5000) {
      return new Response(
        JSON.stringify({ error: "Seslendirme metni 5000 karakteri aşamaz." }),
        { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const voiceId = VOICES[voiceKey] ?? VOICES.corporate_male;
    const formatted = formatForSpeech(rawText);

    const payload = {
      text: formatted,
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability: 0.55,
        similarity_boost: 0.75,
        style: 0.15,
        use_speaker_boost: true,
      },
    };

    const ttsRes = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify(payload),
      },
    );

    if (!ttsRes.ok) {
      const detail = await ttsRes.text();
      return new Response(
        JSON.stringify({ error: `Manus AI seslendirme hatası (${ttsRes.status}): ${detail.slice(0, 300)}` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const audioBuffer = await ttsRes.arrayBuffer();
    const bytes = new Uint8Array(audioBuffer);
    let binary = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    const audioBase64 = btoa(binary);

    return new Response(
      JSON.stringify({ audioBase64, mimeType: "audio/mpeg", formattedScript: formatted }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

// ---------- Turkish number & price to speech-text formatting ----------

const ONES = ["", "Bir", "İki", "Üç", "Dört", "Beş", "Altı", "Yedi", "Sekiz", "Dokuz"];
const TENS = ["", "On", "Yirmi", "Otuz", "Kırk", "Elli", "Altmış", "Yetmiş", "Seksen", "Doksan"];
const GROUPS = ["", "Bin", "Milyon", "Milyar", "Trilyon"];

function threeDigitsToWords(n: number): string {
  const hundreds = Math.floor(n / 100);
  const tens = Math.floor((n % 100) / 10);
  const ones = n % 10;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(hundreds === 1 ? "Yüz" : `${ONES[hundreds]} Yüz`);
  if (tens > 0) parts.push(TENS[tens]);
  if (ones > 0) parts.push(ONES[ones]);
  return parts.join(" ");
}

function numberToWordsTurkish(value: number): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return "Sıfır";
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
      words.push("Bin"); // "Bir Bin" değil, sadece "Bin"
    } else {
      words.push(`${threeDigitsToWords(g)} ${GROUPS[i]}`);
    }
  }
  return words.join(" ");
}

function formatPriceTurkish(text: string): string {
  // "15.500.000 ₺" / "15,500,000 TL" / "15.500.000" biçimlerini yakala
  return text.replace(
    /(\d{1,3}(?:[.,]\d{3})+)(\s*(?:₺|TL|TRY|türk lirası|türk lirasi))?/gi,
    (m: string, digits: string, suffix: string) => {
      const plain = parseInt(digits.replace(/[.,]/g, ""), 10);
      if (Number.isNaN(plain)) return m;
      const words = numberToWordsTurkish(plain);
      return suffix ? `${words} Türk Lirası` : words;
    },
  );
}

function formatSmallNumbersTurkish(text: string): string {
  // "4+1" -> "Dört artı Bir"
  let out = text.replace(/(\d+)\s*\+\s*(\d+)/g, (m: string, a: string, b: string) => {
    const ai = parseInt(a, 10);
    const bi = parseInt(b, 10);
    if (Number.isNaN(ai) || Number.isNaN(bi) || ai > 9 || bi > 9) return m;
    return `${ONES[ai]} artı ${ONES[bi]}`;
  });
  // "300 m²" / "300m2" -> "Üç Yüz Metrekare"
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*(?:m²|m2|metrekare|mkare)/gi, (m: string, num: string) => {
    const val = parseFloat(num.replace(",", "."));
    if (Number.isNaN(val)) return m;
    const whole = Math.floor(val);
    const frac = Math.round((val - whole) * 100);
    const wholeWords = numberToWordsTurkish(whole);
    if (frac === 0) return `${wholeWords} Metrekare`;
    return `${wholeWords} Nokta ${ONES[frac] ?? frac} Metrekare`;
  });
  // "250 metre" -> "İki Yüz Elli Metre" (mesafe okunuşu)
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*(?:metre|mt\b)/gi, (m: string, num: string) => {
    const val = parseFloat(num.replace(",", "."));
    if (Number.isNaN(val)) return m;
    return `${numberToWordsTurkish(Math.floor(val))} Metre`;
  });
  // "%30" -> "Yüzde Otuz"
  out = out.replace(/%\s*(\d+(?:[.,]\d+)?)/g, (m: string, num: string) => {
    const val = parseFloat(num.replace(",", "."));
    if (Number.isNaN(val)) return m;
    return `Yüzde ${numberToWordsTurkish(Math.floor(val))}`;
  });
  // "2 kat" -> "İki Kat"
  out = out.replace(/(\d+)\s*kat/gi, (m: string, num: string) => {
    const val = parseInt(num, 10);
    if (Number.isNaN(val)) return m;
    return `${numberToWordsTurkish(val)} Kat`;
  });
  return out;
}

function formatForSpeech(text: string): string {
  let out = formatPriceTurkish(text);
  out = formatSmallNumbersTurkish(out);
  // Kalan bağımsız 1-2 haneli sayıları okunuşa çevir
  out = out.replace(/(?<![\d.,])\d{1,2}(?![\d.,])/g, (m: string) => {
    const val = parseInt(m, 10);
    if (val < ONES.length && ONES[val]) return ONES[val];
    return numberToWordsTurkish(val);
  });
  // Cümle ve paragraf aralarına doğal duraksama
  out = out.replace(/([.!?])\s+/g, "$1 ... ");
  out = out.replace(/\n{2,}/g, "\n\n... ... ...\n\n");
  return out.trim();
}
