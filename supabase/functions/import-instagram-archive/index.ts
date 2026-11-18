// Google Drive toplu ilan aktarım modülü.
// Kullanıcı arayüzden bir Drive klasörü/dosyası seçer. Fonksiyon seçilen
// öğeyi indirir (ZIP ise açar), içindeki içerikleri tarar:
//   - Instagram arşivi (posts_1.json / posts_1.html)
//   - CSV / TSV / TXT / MD tablo veya serbest metin
//   - Excel (xls/xlsx) — basit satır/tablo okuma
//   - Klasördeki serbest görseller/drone fotoğrafları
// Her satır/gönderi için ilan alanları (başlık, konum, m², fiyat, imar,
// açıklama) otomatik eşleştirilir; Manus AI (veya regex yedeği) eksik
// alanları metinden çıkarır. Görseller Supabase Storage'a yüklenip galeriye
// bağlanır. Tüm girişler "taslak" durumunda kaydedilir ve sonunda kullanıcıya
// "X adet ilan başarıyla oluşturuldu" özet raporu döner.
//
// POST body: { accessToken, fileId, fileName }

import { createClient as createSupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { requireAdmin, withCors } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const MANUS_BASE = "https://api.manus.ai/v2";
const POLL_INTERVAL_MS = 2500;
const MAX_POLL_MS = 180_000;

interface IgPost {
  pk?: string;
  id?: string;
  caption?: string | null;
  media_urls?: string[];
  timestamp?: string;
  title?: string;
  // Tablo sütunlarından doğrudan çıkarılan yapılandırılmış alanlar
  _facts?: ExtractedFacts;
}

interface ExtractedFacts {
  title: string;
  price: number;
  area_m2: number;
  ada: string;
  parsel: string;
  district: string;
  neighborhood: string;
  zoning_status: string;
  description: string;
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
      | { accessToken?: string; fileId?: string; fileName?: string }
      | null;

    const accessToken = (body?.accessToken ?? "").trim();
    const fileId = (body?.fileId ?? "").trim();
    if (!accessToken || !fileId) {
      return json({ error: "Google Drive access token ve dosya kimliği gerekli." }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const sb = createSupabaseClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    // 1) Seçilen öğenin türünü belirle: ZIP dosyası mı, klasör mü?
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!metaRes.ok) {
      const detail = await metaRes.text();
      return json({ error: `Drive meta hatası (${metaRes.status}): ${detail.slice(0, 200)}` }, 502);
    }
    const meta = await metaRes.json();
    const mimeType: string = meta?.mimeType ?? "";
    const itemName: string = meta?.name ?? "arsiv";

    let files: ZipFile[] = [];
    let folderGroups: Map<string, ZipFile[]> = new Map();

    if (mimeType === "application/vnd.google-apps.folder") {
      // Klasör — her alt klasör ayrı bir ilan grubu olarak indirilir
      const result = await downloadDriveFolderGrouped(accessToken, fileId);
      files = result.allFiles;
      folderGroups = result.groups;
    } else {
      // Tek dosya: ZIP ya da HTML/metin olabilir
      const fileBytes = await downloadDriveFile(accessToken, fileId);
      if (mimeType.includes("zip") || itemName.toLowerCase().endsWith(".zip")) {
        files = await unzipInMemory(fileBytes);
        // ZIP içindeki klasörleri de grupla
        folderGroups = groupByFolder(files);
      } else {
        files = [{ name: itemName, data: fileBytes }];
        folderGroups = new Map([[itemName, [itemName]]] as [string, ZipFile[]][]);
      }
    }

    if (files.length === 0) {
      return json({ error: "Arşivde dosya bulunamadı." }, 422);
    }

    // 3) Klasör-bazlı ilan ayrıştırma: her alt klasör/bağımsız dosya = 1 ilan
    // Önce klasör gruplarından ilanları oluştur, sonra Instagram/tablo ayrıştırıcıyı
    // geri düşüş olarak çalıştır.
    const folderPosts = buildPostsFromFolderGroups(folderGroups, files);
    const igPosts = extractInstagramPosts(files);
    const tableRows = await extractTableRows(files);
    // Klasör-bazlı ilanlar öncelikli; Instagram/tablo yalnızca boşsa ekle
    const posts: IgPost[] = folderPosts.length > 0
      ? folderPosts
      : [...igPosts, ...tableRows];
    // Serbest görselleri (grup dışı kalan) ilk görselsiz ilana bağla
    attachLooseMedia(posts, files);

    if (posts.length === 0) {
      return json({
        error: "Seçilen içerikte ilan verisi bulunamadı. Her alt klasörde bir ilana ait metin/tapu bilgisi ve görseller olmalıdır.",
      }, 422);
    }

    // 4) Manus API anahtarı
    const { data: settingsRow } = await sb
      .from("site_settings")
      .select("manus_api_key")
      .eq("id", 1)
      .maybeSingle();
    const manusKey = (settingsRow?.manus_api_key ?? "").trim();

    // 5) Her gönderi için taslak ilan oluştur
    const inserted: Array<{ id: string; title: string }> = [];
    const errors: string[] = [];

    for (const post of posts.slice(0, 50)) {
      try {
        // Görselleri Supabase Storage'a yükle
        const mediaUrls = await uploadPostMedia(sb, files, post);

        // Yapılandırılmış alanlar: tablo sütunlarından gelen _facts varsa onu
        // kullan, eksik alanları Manus/regex ile tamamla
        let facts: ExtractedFacts;
        if (post._facts && (post._facts.title || post._facts.price > 0 || post._facts.area_m2 > 0)) {
          const base = post._facts;
          const needsAi = manusKey && (!base.title || base.price === 0 || base.area_m2 === 0 || !base.district);
          const aiFacts = needsAi ? await extractFactsWithManus(manusKey, post) : null;
          facts = aiFacts
            ? mergeFacts(base, aiFacts)
            : base;
        } else {
          facts = manusKey
            ? await extractFactsWithManus(manusKey, post)
            : fallbackExtractFacts(post);
        }

        const listing = {
          title: facts.title || (post.title ?? `Drive İçe Aktarma ${post.pk ?? ""}`).slice(0, 120),
          district: facts.district || "Karasu",
          neighborhood: facts.neighborhood || "",
          price: facts.price || 0,
          area_m2: facts.area_m2 || 0,
          ada: facts.ada || null,
          parsel: facts.parsel || null,
          zoning_status: facts.zoning_status || null,
          description: facts.description || post.caption || null,
          cover_image: mediaUrls[0] ?? null,
          gallery_images: mediaUrls,
          gallery_videos: [] as string[],
          is_featured: false,
          estimated_roi_percentage: 0,
          status: "draft" as const,
          import_source: "google_drive_bulk",
          import_raw_post_id: post.pk ?? post.id ?? null,
        };

        const { data, error } = await sb
          .from("listings")
          .insert(listing)
          .select("id,title")
          .single();
        if (error) {
          errors.push(`Liste kayıt hatası: ${error.message}`);
          continue;
        }
        if (data) inserted.push({ id: data.id, title: data.title });
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }

    const importedCount = inserted.length;
    const attempted = Math.min(posts.length, 50);
    const scannedCount = folderGroups.size > 0 ? folderGroups.size : attempted;
    const summary = importedCount > 0
      ? `Toplam ${scannedCount} adet klasör/dosya tarandı. ${importedCount} ilan hatasız olarak taslaklara eklendi.`
      : `İçe aktarma denendi (${attempted} kayıt) ancak hiçbir ilan kaydedilemedi.`;

    return json({
      ok: true,
      imported: importedCount,
      attempted,
      scanned: scannedCount,
      drafts: inserted,
      errors,
      summary,
    });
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
// Drive klasör/dosya indirme
// ---------------------------------------------------------------------------
async function downloadDriveFile(accessToken: string, fileId: string): Promise<Uint8Array> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Drive indirme hatası (${res.status}): ${detail.slice(0, 200)}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function downloadDriveFolderGrouped(
  accessToken: string,
  folderId: string,
): Promise<{ allFiles: ZipFile[]; groups: Map<string, ZipFile[]> }> {
  const allFiles: ZipFile[] = [];
  const groups = new Map<string, ZipFile[]>();
  // Her doğrudan alt klasör (veya kök içindeki bağımsız dosya) ayrı bir ilan grubu
  const queue: Array<{ id: string; path: string; groupKey: string }> = [
    { id: folderId, path: "", groupKey: "__root__" },
  ];
  let pageCount = 0;

  while (queue.length > 0 && allFiles.length < 2000 && pageCount < 50) {
    pageCount++;
    const { id, path, groupKey } = queue.shift()!;
    let pageToken = "";
    do {
      const params = new URLSearchParams({
        q: `'${id}' in parents and trashed = false`,
        fields: "nextPageToken,files(id,name,mimeType)",
        pageSize: "200",
        ...(pageToken ? { pageToken } : {}),
      });
      const listRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!listRes.ok) break;
      const data = await listRes.json();
      const items: Array<{ id: string; name: string; mimeType: string }> = data?.files ?? [];
      for (const item of items) {
        const itemPath = path ? `${path}/${item.name}` : item.name;
        if (item.mimeType === "application/vnd.google-apps.folder") {
          // Alt klasör: kendi grubunu başlat (kök seviyesindeki alt klasör = yeni ilan grubu)
          const childGroup = groupKey === "__root__" ? item.name : groupKey;
          queue.push({ id: item.id, path: itemPath, groupKey: childGroup });
          continue;
        }
        const lower = item.name.toLowerCase();
        const isHtml = lower.endsWith(".html") || lower.endsWith(".htm");
        const isText = /\.(txt|md|csv|tsv)$/i.test(lower);
        const isExcel = /\.(xls|xlsx|ods)$/i.test(lower);
        const isMedia = /\.(jpe?g|png|webp|mp4|mov|zip)$/i.test(lower);
        if (!isHtml && !isText && !isExcel && !isMedia) continue;
        try {
          const bytes = await downloadDriveFile(accessToken, item.id);
          let pushed: ZipFile[] = [];
          if (lower.endsWith(".zip")) {
            const inner = await unzipInMemory(bytes);
            pushed = inner.map((f) => ({ name: `${itemPath}/${f.name}`, data: f.data }));
          } else {
            pushed = [{ name: itemPath, data: bytes }];
          }
          // Gruba ekle: kök seviyesindeki dosyalar kendi grubuna, alt klasör
          // dosyaları o alt klasörün grubuna girer
          const targetGroup = groupKey === "__root__" ? item.name : groupKey;
          for (const pf of pushed) {
            allFiles.push(pf);
            const list = groups.get(targetGroup) ?? [];
            list.push(pf);
            groups.set(targetGroup, list);
          }
        } catch {
          // tek dosya hatası tüm taramayı durdurmasın
        }
      }
      pageToken = data?.nextPageToken ?? "";
    } while (pageToken);
  }
  return { allFiles, groups };
}

// ZIP içindeki dosyaları klasör adlarına göre gruplar. Üst seviördeki her
// klasör (örn. "Karasu Esentepe 500m2/") ayrı bir ilan grubu olur.
function groupByFolder(files: ZipFile[]): Map<string, ZipFile[]> {
  const groups = new Map<string, ZipFile[]>();
  for (const f of files) {
    const parts = f.name.split("/");
    // En az bir klasör seviyesi varsa ilk klasör = grup adı
    const groupKey = parts.length > 1 ? parts[0] : f.name;
    const list = groups.get(groupKey) ?? [];
    list.push(f);
    groups.set(groupKey, list);
  }
  return groups;
}

// Her klasör grubundan bir ilan gönderisi oluştur. Grubun metin/tapu dosyalarını
// birleştirip yapılandırılmış alanları çıkarır; görselleri medya olarak bağlar.
function buildPostsFromFolderGroups(
  groups: Map<string, ZipFile[]>,
  allFiles: ZipFile[],
): IgPost[] {
  const posts: IgPost[] = [];
  if (groups.size === 0) return posts;

  for (const [groupKey, groupFiles] of groups) {
    // Grup adından ilan başlığı türet
    const folderName = groupKey.replace(/\.zip$/i, "").replace(/[_-]+/g, " ").trim();

    // Metin/tapu içeriklerini birleştir: txt, md, csv (tek satır), html
    const textParts: string[] = [];
    const mediaPaths: string[] = [];
    for (const f of groupFiles) {
      const lower = f.name.toLowerCase();
      if (/\.(txt|md)$/i.test(lower)) {
        textParts.push(new TextDecoder().decode(f.data));
      } else if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
        // CSV tek satırsa açıklama olarak al; çok satırlıysa ilk satır başlık kabul et
        const text = new TextDecoder().decode(f.data);
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        if (lines.length <= 2) textParts.push(lines.join(" "));
        else textParts.push(lines.slice(0, 5).join("\n"));
      } else if (lower.endsWith(".html") || lower.endsWith(".htm")) {
        const html = new TextDecoder().decode(f.data);
        textParts.push(stripHtml(html));
      } else if (/\.(jpe?g|png|webp|mp4|mov)$/i.test(lower)) {
        mediaPaths.push(f.name);
      }
    }

    // Hiç metin ve görsel yoksa bu grubu atla
    if (textParts.length === 0 && mediaPaths.length === 0) continue;

    const combinedText = textParts.join("\n\n").trim();
    // Yapılandırılmış alanları metinden çıkar (regex yedeği)
    const facts = extractFactsFromText(combinedText, folderName);

    // Görsel dosya adlarını medya olarak işaretle (uploadPostMedia bunları eşleştirir)
    const post: IgPost = {
      pk: `folder:${groupKey}`,
      id: `folder:${groupKey}`,
      caption: combinedText || folderName,
      media_urls: mediaPaths,
      timestamp: undefined,
      title: facts.title,
      _facts: facts,
    };
    posts.push(post);
  }

  void allFiles;
  return posts;
}

// Metinden yapılandırılmış ilan alanlarını çıkarır (regex tabanlı).
// Başlık dosya/klasör adından veya metindeki ilk anlamlı satırdan alınır.
function extractFactsFromText(text: string, fallbackTitle: string): ExtractedFacts {
  const t = text || "";
  const title = fallbackTitle || t.split(/\r?\n/).find((l) => l.trim().length > 5)?.slice(0, 120) || "Drive İçe Aktarma İlanı";

  // İlçe / Mahalle: Sakarya ilçeleri ve yaygın mahalle kalıpları
  const districts = ["Karasu", "Kocaali", "Serdivan", "Adapazarı", "Erenler", "Arifiye", "Sapanca", "Pamukova", "Geyve", "Hendek", "Akyazı", "Ferizli", "Kaynarca", "Söğütlü", "Taraklı", "Karasu"];
  let district = "";
  for (const d of districts) {
    if (new RegExp(`\\b${d}\\b`, "i").test(t)) { district = d; break; }
  }
  if (!district) district = "Karasu"; // Varsayılan

  const neighborhood = findToken(t, /mahalle[:\s]+([\wçğıöşü ]+)/i) ||
    findToken(t, /köy[:\s]+([\wçğıöşü ]+)/i) || "";

  // m² / dönüm: "500 m2", "500m²", "1 dönüm" (1 dönüm = 1000 m²)
  let area_m2 = findNumber(t, /([\d.,]+)\s*m[²2]/i) ?? 0;
  if (area_m2 === 0) {
    const donum = findNumber(t, /([\d.,]+)\s*dönüm/i);
    if (donum && donum > 0) area_m2 = donum * 1000;
  }

  const price = findNumber(t, /(fiyat[:\s]+|₺|tl|try)\s*([\d.\s]+)/i) ?? 0;
  const ada = findToken(t, /ada[:\s]+([\w-]+)/i);
  const parsel = findToken(t, /parsel[:\s]+([\w-]+)/i);

  // İmar durumu: anahtar kelimelere göre
  let zoning = "";
  if (/turizm/i.test(t)) zoning = "Turizm Alanı";
  else if (/ticari/i.test(t)) zoning = "Ticari Alan";
  else if (/konut/i.test(t)) zoning = "Konut Alanı";
  else if (/tarla|tarımsal/i.test(t)) zoning = "Tarımsal Arazi";
  else if (/arsa/i.test(t)) zoning = "Arsa";
  else if (/imarlı/i.test(t)) zoning = "İmarlı";
  else if (/imar/i.test(t)) zoning = findToken(t, /imar[:\s]+([\wçğıöşü ]+)/i);

  return {
    title: title.slice(0, 120),
    price,
    area_m2,
    ada,
    parsel,
    district,
    neighborhood,
    zoning_status: zoning,
    description: t.slice(0, 2000),
  };
}

// ---------------------------------------------------------------------------
// ZIP işleme — basit bir PKZIP (stored + deflate) okuyucu.
// ---------------------------------------------------------------------------
interface ZipFile { name: string; data: Uint8Array; }

async function unzipInMemory(zipBytes: Uint8Array): Promise<ZipFile[]> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const files: ZipFile[] = [];

  // Merkezi dizin (central directory) kayıtlarını bul: imza 0x02014b50
  const eocd = findEocd(zipBytes, view);
  if (eocd < 0) throw new Error("ZIP merkezi dizini bulunamadı (geçersiz arşiv).");
  const cdCount = view.getUint16(eocd + 10, true);
  let cdOffset = view.getUint32(eocd + 16, true);

  for (let i = 0; i < cdCount; i++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const compMethod = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const uncompSize = view.getUint32(cdOffset + 24, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);
    const name = new TextDecoder().decode(zipBytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    // Local file header'dan dosya verisinin yerini bul
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compData = zipBytes.subarray(dataStart, dataStart + compSize);

    let raw: Uint8Array;
    if (compMethod === 0) {
      raw = compData;
    } else if (compMethod === 8) {
      raw = await inflateStored(compData, uncompSize);
    } else {
      continue; // bilinmeyen yöntem, atla
    }
    files.push({ name, data: raw });
  }
  return files;
}

function findEocd(bytes: Uint8Array, view: DataView): number {
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

// Minimal DEFLATE çözücü — Deno, DecompressionStream sunar.
async function inflateStored(comp: Uint8Array, expected: number): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([comp]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  if (buf.byteLength !== expected) {
    throw new Error("ZIP içindeki açılmış dosya boyutu eşleşmiyor.");
  }
  return new Uint8Array(buf);
}

// ---------------------------------------------------------------------------
// Tablo / metin dosyalarını ilan satırlarına ayrıştırma
// CSV, TSV, TXT, MD ve basit Excel (xls/xlsx) dosyalarını destekler.
// İlk satır başlık kabul edilir; sütun adları ilan alanlarıyla eşleştirilir.
// ---------------------------------------------------------------------------
async function extractTableRows(files: ZipFile[]): Promise<IgPost[]> {
  const rows: IgPost[] = [];

  for (const f of files) {
    const lower = f.name.toLowerCase();
    let text: string | null = null;

    if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt") || lower.endsWith(".md")) {
      text = new TextDecoder().decode(f.data);
    } else if (lower.endsWith(".xlsx") || lower.endsWith(".ods")) {
      // XLSX/ODS bir ZIP'tir; sharedStrings.xml + sheet1'i oku
      try {
        text = await readXlsxText(f.data);
      } catch {
        continue;
      }
    }

    if (!text) continue;
    const parsed = parseTabularText(text, f.name);
    rows.push(...parsed);
  }

  // Tekrarları ele
  const seen = new Set<string>();
  return rows.filter((r) => {
    const key = r.pk ?? r.id ?? `${r.title ?? ""}|${r.caption ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Tablo biçimli metni satır satır ayrıştırır; başlık satırından sütun eşleme kurar
function parseTabularText(text: string, sourceName: string): IgPost[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length === 0) return [];

  // Ayraç tespiti: virgül, noktalı virgül veya tab
  const sample = lines[0];
  let delim = ",";
  if (sample.includes("\t")) delim = "\t";
  else if (sample.split(";").length > sample.split(",").length) delim = ";";

  const splitLine = (l: string): string[] => parseCsvLine(l, delim);

  // Başlık satırı ilan alan adları içeriyor mu?
  const headerCells = splitLine(lines[0]).map((c) => c.toLowerCase().trim());
  const colMap = buildColumnMap(headerCells);
  const hasHeader = Object.keys(colMap).length > 0;

  const posts: IgPost[] = [];
  const startIdx = hasHeader ? 1 : 0;

  for (let i = startIdx; i < lines.length; i++) {
    const cells = splitLine(lines[i]);
    if (cells.length === 0) continue;

    let title = "", district = "", neighborhood = "", price = 0, area = 0;
    let ada = "", parsel = "", zoning = "", desc = "";

    if (hasHeader) {
      title = cellByCol(cells, colMap, "title") || "";
      district = cellByCol(cells, colMap, "district") || "";
      neighborhood = cellByCol(cells, colMap, "neighborhood") || "";
      price = toNum(cellByCol(cells, colMap, "price"));
      area = toNum(cellByCol(cells, colMap, "area_m2"));
      ada = cellByCol(cells, colMap, "ada") || "";
      parsel = cellByCol(cells, colMap, "parsel") || "";
      zoning = cellByCol(cells, colMap, "zoning_status") || "";
      desc = cellByCol(cells, colMap, "description") || "";
    } else {
      // Başlık yok: ilk sütun başlık, ikinci açıklama kabul et
      title = cells[0] ?? "";
      if (cells.length > 1) desc = cells.slice(1).join(" ");
      const combined = `${title} ${desc}`;
      price = findNumber(combined, /(fiyat[:\s]+|₺|tl)\s*([\d.\s]+)/i) ?? 0;
      area = findNumber(combined, /([\d.,]+)\s*m²/i) ?? 0;
      ada = findToken(combined, /ada[:\s]+([\w-]+)/i);
      parsel = findToken(combined, /parsel[:\s]+([\w-]+)/i);
      district = findToken(combined, /ilçe[:\s]+([\wçğıöşü]+)/i);
      neighborhood = findToken(combined, /mahalle[:\s]+([\wçğıöşü]+)/i);
      zoning = findToken(combined, /imar[:\s]+([\wçğıöşü ]+)/i);
    }

    // Boş satırları atla
    if (!title && !desc && price === 0 && area === 0) continue;

    const caption = [title, desc].filter(Boolean).join("\n").trim();
    const post: IgPost = {
      pk: `${sourceName}#row${i + 1}`,
      id: `${sourceName}#row${i + 1}`,
      caption: caption || null,
      media_urls: [],
      timestamp: undefined,
      title: title.slice(0, 120) || undefined,
      _facts: {
        title: title.slice(0, 120),
        price,
        area_m2: area,
        ada,
        parsel,
        district,
        neighborhood,
        zoning_status: zoning,
        description: desc || caption,
      },
    };
    posts.push(post);
  }

  return posts;
}

// Başlık hücrelerini ilan alanlarıyla eşleştir
function buildColumnMap(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  const aliases: Record<string, string[]> = {
    title: ["başlık", "baslik", "ilan", "ilan başlığı", "ilan basligi", "title", "ad", "adı", "adi"],
    district: ["ilçe", "ilce", "district", "ilçe/mahalle", "konum", "lokasyon", "yer"],
    neighborhood: ["mahalle", "neighborhood", "semt"],
    price: ["fiyat", "price", "tl", "ücret", "ucret", "satış fiyatı", "satis fiyati"],
    area_m2: ["m²", "m2", "metrekare", "alan", "area", "brüt", "brut", "arsa m²"],
    ada: ["ada", "ada no", "ada/no"],
    parsel: ["parsel", "parsel no", "parsel/no"],
    zoning_status: ["imar", "imar durumu", "zoning", "zoning_status", "estatus"],
    description: ["açıklama", "aciklama", "description", "detay", "açıklama detayları", "not"],
  };
  headers.forEach((h, i) => {
    const clean = h.toLowerCase().trim();
    for (const [field, names] of Object.entries(aliases)) {
      if (names.includes(clean) && !(field in map)) {
        map[field] = i;
        break;
      }
    }
  });
  return map;
}

function cellByCol(cells: string[], map: Record<string, number>, field: string): string {
  const idx = map[field];
  if (idx === undefined || idx >= cells.length) return "";
  return (cells[idx] ?? "").trim();
}

// Tırnak içeren CSV satırlarını güvenli ayrıştır
function parseCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === delim) { out.push(cur); cur = ""; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

// XLSX/ODS okuyucu: ZIP'i aç, sharedStrings.xml + ilk sheet'i oku,
// hücre referanslarını metin değerlerine çözümle ve CSV benzeri metin üret.
async function readXlsxText(bytes: Uint8Array): Promise<string | null> {
  const inner = await unzipInMemory(bytes);
  const stringsFile = inner.find((f) => f.name.toLowerCase().includes("sharedstrings") || f.name.toLowerCase().includes("shared_strings"));
  const sheetFile = inner.find((f) => /xl\/worksheets\/sheet1\.xml$/i.test(f.name)) ??
    inner.find((f) => /sheet\d*\.xml$/i.test(f.name));
  if (!sheetFile) return null;

  // Shared strings listesi
  const strings: string[] = [];
  if (stringsFile) {
    const ssXml = new TextDecoder().decode(stringsFile.data);
    const siRe = /<si>([\s\S]*?)<\/si>/gi;
    let si: RegExpExecArray | null;
    while ((si = siRe.exec(ssXml)) !== null) {
      const text = si[1].replace(/<[^>]+>/g, "").trim();
      strings.push(decodeXmlEntities(text));
    }
  }

  const sheetXml = new TextDecoder().decode(sheetFile.data);
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/gi;
  const cellRe = /<c[^>]*r="([A-Z]+\d+)"[^>]*(?:t="([^"]+)")?[^>]*>(?:<v>([^<]*)<\/v>|<is><t>([^<]*)<\/t><\/is>|)<\/c>/gi;
  const lines: string[] = [];
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
    const rowContent = rowMatch[1];
    const cells: Array<{ col: number; value: string }> = [];
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rowContent)) !== null) {
      const ref = cm[1];
      const type = cm[2] ?? "";
      const inline = cm[4] ?? "";
      const v = cm[3] ?? inline;
      let value = "";
      if (type === "s" && v) {
        value = strings[parseInt(v, 10)] ?? "";
      } else if (type === "inlineStr") {
        value = decodeXmlEntities(inline);
      } else {
        value = v ?? "";
      }
      const colIdx = colLetterToIndex(ref.replace(/\d+$/, ""));
      cells.push({ col: colIdx, value });
    }
    if (cells.length === 0) continue;
    const maxCol = Math.max(...cells.map((c) => c.col));
    const line: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const cell = cells.find((cell) => cell.col === c);
      // Virgül içeren değerleri tırnakla sar (CSV uyumu)
      const val = cell?.value ?? "";
      line.push(val.includes(",") ? `"${val.replace(/"/g, '""')}"` : val);
    }
    lines.push(line.join(","));
  }
  return lines.join("\n");
}

function colLetterToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

// ---------------------------------------------------------------------------
// Serbest görselleri ilan girişlerine eşleştirme
// Drive klasöründeki görseller, dosya adındaki anahtar kelimelerle (ada/parsel/
// ilan no/başlık) ilanlara bağlanır. Eşleşme yoksa görseller ilk ilana atanır.
// ---------------------------------------------------------------------------
function attachLooseMedia(posts: IgPost[], files: ZipFile[]): void {
  const mediaFiles = files.filter((f) =>
    /\.(jpe?g|png|webp|mp4|mov)$/i.test(f.name) && !f.name.startsWith("imports/"),
  );
  if (mediaFiles.length === 0 || posts.length === 0) return;

  const used = new Set<string>();

  for (const post of posts) {
    if ((post.media_urls?.length ?? 0) > 0) continue;
    const key = (post.title ?? post.caption ?? "").toLowerCase();
    const tokens = key.split(/[\s,;:|\-_/()]+/).filter((t) => t.length > 2);

    // Dosya adında ilan başlığı/ada/parsel token'ları geçen görselleri eşle
    const matches: string[] = [];
    for (const mf of mediaFiles) {
      if (used.has(mf.name)) continue;
      const nameLower = mf.name.toLowerCase();
      const hit = tokens.some((t) => nameLower.includes(t));
      if (hit) {
        matches.push(mf.name);
        used.add(mf.name);
      }
      if (matches.length >= 8) break;
    }
    if (matches.length > 0) {
      post.media_urls = matches;
    }
  }

  // Eşleşmemiş görselleri ilk görselsiz ilana ata
  const remaining = mediaFiles.filter((f) => !used.has(f.name));
  if (remaining.length > 0) {
    const target = posts.find((p) => (p.media_urls?.length ?? 0) === 0) ?? posts[0];
    if (target) {
      target.media_urls = [...(target.media_urls ?? []), ...remaining.slice(0, 10).map((f) => f.name)];
    }
  }
}


