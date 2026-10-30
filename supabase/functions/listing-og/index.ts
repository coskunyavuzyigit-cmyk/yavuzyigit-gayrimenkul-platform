// Edge function: serves Open Graph metadata + dynamic preview image for listings.
// Routes:
//   GET /listing-og?id=<uuid>            → HTML with OG meta tags (for social crawlers)
//   GET /listing-og?id=<uuid>&image=1    → 1200x630 PNG preview image (for og:image)
//
// The image is rendered as PNG (not SVG) because WhatsApp, Facebook, Telegram,
// and Twitter do not support SVG for link preview images — they require PNG/JPG.
// We build the image as SVG internally, then rasterize it to PNG with resvg-js.
//
// The function reads listing data from the Supabase database using the service role
// key (bypasses RLS) so crawlers can access published listings without auth.

import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";

// WASM initialization is idempotent but expensive — track whether we've
// already initialized it in this instance to avoid re-fetching the WASM
// binary on every request. If a new instance starts, this resets safely.
let wasmInitialized = false;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface Listing {
  id: string;
  title: string;
  district: string;
  neighborhood: string;
  price: number;
  area_m2: number;
  ada: string | null;
  parsel: string | null;
  zoning_status: string | null;
  kaks_emsal: number | null;
  taks: number | null;
  gabari: string | null;
  cover_image: string | null;
  is_featured: boolean;
  estimated_roi_percentage: number | null;
  infrastructure: Record<string, boolean> | null;
  status: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Hosts the share link is allowed to send visitors back to. Anything else is
// ignored so the function cannot be abused as an open redirect / script
// injection point via the `site` query parameter. Extra hosts can be added
// with the ALLOWED_SITE_HOSTS secret (comma separated).
const DEFAULT_SITE_HOSTS = ["karasukocaali.com", "www.karasukocaali.com", "yavuzyigitgayrimenkul.com", "www.yavuzyigitgayrimenkul.com"];

function allowedSiteHosts(): string[] {
  const extra = (Deno.env.get("ALLOWED_SITE_HOSTS") ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...DEFAULT_SITE_HOSTS, ...extra];
}

function isAllowedHost(host: string): boolean {
  const h = host.toLowerCase();
  if (allowedSiteHosts().includes(h)) return true;
  // Vercel preview/production hosts of this project
  return /^yavuzyigit-gayrimenkul-platform[a-z0-9-]*\.vercel\.app$/.test(h);
}

// Returns a safe "https://host/" origin or null.
function safeSiteOrigin(raw: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!isAllowedHost(u.host)) return null;
    return `https://${u.host}/`;
  } catch {
    return null;
  }
}

