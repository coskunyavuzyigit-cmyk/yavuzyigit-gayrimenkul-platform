// Instagram otomatik senkronizasyon worker'ı.
// Hedef Instagram profilini scrape eder: profil HTML'ini çekip
// /reel/ ve /p/ bağlantılarını toplar, daha önce içe aktarılmamış
// olanları ayrıştırıp ilana dönüştürür (taslak veya otomatik yayında).
//
// POST body (opsiyonel): { force?: boolean }
// - force=true ise ig_sync_last_run kontrolü yapılır ama yine de çalışır.
// - Profil URL'si site_settings.ig_sync_profile_url'den okunur.
// Ayrıca Supabase anon anahtarıyla JWT gerekmez (verify_jwt=false) böylece
// harici bir cron (uptime robot vb.) bu uç noktayı periyodik tetikleyebilir.

import { createClient as createSupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { requireAdminOrCron, withCors } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, X-Cron-Secret",
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

interface SyncResult {
  ok: boolean;
  status: "success" | "error" | "skipped";
  scanned: number;
  imported: number;
  published: number;
  newPostUrls: string[];
  errors: string[];
  summary: string;
  logId?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Yalnızca POST desteklenir." }, 405);
  }
  const auth = await requireAdminOrCron(req);
  if (!auth.ok) return withCors(auth.response, corsHeaders);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const sb = createSupabaseClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  const body = await req.json().catch(() => ({})) as { force?: boolean };
  const force = !!body?.force;

  // Ayarları oku
  const { data: settings } = await sb
    .from("site_settings")
    .select("ig_sync_profile_url, ig_sync_autopublish, ig_sync_interval_min, ig_sync_last_run")
    .eq("id", 1)
    .maybeSingle();

  const profileUrl = (settings?.ig_sync_profile_url ?? "").trim();
  const autoPublish = !!settings?.ig_sync_autopublish;
  const intervalMin = settings?.ig_sync_interval_min ?? 60;
  const lastRun = settings?.ig_sync_last_run ?? null;

  if (!profileUrl) {
    return json({
      ok: false,
      status: "skipped",
      error: "Instagram profil URL'si yapılandırılmamış. Admin panelinden ayarlayın.",
    }, 400);
  }

  // Aralık kontrolü: son çalıştırmadan bu yana yeterli süre geçmediyse atla
  if (!force && lastRun) {
    const elapsedMs = Date.now() - new Date(lastRun).getTime();
    const minMs = Math.max(5, intervalMin) * 60 * 1000;
    if (elapsedMs < minMs) {
      const remainMin = Math.ceil((minMs - elapsedMs) / 60000);
      return json({
        ok: true,
        status: "skipped",
        scanned: 0,
        imported: 0,
        published: 0,
        newPostUrls: [],
        errors: [],
        summary: `Son senkronizasyondan bu yana ${Math.round(elapsedMs / 60000)} dk geçti. Aralık ${intervalMin} dk. Sonraki otomatik çalışmaya ${remainMin} dk kaldı.`,
      });
    }
  }

  // Senkronizasyon kaydı başlat
  const startedAt = new Date().toISOString();
  const { data: logRow } = await sb
    .from("ig_sync_log")
    .insert({
      started_at: startedAt,
      status: "running",
      scanned: 0,
      imported: 0,
      published: 0,
      new_post_urls: [],
      errors: [],
    })
    .select("id")
    .single();
  const logId = logRow?.id ?? null;

  // last_run'u hemen güncelle (paralel tetiklemeleri önlemek için)
  await sb.from("site_settings").update({ ig_sync_last_run: startedAt }).eq("id", 1);

  const errors: string[] = [];
  const newPostUrls: string[] = [];
  let imported = 0;
  let published = 0;

  try {
    // 1) Profil sayfasını çek ve gönderi bağlantılarını topla
    const postUrls = await collectProfilePosts(profileUrl, errors);
    if (postUrls.length === 0) {
      errors.push("Profilde gönderi/Reels bağlantısı bulunamadı. Hesap gizli olabilir veya Instagram bot engeli uygulamış olabilir.");
    }

    // 2) Daha önce içe aktarılmış olanları ele
    const existingPermalinks = await fetchExistingPermalinks(sb);
    const freshUrls = postUrls.filter((u) => !existingPermalinks.has(normalizePermalink(u)));

    // 3) Her yeni gönderi için ilan oluştur
    for (const postUrl of freshUrls.slice(0, 20)) {
      try {
        const created = await importPostToListing(sb, postUrl, autoPublish);
        if (created) {
          imported++;
          if (autoPublish) published++;
          newPostUrls.push(postUrl);
        }
      } catch (e) {
        errors.push(`${postUrl}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    const status: "success" | "error" = "success";
    const summary = buildSummary(postUrls.length, freshUrls.length, imported, published, autoPublish, errors);

    if (logId) {
      await sb.from("ig_sync_log").update({
        finished_at: new Date().toISOString(),
        status,
        scanned: postUrls.length,
        imported,
        published,
        new_post_urls: newPostUrls,
        errors,
        summary,
      }).eq("id", logId);
    }

    const result: SyncResult = {
      ok: true,
      status,
      scanned: postUrls.length,
      imported,
      published,
      newPostUrls,
      errors,
      summary,
      logId: logId ?? undefined,
    };
    return json(result, 200);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(msg);
    if (logId) {
      await sb.from("ig_sync_log").update({
        finished_at: new Date().toISOString(),
        status: "error",
        errors,
        summary: `Senkronizasyon hatası: ${msg}`,
      }).eq("id", logId);
    }
    return json({
      ok: false,
      status: "error",
      scanned: 0,
      imported: 0,
      published: 0,
      newPostUrls: [],
      errors,
      summary: `Senkronizasyon hatası: ${msg}`,
      logId: logId ?? undefined,
    } as SyncResult, 500);
  }
});

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ---------------------------------------------------------------------------
// Profil scrape: HTML + JSON-LD'den /reel/ ve /p/ linklerini topla
// ---------------------------------------------------------------------------
async function collectProfilePosts(profileUrl: string, errors: string[]): Promise<string[]> {
  // URL normalize: trailing slash
  const base = profileUrl.replace(/\/$/, "");
  const urls = new Set<string>();

  // Strateji 1: profil HTML'ini çek
  try {
    const html = await fetchHtml(`${base}/`);
    if (html) {
      collectPostLinks(html, base, urls);
      // JSON-LD / shared data içindeki linkler
      collectLinksFromJson(html, urls);
    }
  } catch (e) {
    errors.push(`Profil HTML çekme hatası: ${e instanceof Error ? e.message : String(e)}`);
  }

  // Strateji 2: /reels/ alt sayfası
  try {
    const html = await fetchHtml(`${base}/reels/`);
    if (html) collectPostLinks(html, base, urls);
  } catch {
    // sessiz geç
  }

  // Strateji 3: sitemap.xml
  try {
    const sitemap = await fetchHtml(`https://www.instagram.com/sitemap.xml`);
    if (sitemap) {
      const re = /<loc>([^<]+)<\/loc>/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(sitemap)) !== null) {
        if (/instagram\.com\/(reel|p)\//i.test(m[1])) {
          urls.add(m[1].trim());
        }
      }
    }
  } catch {
    // sitemap genellikle 404
  }

  return Array.from(urls).slice(0, 50);
}

async function fetchHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": UA,
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
      },
      redirect: "follow",
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function collectPostLinks(html: string, base: string, urls: Set<string>) {
  // /reel/CxXXXX/ ve /p/CxXXXX/ kalıpları
  const re = /\/(?:reel|p)\/([A-Za-z0-9_-]{5,})\//g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    urls.add(`https://www.instagram.com/${m[0].includes("/reel/") ? "reel" : "p"}/${m[1]}/`);
  }
  // Olası göreceli bağlantılar
  const re2 = /href=["'](\/(?:reel|p)\/[A-Za-z0-9_-]+\/?)["']/gi;
  while ((m = re2.exec(html)) !== null) {
    const path = m[1];
    urls.add(`https://www.instagram.com${path.endsWith("/") ? path : path + "/"}`);
  }
  void base;
}