function extractInstagramPosts(files: ZipFile[]): IgPost[] {
  const posts: IgPost[] = [];

  for (const f of files) {
    const lower = f.name.toLowerCase();

    if (lower.endsWith(".json") &&
        (lower.includes("posts") || lower.includes("media") || lower.includes("content"))) {
      const text = new TextDecoder().decode(f.data);
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { continue; }
      const collected: IgPost[] = [];
      walkPosts(parsed, collected, f.name);
      posts.push(...collected);
      continue;
    }

    // Instagram HTML arşivi: posts_1.html, your_instagram_activity/*.html, index.html
    if (lower.endsWith(".html") || lower.endsWith(".htm")) {
      const html = new TextDecoder().decode(f.data);
      const collected = parseInstagramHtml(html, f.name, files);
      posts.push(...collected);
    }
  }

  // Aynı pk/id tekrarlarını ele
  const seen = new Set<string>();
  return posts.filter((p) => {
    const key = p.pk ?? p.id ?? p.caption ?? Math.random().toString();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Instagram'ın HTML arşivini ayrıştırır. Çeşitli Instagram sürümleri farklı
// işaretleme kullanır; bu nedenle birden fazla strateji dener:
//   1. <div class="wp-box"> / <section> blokları
//   2. Tekrarlanan <article> / <div class="item_..."> yapıları
//   3. Tüm metni + görselleri tek gönderi olarak al (son çare)
function parseInstagramHtml(html: string, sourceName: string, allFiles: ZipFile[]): IgPost[] {
  const posts: IgPost[] = [];

  // --- Strateji 1: wp-box / section / article blokları ---
  const blockRe = /<(?:section|article|div)[^>]*class="[^"]*(?:wp-box|history-item|item|post|content|media)[^"]*"[^>]*>/gi;
  const positions: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null) positions.push(m.index);

  if (positions.length >= 2) {
    positions.push(html.length);
    let idx = 0;
    for (let i = 0; i < positions.length - 1; i++) {
      idx++;
      const block = html.slice(positions[i], positions[i + 1]);
      const caption = extractHtmlCaption(block) ?? extractHtmlAnyText(block);
      const media = extractHtmlMediaPaths(block);
      if (!caption && media.length === 0) continue;
      posts.push({
        pk: `${sourceName}#${idx}`,
        id: `${sourceName}#${idx}`,
        caption: caption ?? null,
        media_urls: media,
        timestamp: extractHtmlTimestamp(block) ?? undefined,
        title: undefined,
      });
    }
  }

  // --- Strateji 2: <img> etiketlerinden medya + çevresindeki metni yakala ---
  if (posts.length === 0) {
    const imgBlocks = splitByImages(html);
    if (imgBlocks.length > 0) {
      let idx = 0;
      for (const block of imgBlocks) {
        idx++;
        const caption = extractHtmlCaption(block) ?? extractHtmlAnyText(block);
        const media = extractHtmlMediaPaths(block);
        if (!caption && media.length === 0) continue;
        posts.push({
          pk: `${sourceName}#img${idx}`,
          id: `${sourceName}#img${idx}`,
          caption: caption ?? null,
          media_urls: media,
          timestamp: extractHtmlTimestamp(block) ?? undefined,
          title: undefined,
        });
      }
    }
  }

  // --- Strateji 3: Tüm dosyayı tek gönderi olarak al ---
  if (posts.length === 0) {
    const allText = stripHtml(html).trim();
    const allMedia = extractHtmlMediaPaths(html);
    if (allText || allMedia.length > 0) {
      posts.push({
        pk: sourceName,
        id: sourceName,
        caption: allText || null,
        media_urls: allMedia,
        timestamp: undefined,
        title: undefined,
      });
    }
  }

  void allFiles;
  return posts;
}

// <img> etiketlerini merkez alarak bloklara ayırır: her görsel + öncesindeki metin
function splitByImages(html: string): string[] {
  const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/gi;
  const imgPositions: Array<{ idx: number; src: string }> = [];
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(html)) !== null) {
    imgPositions.push({ idx: im.index, src: im[1] });
  }
  if (imgPositions.length === 0) return [];

  const blocks: string[] = [];
  const start = 0;
  for (let i = 0; i < imgPositions.length; i++) {
    const prevEnd = i > 0 ? imgPositions[i - 1].idx + 200 : start;
    const cur = imgPositions[i].idx;
    blocks.push(html.slice(prevEnd, cur + 500));
  }
  return blocks;
}