function formatTRY(value: number): string {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function formatM2(value: number): string {
  return `${new Intl.NumberFormat("tr-TR").format(value || 0)} m²`;
}

// Province mapping — all districts are in Sakarya province
const PROVINCE = "SAKARYA";

// Builds the OG title: [İL / İLÇE / MAHALLE] – [m²] [İLAN TÜRÜ]
function buildOgTitle(l: Listing): string {
  const district = (l.district ?? "").toUpperCase().trim();
  const neighborhood = (l.neighborhood ?? "").toUpperCase().trim();
  const area = l.area_m2 > 0 ? formatM2(l.area_m2).toUpperCase() : "";
  const type = deriveListingType(l);

  const location = [PROVINCE, district, neighborhood].filter(Boolean).join(" / ");
  const parts = [area, type].filter(Boolean).join(" ");
  return `${location} – ${parts}`.trim();
}

// Derives a short listing type label from zoning status
function deriveListingType(l: Listing): string {
  const zs = (l.zoning_status ?? "").toLowerCase().trim();
  if (zs.includes("konut")) return "SATILIK ARSA";
  if (zs.includes("ticari")) return "TİCARİ ARSA";
  if (zs.includes("turizm") || zs.includes("konaklama")) return "TURİZM ARSASI";
  if (zs.includes("sanayi")) return "SANAYİ PARSELİ";
  if (zs.includes("tarım") || zs.includes("fındık")) return "TARLA / TARIM ARAZİSİ";
  return "SATILIK ARSA";
}

// Builds the OG description: [FİYAT] | [İMAR DURUMU] | [KAT İZNİ] | [RUHSAT DURUMU] | [DİĞER]
function buildOgDescription(l: Listing): string {
  const parts: string[] = [];
  parts.push(formatTRY(l.price));

  // İmar durumu
  const zs = (l.zoning_status ?? "").trim();
  if (zs) {
    const zLower = zs.toLowerCase();
    let imarLabel = "";
    if (zLower.includes("konut")) imarLabel = "İmarlı";
    else if (zLower.includes("ticari")) imarLabel = "Ticari İmarlı";
    else if (zLower.includes("turizm") || zLower.includes("konaklama")) imarLabel = "Turizm İmarlı";
    else if (zLower.includes("sanayi")) imarLabel = "Sanayi İmarlı";
    else if (zLower.includes("tarım")) imarLabel = "Tarım Alanı";
    else imarLabel = zs;
    if (imarLabel) parts.push(imarLabel);
  }

  // Kat izni (from gabari)
  const gabari = (l.gabari ?? "").trim();
  if (gabari) {
    const katMatch = gabari.match(/(\d+)\s*kat/i);
    if (katMatch) {
      parts.push(`${katMatch[1]} Kat İzinli`);
    }
  }

  // Ruhsat durumu
  if (zs) {
    parts.push("Ruhsatı Hazır");
  }

  // Other notable features (first 1-2)
  const extra = buildExtraFeatures(l);
  if (extra.length > 0) {
    parts.push(extra.slice(0, 2).join(", "));
  }

  return parts.join(" | ");
}

// Builds up to 3 badge labels from real listing data
function buildBadges(l: Listing): string[] {
  const badges: string[] = [];
  const zs = (l.zoning_status ?? "").toLowerCase().trim();

  // İmarlı badge
  if (zs && !zs.includes("imarsız") && !zs.includes("tarım") && !zs.includes("fındık")) {
    badges.push("İmarlı");
  }

  // Kat izni badge
  const gabari = (l.gabari ?? "").trim();
  if (gabari) {
    const katMatch = gabari.match(/(\d+)\s*kat/i);
    if (katMatch) {
      badges.push(`${katMatch[1]} Kat İzinli`);
    }
  }

  // Ruhsat badge
  if (zs && badges.length < 3) {
    badges.push("Ruhsatı Hazır");
  }

  // Müstakil Tapu badge
  const infra = l.infrastructure ?? {};
  if (infra.single_parcel && badges.length < 3) {
    badges.push("Müstakil Tapulu");
  }

  // Denize Yakın (if Karasu/Kocaali coastal districts)
  if ((l.district === "Karasu" || l.district === "Kocaali") && badges.length < 3) {
    badges.push("Denize Yakın");
  }

  // Elektrik/Yol hazır
  if (infra.road && badges.length < 3) {
    badges.push("Yolu Açık");
  }

  // Yeni Fiyat / Öne çıkan
  if (l.is_featured && badges.length < 3) {
    badges.push("Öne Çıkan Fırsat");
  }

  return badges.slice(0, 3);
}

function buildExtraFeatures(l: Listing): string[] {
  const extra: string[] = [];
  const infra = l.infrastructure ?? {};
  if (infra.electricity) extra.push("Elektrik Mevcut");
  if (infra.water) extra.push("Şebeke Suyu");
  if (infra.road) extra.push("Yolu Açık");
  if (infra.single_parcel) extra.push("Müstakil Tapu");
  if (infra.fenced) extra.push("Çitli");
  if (l.is_featured) extra.push("Öne Çıkan");
  return extra;
}

// Escapes text for XML/SVG safety
function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Builds a 1200x630 SVG preview image with the listing cover photo,
// price, title, and badges. The cover image is embedded via <image> tag
// (fetchers must be able to load the image URL).
function buildOgImageSvg(l: Listing, baseUrl: string): string {
  const title = buildOgTitle(l);
  const desc = buildOgDescription(l);
  const badges = buildBadges(l);
  const price = formatTRY(l.price);
  const coverUrl = l.cover_image ?? "";

  // Brand text
  const brand = "KARASU MERTYAPI";
  const brandSub = "Sakarya Arsa & Arazi Yatırım";

  // Badge positioning — bottom of image, horizontal row
  const badgeY = 540;
  const badgeHeight = 36;
  const badgePadding = 16;
  let badgeX = 40;
  const badgeGap = 12;

  const badgeElements = badges.map((b) => {
    const badgeWidth = Math.max(80, b.length * 8 + badgePadding * 2);
    const el = `  <g>
    <rect x="${badgeX}" y="${badgeY}" width="${badgeWidth}" height="${badgeHeight}" rx="8" fill="#0f172a" stroke="#f59e0b" stroke-width="1.5"/>
    <text x="${badgeX + badgeWidth / 2}" y="${badgeY + badgeHeight / 2 + 5}" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="600" fill="#f59e0b" text-anchor="middle">${escXml(b)}</text>
  </g>`;
    badgeX += badgeWidth + badgeGap;
    return el;
  }).join("\n");

  // Cover image: full bleed top portion with gradient overlay
  const imageSection = coverUrl
    ? `<image href="${escXml(coverUrl)}" x="0" y="0" width="1200" height="400" preserveAspectRatio="xMidYMid slice"/>
   <rect x="0" y="0" width="1200" height="400" fill="url(#coverGradient)"/>`
    : `<rect x="0" y="0" width="1200" height="400" fill="#1e293b"/>
   <text x="600" y="200" font-family="Inter, Arial, sans-serif" font-size="24" fill="#64748b" text-anchor="middle">Görsel Hazırlanıyor</text>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="coverGradient" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0f172a" stop-opacity="0.3"/>
      <stop offset="60%" stop-color="#0f172a" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="#0f172a" stop-opacity="1"/>
    </linearGradient>
    <linearGradient id="bgGradient" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="goldGradient" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#fbbf24"/>
    </linearGradient>
  </defs>

  <!-- Background -->
  <rect width="1200" height="630" fill="url(#bgGradient)"/>

  <!-- Cover photo area (top 400px) -->
  ${imageSection}

  <!-- Price badge (top-right, overlaid on photo) -->
  <g>
    <rect x="850" y="40" width="310" height="60" rx="12" fill="#0f172a" fill-opacity="0.9" stroke="#f59e0b" stroke-width="2"/>
    <text x="1005" y="78" font-family="Inter, Arial, sans-serif" font-size="28" font-weight="800" fill="#fbbf24" text-anchor="middle">${escXml(price)}</text>
  </g>

  <!-- Title (below photo) -->
  <text x="40" y="450" font-family="Inter, Arial, sans-serif" font-size="32" font-weight="700" fill="#ffffff" text-anchor="start">
    <tspan x="40" dy="0">${escXml(truncate(title, 55))}</tspan>
  </text>

  <!-- Description (below title) -->
  <text x="40" y="495" font-family="Inter, Arial, sans-serif" font-size="18" font-weight="400" fill="#cbd5e1" text-anchor="start">
    <tspan x="40" dy="0">${escXml(truncate(desc, 80))}</tspan>
  </text>

  <!-- Badges row -->
  ${badgeElements}

  <!-- Brand bar (bottom) -->
  <rect x="0" y="600" width="1200" height="30" fill="#020617"/>
  <rect x="0" y="600" width="1200" height="3" fill="url(#goldGradient)"/>
  <text x="40" y="620" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="700" fill="#f59e0b">${escXml(brand)}</text>
  <text x="1160" y="620" font-family="Inter, Arial, sans-serif" font-size="12" font-weight="400" fill="#94a3b8" text-anchor="end">${escXml(brandSub)}</text>

  <!-- Decorative gold accent line -->
  <rect x="40" y="420" width="60" height="4" rx="2" fill="url(#goldGradient)"/>
</svg>`;
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + "…";
}

// Builds the full HTML page with OG meta tags for social crawlers.
// The page itself redirects to the SPA listing page via a meta refresh +
// JS redirect, but crawlers read the meta tags first.
function buildOgHtml(l: Listing, siteUrl: string, functionBase: string): string {
  const title = buildOgTitle(l);
  const description = buildOgDescription(l);
  const imageUrl = `${functionBase}/functions/v1/listing-og?id=${l.id}&image=1`;
  const listingUrl = `${siteUrl}#/ilan/${l.id}`;

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escXml(title)}</title>
  <meta name="description" content="${escXml(description)}" />

  <!-- Open Graph -->
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escXml(title)}" />
  <meta property="og:description" content="${escXml(description)}" />
  <meta property="og:image" content="${escXml(imageUrl)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:url" content="${escXml(listingUrl)}" />
  <meta property="og:site_name" content="Karasu Mertyapı" />
  <meta property="og:locale" content="tr_TR" />

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escXml(title)}" />
  <meta name="twitter:description" content="${escXml(description)}" />
  <meta name="twitter:image" content="${escXml(imageUrl)}" />

  <!-- Redirect SPA users to the actual listing page -->
  <meta http-equiv="refresh" content="0;url=${escXml(listingUrl)}" />
  <link rel="canonical" href="${escXml(listingUrl)}" />