function collectLinksFromJson(html: string, urls: Set<string>) {
  // window._sharedData = {...} içindeki shortcode/permalink değerleri
  const sharedRe = /window\._sharedData\s*=\s*({[\s\S]*?});<\/script>/i;
  const sm = html.match(sharedRe);
  if (sm) {
    try {
      collectShortcodesFromJson(JSON.parse(sm[1]), urls);
    } catch { /* ignore */ }
  }

  // Genel regex: "shortcode":"Cxyz123" veya "permalink":"/reel/.../"
  const re = /"(?:shortcode|permalink|code|shortcodes)"\s*:\s*"?([A-Za-z0-9_\-/.]+)"?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const val = m[1];
    if (/^(https?:\/\/)?(www\.)?instagram\.com\/(reel|p)\//i.test(val)) {
      urls.add(val.startsWith("http") ? val : `https://www.instagram.com${val.startsWith("/") ? "" : "/"}${val}`);
    } else if (/^[A-Za-z0-9_-]{5,}$/.test(val)) {
      urls.add(`https://www.instagram.com/p/${val}/`);
    }
  }
}

// JSON ağacındaki tüm "shortcode" değerlerini toplar.
function collectShortcodesFromJson(node: unknown, urls: Set<string>, depth = 0) {
  if (depth > 12 || !node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectShortcodesFromJson(item, urls, depth + 1);
    return;
  }
  if (typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  const sc = obj["shortcode"];
  if (typeof sc === "string" && /^[A-Za-z0-9_-]{5,}$/.test(sc)) {
    urls.add(`https://www.instagram.com/p/${sc}/`);
  }
  const perm = obj["permalink"];
  if (typeof perm === "string" && /instagram\.com\/(reel|p)\//i.test(perm)) {
    urls.add(perm.startsWith("http") ? perm : `https://www.instagram.com${perm}`);
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") collectShortcodesFromJson(v, urls, depth + 1);
  }
}

function normalizePermalink(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}

// ---------------------------------------------------------------------------
// Daha önce içe aktarılan permalink'leri getir (tekrar önleme)
// ---------------------------------------------------------------------------
async function fetchExistingPermalinks(sb: ReturnType<typeof createSupabaseClient>): Promise<Set<string>> {
  const set = new Set<string>();
  let offset = 0;
  // Tüm import_raw_post_id değerlerini sayfala; 500'lik gruplar halinde
  while (true) {
    const { data, error } = await sb
      .from("listings")
      .select("import_raw_post_id")
      .not("import_raw_post_id", "is", null)
      .range(offset, offset + 499);
    if (error) break;
    for (const row of data ?? []) {
      const v = (row as { import_raw_post_id?: string | null }).import_raw_post_id;
      if (v) set.add(normalizePermalink(v));
    }
    if (!data || data.length < 500) break;
    offset += 500;
  }
  return set;
}

// ---------------------------------------------------------------------------
// Tek gönderiyi ilana dönüştür
// ---------------------------------------------------------------------------
async function importPostToListing(
  sb: ReturnType<typeof createSupabaseClient>,
  postUrl: string,
  autoPublish: boolean,
): Promise<boolean> {
  // Strateji 1: HTML meta etiketleri
  const html = await fetchHtml(postUrl);
  let caption = html ? (metaContent(html, "og:description") ?? extractJsonLdDescription(html) ?? metaContent(html, "og:title")) : null;
  let coverImage = html ? metaContent(html, "og:image") : null;
  let videoUrl = html ? (metaContent(html, "og:video") || metaContent(html, "og:video:url") || metaContent(html, "og:video:secure_url") || metaContent(html, "twitter:player:stream")) : null;

  // Strateji 2: gömülü JSON (window._sharedData / pdp / xdt_api__v1__media)
  if (html) {
    const embedded = extractEmbeddedMediaJson(html);
    if (embedded) {
      caption = caption ?? embedded.caption;
      coverImage = coverImage ?? embedded.coverImage;
      videoUrl = videoUrl ?? embedded.videoUrl;
    }
  }

  // Strateji 3: ?__a=1&__d=dis JSON uç noktası (herkese açık hesaplarda çalışır)
  if (!videoUrl || !caption) {
    const jsonData = await fetchPostJson(postUrl);
    if (jsonData) {
      caption = caption ?? jsonData.caption;
      coverImage = coverImage ?? jsonData.coverImage;
      videoUrl = videoUrl ?? jsonData.videoUrl;
    }
  }

  if (!caption && !coverImage && !videoUrl) return false;

  const facts = extractFactsFromCaption(caption ?? "");
  const title = buildTitle(caption, facts);

  const galleryImages: string[] = [];
  const galleryVideos: string[] = [];
  let storedCover = coverImage;

  if (coverImage) {
    const uploaded = await downloadAndUpload(sb, coverImage, "listing-images", `imports/ig-sync-${Date.now()}-cover.jpg`, "image/jpeg");
    if (uploaded) { galleryImages.push(uploaded); storedCover = uploaded; }
  }
  if (videoUrl) {
    const uploaded = await downloadAndUpload(sb, videoUrl, "listing-videos", `imports/ig-sync-${Date.now()}.mp4`, "video/mp4");
    if (uploaded) galleryVideos.push(uploaded);
  }

  const payload = {
    title,
    district: facts.district || "Karasu",
    neighborhood: facts.neighborhood || null,
    price: facts.price || 0,
    area_m2: facts.area_m2 || 0,
    ada: facts.ada || null,
    parsel: facts.parsel || null,
    zoning_status: facts.zoning_status || null,
    description: caption ?? null,
    cover_image: storedCover ?? null,
    gallery_images: galleryImages,
    gallery_videos: galleryVideos,
    is_featured: false,
    estimated_roi_percentage: 0,
    status: autoPublish ? ("published" as const) : ("draft" as const),
    import_source: "instagram_sync",
    import_raw_post_id: postUrl,
    latitude: 0,
    longitude: 0,
  };

  const { error } = await sb.from("listings").insert(payload);
  if (error) {
    if (error.code === "23505") return false;
    throw new Error(`İlan kayıt hatası: ${error.message}`);
  }
  return true;
}

// Gömülü JSON'dan medya + caption çıkar. Instagram sayfa HTML'inde
// <script>window._sharedData = {...}</script> veya
// <script type="application/json">...{"media":{...}}...</script> kalıpları olur.
function extractEmbeddedMediaJson(html: string): { caption: string | null; coverImage: string | null; videoUrl: string | null } | null {
  // Kalıp 1: window._sharedData
  const sharedRe = /window\._sharedData\s*=\s*({[\s\S]*?});<\/script>/i;
  let m = html.match(sharedRe);
  if (m) {
    try {
      const parsed = JSON.parse(m[1]);
      const media = findFirstMediaInSharedData(parsed);
      if (media) {
        return {
          caption: media.caption ?? null,
          coverImage: media.coverImage ?? null,
          videoUrl: media.videoUrl ?? null,
        };
      }
    } catch { /* fall through */ }
  }

  // Kalıp 2: <script type="application/json">içinde "media" veya "shortcode_media"
  const jsonRe = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = jsonRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      const media = findFirstMediaInSharedData(parsed);
      if (media) {
        return {
          caption: media.caption ?? null,
          coverImage: media.coverImage ?? null,
          videoUrl: media.videoUrl ?? null,
        };
      }
    } catch { /* try next */ }
  }
  return null;
}