function extractHtmlCaption(block: string): string | null {
  // Önce caption sınıfını dene
  const capRe = /<div[^>]*class="[^"]*caption[^"]*"[^>]*>([\s\S]*?)<\/div>/i;
  const m = block.match(capRe);
  if (m) return decodeHtmlEntities(stripHtml(m[1])).trim();
  // header / title / text sınıfları
  const headerRe = /<div[^>]*class="[^"]*(?:header|title|text|description)[^"]*"[^>]*>([\s\S]*?)<\/div>/i;
  const hm = block.match(headerRe);
  if (hm) return decodeHtmlEntities(stripHtml(hm[1])).trim();
  // <p> etiketleri
  const pRe = /<p[^>]*>([\s\S]*?)<\/p>/i;
  const pm = block.match(pRe);
  if (pm && pm[1].trim().length > 10) return decodeHtmlEntities(stripHtml(pm[1])).trim();
  return null;
}

// Caption bulunamazsa, bloktaki tüm metni topla (kısa değilse)
function extractHtmlAnyText(block: string): string | null {
  const text = stripHtml(block).trim();
  if (text.length < 10) return null;
  // Çok uzun metni paragraflara böl, ilk anlamlı parçayı al
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length > 3);
  return lines.slice(0, 5).join("\n");
}