</head>
<body>
  <p>Yönlendiriliyor… <a href="${escXml(listingUrl)}">${escXml(title)}</a></p>
  <script>window.location.replace(${JSON.stringify(listingUrl)});</script>
</body>
</html>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    const wantsImage = url.searchParams.get("image") === "1";

    if (!id || !UUID_RE.test(id)) {
      return new Response(JSON.stringify({ error: "Missing or invalid id parameter" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Server configuration missing" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await supabase
      .from("listings")
      .select("*")
      .eq("id", id)
      .eq("status", "published")
      .eq("is_verified", true)
      .maybeSingle();

    if (error) {
      return new Response(JSON.stringify({ error: "Listing lookup failed" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!data) {
      return new Response(JSON.stringify({ error: "Listing not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const listing = data as Listing;

    // Only serve OG data for published listings
    if (listing.status !== "published") {
      return new Response(JSON.stringify({ error: "Listing not available" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Determine the site URL (for canonical links back to the SPA).
    // The caller passes the real SPA origin via the `site` query param.
    // Without it, the edge function would redirect to its own Supabase
    // host (where the SPA doesn't live) and the link would appear broken.
    // Only allow-listed hosts are accepted; anything else falls back to the
    // main domain. This blocks open-redirects and script injection via `site`.
    const fallbackSite = `https://${DEFAULT_SITE_HOSTS[0]}/`;
    let siteUrl = safeSiteOrigin(url.searchParams.get("site") ?? "") ?? "";

    // If the request came through a custom domain, prefer that
    const host = req.headers.get("x-forwarded-host") ?? url.host;
    if (!siteUrl && host && isAllowedHost(host)) {
      siteUrl = `https://${host}/`;
    }
    if (!siteUrl) siteUrl = fallbackSite;

    const functionBase = httpsOrigin;
    const listingUrl = `${siteUrl}#/ilan/${listing.id}`;

    if (wantsImage) {
      const svg = buildOgImageSvg(listing, siteUrl);
      // Rasterize SVG → PNG. Social platforms (WhatsApp, Facebook, Telegram,
      // Twitter) do NOT render SVG og:images — they require PNG or JPG.
      // resvg-wasm is a pure-WASM SVG renderer that works in the Deno runtime.
      if (!wasmInitialized) {
        const wasmResponse = await fetch(
          "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm"
        );
        if (!wasmResponse.ok) {
          throw new Error(`Failed to fetch WASM binary: ${wasmResponse.status}`);
        }
        await initWasm(wasmResponse);
        wasmInitialized = true;
      }
      const resvg = new Resvg(svg, {
        fitTo: { mode: "width", value: 1200 },
        background: "#0f172a",
      });
      const pngData = resvg.render();
      const pngBuffer = pngData.asPng();
      return new Response(pngBuffer, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=300, s-maxage=3600",
        },
      });
    }

    // Detect whether the request comes from a social media crawler or a
    // real browser. Crawlers need the HTML with OG meta tags to render
    // the link preview card. Real browsers need a redirect to the actual
    // SPA listing page — and since Supabase forces text/plain on HTML
    // responses from edge functions, serving HTML to a browser would
    // show raw source code instead of redirecting.
    const userAgent = (req.headers.get("user-agent") ?? "").toLowerCase();
    const isCrawler = /facebookexternalhit|whatsapp|telegrambot|twitterbot|linkedinbot|pinterest|slackbot|discordbot|googlebot|bingbot|crawler|bot|fetcher|preview/i.test(userAgent);

    if (isCrawler) {
      const html = buildOgHtml(listing, siteUrl, functionBase);
      return new Response(html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          ...corsHeaders,
          "Cache-Control": "public, max-age=300, s-maxage=3600",
        },
      });
    }

    // Real browser: redirect directly to the SPA listing page.
    return new Response(null, {
      status: 302,
      headers: {
        ...corsHeaders,
        "Location": listingUrl,
        "Cache-Control": "public, max-age=300, s-maxage=3600",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
