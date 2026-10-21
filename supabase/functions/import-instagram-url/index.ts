// Instagram Reels/Gönderi URL'sinden tek ilan içe aktarma.
// Frontend: { url: string, publish?: boolean }
// Strateji:
//   1) oEmbed (graph.facebook.com/v19.0/instagram_oembed) — caption + thumbnail
//   2) Sayfa HTML'ini fetch edip <meta property="og:..."> ve JSON-LD'den
//      caption, video URL, kapak görseli çıkar
//   3) Hata durumunda kullanıcıya net mesaj döner; sistem asla çökmez.
// Medya Storage'a yüklenir, ilan taslak (varsayılan) veya yayında olarak kaydedilir.
// Eksik alanlar boş bırakılır; regex ile fiyat/m² çıkarılmaya çalışılır.

import { createClient as createSupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { requireAdmin, withCors } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface ImportResult {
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
  status: "draft" | "published";
  warnings: string[];
  error?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  const auth = await requireAdmin(req);
  if (!auth.ok) return withCors(auth.response, corsHeaders);
  if (req.method !== "POST") {
    return json({ error: "Yalnızca POST desteklenir." }, 405);
  }

  try {
    const body = await req.json().catch(() => null) as
      | { url?: string; publish?: boolean }
      | null;
    const rawUrl = (body?.url ?? "").trim();
    if (!rawUrl) {
      return json({ error: "Instagram URL gereci zorunlu." }, 400);
    }
    if (!/^https?:\/\/(www\.)?instagram\.com\//i.test(rawUrl)) {
      return json({ error: "Geçersiz URL — yalnızca instagram.com bağlantıları desteklenir." }, 400);
    }
    const publish = !!body?.publish;

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const sb = createSupabaseClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
    });

    const warnings: string[] = [];
    let caption: string | null = null;
    let videoUrl: string | null = null;
    let coverImage: string | null = null;
    let permalink = rawUrl;

    // --- 1) oEmbed denemesi (genelde 403 döner, yine de deneyelim) ---
    try {
      const oembed = await fetchInstagramOembed(rawUrl);
      if (oembed) {
        caption = oembed.caption ?? caption;
        coverImage = oembed.thumbnail_url ?? coverImage;
        if (oembed.type === "video") {
          // oEmbed doğrudan video dosyası vermez; HTML'den çekeriz.
        }
      }
    } catch {
      // sessiz geç: HTML stratejisine düş
    }

    // --- 2) HTML fetch + meta/JSON-LD parse ---
    const htmlData = await fetchInstagramHtml(rawUrl);
    if (htmlData) {
      permalink = htmlData.permalink ?? permalink;
      if (!caption) caption = htmlData.caption ?? null;
      if (!coverImage) coverImage = htmlData.coverImage ?? null;
      if (!videoUrl) videoUrl = htmlData.videoUrl ?? null;
    }

    if (!caption && !coverImage && !videoUrl) {
      return json({
        ok: false,
        error:
          "Instagram gönderisinden veri çekilemedi. Hesap gizli olabilir, bağlantı silinmiş olabilir veya Instagram bot engeli uygulamış olabilir. Lütfen gönderiye tarayıcıda erişebildiğinizden emin olun.",
      }, 422);
    }

    // --- 3) Açıklamadan yapılandırılmış alanları çıkar ---
    const extracted = extractFactsFromCaption(caption ?? "");

    // --- 4) Medyayı Storage'a yükle ---
    const galleryImages: string[] = [];
    const galleryVideos: string[] = [];

    if (coverImage) {
      const uploaded = await downloadAndUpload(
        sb,
        coverImage,
        "listing-images",
        `imports/ig-url-cover-${Date.now()}.jpg`,
        "image/jpeg",
      );
      if (uploaded) {
        galleryImages.push(uploaded);
        coverImage = uploaded;
      } else {
        warnings.push("Kapak görseli Storage'a yüklenemedi; orijinal URL korunuyor.");
      }
    }

    if (videoUrl) {
      const ext = videoUrl.includes(".mp4") ? "mp4" : "mp4";
      const uploaded = await downloadAndUpload(
        sb,
        videoUrl,
        "listing-videos",
        `imports/ig-url-video-${Date.now()}.${ext}`,
        `video/${ext}`,
      );
      if (uploaded) {
        galleryVideos.push(uploaded);
        videoUrl = uploaded;
      } else {
        warnings.push("Video Storage'a yüklenemedi; orijinal URL korunuyor.");
      }
    }

    // --- 5) İlanı oluştur ---
    const title = buildTitle(caption, extracted);
    const listingPayload = {
      title,
      district: extracted.district || "Karasu",
      neighborhood: extracted.neighborhood || null,
      price: extracted.price || 0,
      area_m2: extracted.area_m2 || 0,
      ada: extracted.ada || null,
      parsel: extracted.parsel || null,
      zoning_status: extracted.zoning_status || null,
      description: caption ?? null,
      cover_image: coverImage ?? null,
      gallery_images: galleryImages,
      gallery_videos: galleryVideos,
      is_featured: false,
      estimated_roi_percentage: 0,
      status: publish ? ("published" as const) : ("draft" as const),
      import_source: "instagram_url",
      import_raw_post_id: permalink,
      latitude: 0,
      longitude: 0,
    };

    const { data: inserted, error: insertErr } = await sb
      .from("listings")
      .insert(listingPayload)
      .select("id,title")
      .single();

    if (insertErr) {
      return json({ ok: false, error: `İlan kayıt hatası: ${insertErr.message}` }, 500);
    }

    const result: ImportResult = {
      ok: true,
      listing_id: inserted?.id,
      title: inserted?.title ?? title,
      caption,
      video_url: videoUrl,
      cover_image: coverImage,
      gallery_images: galleryImages,
      gallery_videos: galleryVideos,
      extracted,
      status: publish ? "published" : "draft",
      warnings,
    };
    return json(result, 200);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ---------------------------------------------------------------------------
// oEmbed — Meta genellikle 403 verir, yine de deniyoruz.
// ---------------------------------------------------------------------------
async function fetchInstagramOembed(
  url: string,
): Promise<{ caption: string | null; thumbnail_url: string | null; type: string } | null> {
  const endpoint = `https://graph.facebook.com/v19.0/instagram_oembed?url=${encodeURIComponent(url)}&fields=caption,thumbnail_url,type&access_token=xxx`;
  try {
    const res = await fetch(endpoint, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      caption: data?.caption ?? null,
      thumbnail_url: data?.thumbnail_url ?? null,
      type: data?.type ?? "rich",
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// HTML fetch + meta etiketleri + JSON-LD parse
// ---------------------------------------------------------------------------
async function fetchInstagramHtml(
  url: string,
): Promise<{
  caption: string | null;
  coverImage: string | null;
  videoUrl: string | null;
  permalink: string | null;
} | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
    });
    if (!res.ok) return null;
    const html = await res.text();

    // <meta property="og:title" content="...">
    const ogTitle = metaContent(html, "og:title");
    const ogDescription = metaContent(html, "og:description");
    const ogImage = metaContent(html, "og:image");
    const ogVideo = metaContent(html, "og:video") || metaContent(html, "og:video:url") || metaContent(html, "og:video:secure_url");
    const twitterPlayer = metaContent(html, "twitter:player:stream");

    // JSON-LD'den caption/varsa video
    const ld = extractJsonLd(html);

    // Caption: og:description en güvenilir, sonra ld.description
    const caption = ogDescription ?? ld?.description ?? ogTitle ?? null;

    // Kapak: og:image, ld.thumbnailUrl
    const coverImage = ogImage ?? ld?.thumbnailUrl ?? null;

    // Video: og:video, twitter:player:stream, ld.contentUrl
    const videoUrl = ogVideo ?? twitterPlayer ?? ld?.contentUrl ?? null;

    return {
      caption,
      coverImage,
      videoUrl,
      permalink: null,
    };
  } catch {
    return null;
  }
}