function extractHtmlMediaPaths(block: string): string[] {
  const urls: string[] = [];
  const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(block)) !== null) {
    const src = im[1].trim();
    if (/\.(jpe?g|png|webp|mp4|mov)$/i.test(src)) urls.push(src);
  }
  const vidRe = /<video[^>]*src="([^"]+)"[^>]*>/gi;
  let vm: RegExpExecArray | null;
  while ((vm = vidRe.exec(block)) !== null) {
    urls.push(vm[1].trim());
  }
  return urls;
}

function extractHtmlTimestamp(block: string): string | null {
  const tsRe = /<[^>]*class="[^"]*timestamp[^"]*"[^>]*>([^<]+)<\/[^>]+>/i;
  const m = block.match(tsRe);
  return m ? m[1].trim() : null;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function walkPosts(node: unknown, out: IgPost[], sourceName: string, depth = 0) {
  if (depth > 12 || !node) return;
  if (Array.isArray(node)) {
    for (const item of node) walkPosts(item, out, sourceName, depth + 1);
    return;
  }
  if (typeof node !== "object") return;
  const obj = node as Record<string, unknown>;

  // Yaygın Instagram arşiv kalıplarını yakala
  const caption = pickString(obj["caption"]) ?? pickString(obj["text"]);
  const pk = pickString(obj["pk"]) ?? pickString(obj["id"]);
  const timestamp = pickString(obj["timestamp"]) ?? pickString(obj["taken_at_timestamp"]);

  const mediaUrls: string[] = [];
  for (const key of ["media", "media_urls", "images", "videos", "path", "uri"]) {
    collectMedia(obj[key], mediaUrls);
  }
  // posts_1.json: her girişin "media" dizisi içinde path/içerik bulunur
  if (Array.isArray(obj["media"])) {
    for (const m of obj["media"] as unknown[]) {
      if (m && typeof m === "object") {
        const mediaItem = m as Record<string, unknown>;
        collectMedia(mediaItem["uri"], mediaUrls);
        collectMedia(mediaItem["path"], mediaUrls);
      }
    }
  }

  if (caption || mediaUrls.length > 0 || pk) {
    out.push({
      pk: pk ?? undefined,
      id: pk ?? undefined,
      caption: caption ?? null,
      media_urls: mediaUrls,
      timestamp: timestamp ?? undefined,
      title: undefined,
    });
  }

  // İç içe nesneleri tara
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") walkPosts(v, out, sourceName, depth + 1);
  }
}