// JSON ağacında "shortcode_media" / "media" / "items" düğümlerini arar.
function findFirstMediaInSharedData(node: unknown, depth = 0): { caption: string | null; coverImage: string | null; videoUrl: string | null } | null {
  if (depth > 10 || !node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const r = findFirstMediaInSharedData(item, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (typeof node !== "object") return null;
  const obj = node as Record<string, unknown>;

  // Yaygın Instagram kalıpları
  const candidate = obj["shortcode_media"] ?? obj["media"] ?? obj["items"] ?? null;
  if (candidate && typeof candidate === "object") {
    const r = extractMediaFields(candidate);
    if (r) return r;
  }

  // "edge_shortcode_to_media" / "data" / "user" iç içe olabilir
  for (const key of ["data", "user", "graphql", "entry_data", "edge_shortcode_to_media", "xdt_api__v1__media__shortcode", "items"]) {
    if (obj[key]) {
      const r = findFirstMediaInSharedData(obj[key], depth + 1);
      if (r) return r;
    }
  }
  // Genel arama: caption + display_url/video_url aynı nesnede mi
  const direct = extractMediaFields(obj);
  if (direct) return direct;

  return null;
}

function extractMediaFields(node: unknown): { caption: string | null; coverImage: string | null; videoUrl: string | null } | null {
  if (!node || typeof node !== "object") return null;
  const obj = node as Record<string, unknown>;
  const captionEdge = obj["edge_media_to_caption"];
  let caption: string | null = null;
  if (captionEdge && typeof captionEdge === "object") {
    const edges = (captionEdge as Record<string, unknown>)["edges"];
    if (Array.isArray(edges) && edges.length > 0) {
      const first = edges[0] as Record<string, Record<string, unknown>>;
      caption = typeof first?.node?.text === "string" ? (first.node.text as string) : null;
    }
  }
  if (!caption && typeof obj["caption"] === "string") caption = obj["caption"];
  if (!caption && typeof obj["text"] === "string") caption = obj["text"];

  const coverImage = pickStr(obj["display_url"]) ?? pickStr(obj["thumbnail_src"]) ?? pickStr(obj["image_url"]) ?? pickStr(obj["carousel_media"] && Array.isArray(obj["carousel_media"]) ? (obj["carousel_media"] as unknown[])[0] : null);
  const videoUrl = pickStr(obj["video_url"]) ?? pickStr(obj["video_src"]);

  if (!caption && !coverImage && !videoUrl) return null;
  return { caption, coverImage, videoUrl };
}

function pickStr(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (v && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    for (const k of ["display_url", "image_url", "video_url", "src", "url"]) {
      if (typeof obj[k] === "string") return (obj[k] as string).trim();
    }
  }
  return null;
}

// ?__a=1&__d=dis — herkese açık hesaplarda JSON dönebilir.
async function fetchPostJson(postUrl: string): Promise<{ caption: string | null; coverImage: string | null; videoUrl: string | null } | null> {
  try {
    const url = postUrl.replace(/\/$/, "") + "/?__a=1&__d=dis";
    const res = await fetch(url, {
      headers: {
        "User-Agent": UA,
        "Accept": "application/json, text/html",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        "X-IG-App-ID": "936619743392459",
        "X-Requested-With": "XMLHttpRequest",
      },
      redirect: "follow",
    });
    if (!res.ok) return null;
    const text = await res.text();
    // Cevap HTML olabilir (login duvarı), JSON olabilir
    try {
      const parsed = JSON.parse(text);
      return extractMediaFieldsFromAnyJson(parsed);
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

function extractMediaFieldsFromAnyJson(parsed: unknown): { caption: string | null; coverImage: string | null; videoUrl: string | null } | null {
  return findFirstMediaInSharedData(parsed);
}

// ---------------------------------------------------------------------------
// HTML yardımcıları
// ---------------------------------------------------------------------------
function metaContent(html: string, prop: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`,
    "i",
  );
  const m = html.match(re);
  if (m) return m[1].trim();
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`,
    "i",
  );
  const m2 = html.match(re2);
  return m2 ? m2[1].trim() : null;
}

function extractJsonLdDescription(html: string): string | null {
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i;
  const m = html.match(re);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[1].trim());
    const obj = Array.isArray(parsed) ? parsed.find((p) => p && typeof p === "object") : parsed;
    return (obj as { description?: string })?.description ?? null;
  } catch {
    return null;
  }
}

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
  return { price, area_m2, district, neighborhood, ada, parsel, zoning_status: zoning };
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

async function downloadAndUpload(
  sb: ReturnType<typeof createSupabaseClient>,
  url: string,
  bucket: string,
  path: string,
  contentType: string,
): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, redirect: "follow" });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    const { error } = await sb.storage.from(bucket).upload(path, buf, { contentType, upsert: true });
    if (error) return null;
    const { data } = sb.storage.from(bucket).getPublicUrl(path);
    return data?.publicUrl ?? null;
  } catch {
    return null;
  }
}

function buildSummary(
  scanned: number,
  fresh: number,
  imported: number,
  published: number,
  autoPublish: boolean,
  errors: string[],
): string {
  if (scanned === 0) {
    return `Profil tarandı ancak gönderi bulunamadı. ${errors.length} uyarı.`;
  }
  const parts: string[] = [];
  parts.push(`${scanned} gönderi tarandı`);
  parts.push(`${fresh} yeni gönderi bulundu`);
  parts.push(`${imported} ilan oluşturuldu`);
  if (autoPublish) parts.push(`${published} ilan otomatik yayına alındı`);
  else parts.push("ilanlar taslak olarak kaydedildi");
  if (errors.length > 0) parts.push(`${errors.length} uyarı/hata`);
  return parts.join(", ") + ".";
}