function metaContent(html: string, prop: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`,
    "i",
  );
  const m = html.match(re);
  if (m) return m[1].trim();
  // content önce geliyorsa
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`,
    "i",
  );
  const m2 = html.match(re2);
  return m2 ? m2[1].trim() : null;
}

interface JsonLd {
  description?: string;
  contentUrl?: string;
  thumbnailUrl?: string;
}

function extractJsonLd(html: string): JsonLd | null {
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i;
  const m = html.match(re);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[1].trim());
    if (Array.isArray(parsed)) {
      return parsed.find((p) => p && typeof p === "object") ?? null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Caption'dan yapılandırılmış ilan alanları (regex)
// ---------------------------------------------------------------------------
function extractFactsFromCaption(text: string) {
  const t = text || "";
  const districts = ["Karasu", "Kocaali", "Serdivan", "Adapazarı", "Erenler", "Arifiye", "Sapanca", "Pamukova", "Geyve", "Hendek", "Akyazı", "Ferizli", "Kaynarca", "Söğütlü", "Taraklı"];
  let district = "";
  for (const d of districts) {
    if (new RegExp(`\\b${d}\\b`, "i").test(t)) { district = d; break; }
  }

  const neighborhood = findToken(t, /mahalle[:\s]+([\wçğıöşü ]+)/i) ||
    findToken(t, /köy[:\s]+([\wçğıöşü ]+)/i) || "";

  let area_m2 = findNumber(t, /([\d.,]+)\s*m[²2]/i) ?? 0;
  if (area_m2 === 0) {
    const donum = findNumber(t, /([\d.,]+)\s*dönüm/i);
    if (donum && donum > 0) area_m2 = donum * 1000;
  }

  const price = findNumber(t, /(fiyat[:\s]+|₺|tl|try)\s*([\d.\s]+)/i) ?? 0;
  const ada = findToken(t, /ada[:\s]+([\w-]+)/i);
  const parsel = findToken(t, /parsel[:\s]+([\w-]+)/i);

  let zoning = "";
  if (/turizm/i.test(t)) zoning = "Turizm Alanı";
  else if (/ticari/i.test(t)) zoning = "Ticari Alan";
  else if (/konut/i.test(t)) zoning = "Konut Alanı";
  else if (/tarla|tarımsal/i.test(t)) zoning = "Tarımsal Arazi";
  else if (/arsa/i.test(t)) zoning = "Arsa";
  else if (/imarlı/i.test(t)) zoning = "İmarlı";
  else zoning = findToken(t, /imar[:\s]+([\wçğıöşü ]+)/i);

  return {
    price,
    area_m2,
    district,
    neighborhood,
    ada,
    parsel,
    zoning_status: zoning,
  };
}

function buildTitle(caption: string | null, facts: { district: string; area_m2: number }): string {
  if (caption) {
    const firstLine = caption.split("\n")[0]?.trim();
    if (firstLine && firstLine.length > 5) return firstLine.slice(0, 120);
  }
  const parts: string[] = [];
  if (facts.district) parts.push(facts.district);
  if (facts.area_m2 > 0) parts.push(`${facts.area_m2} m²`);
  if (parts.length > 0) return `Instagram İlanı — ${parts.join(" ")}`;
  return "Instagram'dan Aktarılan İlan";
}

function findNumber(text: string, re: RegExp): number | null {
  const m = text.match(re);
  if (!m) return null;
  const raw = (m[2] ?? m[1] ?? "").replace(/\./g, "").replace(",", ".");
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

function findToken(text: string, re: RegExp): string {
  const m = text.match(re);
  return m ? m[1].trim() : "";
}

// ---------------------------------------------------------------------------
// Medya indir + Storage'a yükle
// ---------------------------------------------------------------------------
async function downloadAndUpload(
  sb: ReturnType<typeof createSupabaseClient>,
  url: string,
  bucket: string,
  path: string,
  contentType: string,
): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36" },
      redirect: "follow",
    });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    const { error } = await sb.storage.from(bucket).upload(path, buf, {
      contentType,
      upsert: true,
    });
    if (error) return null;
    const { data } = sb.storage.from(bucket).getPublicUrl(path);
    return data?.publicUrl ?? null;
  } catch {
    return null;
  }
}