function pickString(v: unknown): string | undefined {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number") return String(v);
  return undefined;
}

function collectMedia(v: unknown, out: string[]) {
  if (typeof v === "string" && /\.(jpe?g|png|webp|mp4|mov)$/i.test(v)) {
    out.push(v);
  } else if (Array.isArray(v)) {
    for (const item of v) collectMedia(item, out);
  }
}

// ---------------------------------------------------------------------------
// Medya yükleme — arşiv içindeki dosyaları Supabase Storage'a aktar
// ---------------------------------------------------------------------------
async function uploadPostMedia(
  sb: ReturnType<typeof createSupabaseClient>,
  files: ZipFile[],
  post: IgPost,
): Promise<string[]> {
  const urls: string[] = [];
  const mediaFiles = files.filter((f) => /\.(jpe?g|png|webp|mp4|mov)$/i.test(f.name));

  for (const rel of post.media_urls ?? []) {
    // Görsel yolunu normalize et: URL çözme, baştaki ./ kaldırma
    let cleaned = rel;
    try { cleaned = decodeURIComponent(rel); } catch { /* keep */ }
    cleaned = cleaned.replace(/^\.?\//, "");

    // Önce tam yol eşleşmesi dene, sonra basename ile
    const basename = cleaned.split("/").pop() ?? cleaned;
    const file = files.find((f) => f.name.endsWith(cleaned)) ??
      files.find((f) => f.name.endsWith(rel)) ??
      files.find((f) => f.name.split("/").pop() === basename) ??
      // Dosya adı benzerliği: aynı basename'e sahip ilk medya
      mediaFiles.find((f) => f.name.includes(basename));

    if (!file) continue;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
    const isVideo = ext === "mp4" || ext === "mov";
    const bucket = isVideo ? "listing-videos" : "listing-images";
    const path = `imports/${post.pk ?? Date.now()}-${urls.length}.${ext}`;
    try {
      const { error } = await sb.storage.from(bucket).upload(path, file.data, {
        contentType: isVideo ? `video/${ext}` : `image/${ext === "jpg" ? "jpeg" : ext}`,
        upsert: true,
      });
      if (error) continue;
      const { data } = sb.storage.from(bucket).getPublicUrl(path);
      if (data?.publicUrl) urls.push(data.publicUrl);
    } catch {
      // tek dosya hatası tüm içe aktarımı durdurmasın
    }
  }

  // Görsel başvurusu yoksa ama klasörde serbest görseller varsa, ilk birkaçını bağla
  if (urls.length === 0 && mediaFiles.length > 0) {
    for (const file of mediaFiles.slice(0, 5)) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const isVideo = ext === "mp4" || ext === "mov";
      const bucket = isVideo ? "listing-videos" : "listing-images";
      const path = `imports/${post.pk ?? Date.now()}-loose-${urls.length}.${ext}`;
      try {
        const { error } = await sb.storage.from(bucket).upload(path, file.data, {
          contentType: isVideo ? `video/${ext}` : `image/${ext === "jpg" ? "jpeg" : ext}`,
          upsert: true,
        });
        if (error) continue;
        const { data } = sb.storage.from(bucket).getPublicUrl(path);
        if (data?.publicUrl) urls.push(data.publicUrl);
      } catch { /* skip */ }
    }
  }

  return urls;
}

// ---------------------------------------------------------------------------
// Manus AI ile metin ayrıştırma
// ---------------------------------------------------------------------------
async function extractFactsWithManus(apiKey: string, post: IgPost): Promise<ExtractedFacts> {
  const caption = (post.caption ?? "").trim();
  if (!caption) return fallbackExtractFacts(post);

  const prompt = [
    "Sen Türkçe gayrimenkul ilan metinlerini ayrıştıran bir asistansın.",
    "Aşağıdaki Instagram gönderisi metninden yapılandırılan arsa ilanı bilgilerini çıkar.",
    "SADECE JSON döndür, başka metin yazma. Şu alanları içersin:",
    'title (kısa başlık), price (sayı), area_m2 (sayı), ada (metin), parsel (metin),',
    "district (İlçe), neighborhood (Mahalle), zoning_status (imar), description (özgün açıklama).",
    "Bilinmeyen alanları boş string veya 0 yap.",
    "",
    "Gönderi metni:",
    caption,
  ].join("\n");

  const taskId = await createManusTask(apiKey, prompt);
  if (!taskId) return fallbackExtractFacts(post);

  const output = await pollManusTask(apiKey, taskId);
  if (!output) return fallbackExtractFacts(post);

  try {
    const jsonText = output.replace(/```json\s*|\s*```/g, "").trim();
    const parsed = JSON.parse(jsonText);
    return {
      title: String(parsed.title ?? "").slice(0, 120),
      price: toNum(parsed.price),
      area_m2: toNum(parsed.area_m2),
      ada: String(parsed.ada ?? "").trim(),
      parsel: String(parsed.parsel ?? "").trim(),
      district: String(parsed.district ?? "").trim(),
      neighborhood: String(parsed.neighborhood ?? "").trim(),
      zoning_status: String(parsed.zoning_status ?? "").trim(),
      description: String(parsed.description ?? caption).slice(0, 2000),
    };
  } catch {
    return fallbackExtractFacts(post);
  }
}

async function createManusTask(apiKey: string, prompt: string): Promise<string | null> {
  const res = await fetch(`${MANUS_BASE}/task.create`, {
    method: "POST",
    headers: { "x-manus-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: { content: [{ type: "text", text: prompt, visibility: "visible" }] },
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.data?.id ?? data?.id ?? data?.task_id ?? null;
}

async function pollManusTask(apiKey: string, taskId: string): Promise<string | null> {
  const started = Date.now();
  while (Date.now() - started < MAX_POLL_MS) {
    await sleep(POLL_INTERVAL_MS);
    const res = await fetch(
      `${MANUS_BASE}/task.listMessages?task_id=${encodeURIComponent(taskId)}`,
      { headers: { "x-manus-api-key": apiKey } },
    );
    if (!res.ok) continue;
    const data = await res.json();
    const status = data?.data?.agent_status ?? data?.agent_status ?? "running";
    if (status === "running" || status === "waiting") continue;
    if (status === "stopped" || status === "completed" || status === "success") {
      return extractAgentOutput(data);
    }
    return null;
  }
  return null;
}

function extractAgentOutput(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  const nested = root.data && typeof root.data === "object"
    ? root.data as Record<string, unknown>
    : undefined;
  const rawMessages = nested?.messages ?? root.messages;
  const messages = Array.isArray(rawMessages) ? rawMessages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!message || typeof message !== "object") continue;
    const record = message as Record<string, unknown>;
    const content = record.content ?? record.text ?? record.message ?? record.output;
    if (typeof content === "string" && content.trim()) return content.trim();
  }
  const direct = nested?.result ?? root.result ?? nested?.output ?? root.output;
  return typeof direct === "string" && direct.trim() ? direct.trim() : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Manus yoksa basit regex tabanlı yedek çıkarıcı
// ---------------------------------------------------------------------------
function fallbackExtractFacts(post: IgPost): ExtractedFacts {
  const text = post.caption ?? "";
  return {
    title: text.split("\n")[0]?.slice(0, 120) || "Instagram Arşiv İlanı",
    price: findNumber(text, /(fiyat[:\s]+|₺|tl)\s*([\d.\s]+)/i) ?? 0,
    area_m2: findNumber(text, /([\d.,]+)\s*m²/i) ?? 0,
    ada: findToken(text, /ada[:\s]+([\w-]+)/i),
    parsel: findToken(text, /parsel[:\s]+([\w-]+)/i),
    district: findToken(text, /ilçe[:\s]+([\wçğıöşü]+)/i),
    neighborhood: findToken(text, /mahalle[:\s]+([\wçğıöşü]+)/i),
    zoning_status: findToken(text, /imar[:\s]+([\wçğıöşü ]+)/i),
    description: text.slice(0, 2000),
  };
}

function findNumber(text: string, re: RegExp): number | null {
  const m = text.match(re);
  if (!m) return null;
  const n = parseFloat(m[2]?.replace(/\./g, "").replace(",", ".") ?? m[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function findToken(text: string, re: RegExp): string {
  const m = text.match(re);
  return m ? m[1].trim() : "";
}

function toNum(v: unknown): number {
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

// Tablo sütunlarından gelen yapılandırılmış alanları, AI/regex çıktısıyla
// birleştirir; tablo değeri boş/değersizse AI değerini kullanır.
function mergeFacts(base: ExtractedFacts, ai: ExtractedFacts): ExtractedFacts {
  const pickStr = (b: string, a: string) => (b && b.trim() ? b.trim() : a.trim());
  const pickNum = (b: number, a: number) => (b > 0 ? b : a);
  return {
    title: pickStr(base.title, ai.title),
    price: pickNum(base.price, ai.price),
    area_m2: pickNum(base.area_m2, ai.area_m2),
    ada: pickStr(base.ada, ai.ada),
    parsel: pickStr(base.parsel, ai.parsel),
    district: pickStr(base.district, ai.district),
    neighborhood: pickStr(base.neighborhood, ai.neighborhood),
    zoning_status: pickStr(base.zoning_status, ai.zoning_status),
    description: pickStr(base.description, ai.description),
  };
}
