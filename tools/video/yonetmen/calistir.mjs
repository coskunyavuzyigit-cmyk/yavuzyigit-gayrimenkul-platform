#!/usr/bin/env node
/**
 * Video Yönetmen — n8n "Video Yönetmen" akışının (8suFNvq65JdeaKcZ) n8n'siz çalıştırıcısı.
 * akis/*.js dosyaları n8n'deki kod düğümlerinin AYNISIDIR (20 Kasım 2026 canlı sürümünden alındı);
 * burada n8n'in $input / $('Düğüm') / this.helpers arayüzü taklit edilir ve düğümler aynı sırayla koşar.
 * Veri ve yapay zekâ sitenin kapısından gelir (OpenAI anahtarı yalnız Cloudflare'de):
 *   POST https://yavuzyigitgayrimenkul.com/api/public/yonetmen  (GitHub OIDC, audience "gunluk-yukle")
 *
 * Kullanım:
 *   node calistir.mjs plan istek.json > yanit.json      (eski /webhook/video-yonetmen-k8p3, sadece_plan)
 *   node calistir.mjs drone istek.json > yanit.json     (eski /webhook/video-drone-yonetmen-k8p3)
 *   node calistir.mjs kontrol istek.json > sonuc.json   (eski /webhook/video-kontrol-k8p3)
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const KLASOR = dirname(fileURLToPath(import.meta.url));
const AKIS = JSON.parse(readFileSync(join(KLASOR, "akis", "akis.json"), "utf8"));
const KAPI = process.env.YONETMEN_KAPI || "https://yavuzyigitgayrimenkul.com/api/public/yonetmen";
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), "[yönetmen]", ...a);

let jeton = null, jetonZamani = 0;
async function oidc() {
  if (jeton && Date.now() - jetonZamani < 4 * 60 * 1000) return jeton;
  const { ACTIONS_ID_TOKEN_REQUEST_URL: u, ACTIONS_ID_TOKEN_REQUEST_TOKEN: t } = process.env;
  if (!u || !t) throw new Error("GitHub OIDC yok (iş akışında permissions: id-token: write gerekli)");
  const r = await fetch(u + "&audience=gunluk-yukle", { headers: { Authorization: "bearer " + t } });
  jeton = (await r.json()).value; jetonZamani = Date.now();
  return jeton;
}

async function kapi(govde, deneme = 4) {
  let son;
  for (let i = 0; i < deneme; i++) {
    try {
      const r = await fetch(KAPI, {
        method: "POST",
        headers: { Authorization: "Bearer " + (await oidc()), "Content-Type": "application/json", "User-Agent": "yavuzyigit-video" },
        body: JSON.stringify(govde),
        signal: AbortSignal.timeout(300_000),
      });
      const buf = Buffer.from(await r.arrayBuffer());
      if (r.ok) return buf;
      son = new Error(`kapı ${govde.islem} ${r.status}: ${buf.toString("utf8").slice(0, 300)}`);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { son = e; }
    await new Promise((s) => setTimeout(s, 5000 * (i + 1)));
  }
  throw son;
}

// --- n8n kod düğümü taklidi ---
const ciktilar = {};
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const yardimcilar = (girdi) => ({
  getBinaryDataBuffer: async (i, ad) => {
    const b = girdi[i]?.binary?.[ad];
    if (!b) throw new Error("ikili veri yok: " + ad);
    return b;
  },
  httpRequest: async (o) => {
    const r = await fetch(o.url, { method: o.method || "GET", headers: o.headers, body: o.body ? JSON.stringify(o.body) : undefined, signal: AbortSignal.timeout(o.timeout || 30000) });
    return o.json ? r.json() : r.text();
  },
});
function dugumErisimi(ad) {
  const it = ciktilar[ad];
  if (!it) throw new Error(`Düğüm çalışmadı: ${ad}`);
  return { first: () => it[0], last: () => it[it.length - 1], all: () => it, item: it[0] };
}
async function kod(ad, girdi) {
  const dosya = AKIS.kod[ad];
  if (!dosya) throw new Error("kod düğümü yok: " + ad);
  const metin = readFileSync(join(KLASOR, "akis", dosya), "utf8");
  const fn = new AsyncFunction("$", "$input", "$json", "items", metin);
  const $input = { first: () => girdi[0], last: () => girdi[girdi.length - 1], all: () => girdi, item: girdi[0] };
  const sonuc = await fn.call({ helpers: yardimcilar(girdi) }, dugumErisimi, $input, girdi[0]?.json, girdi);
  const liste = (Array.isArray(sonuc) ? sonuc : [sonuc]).map((x) => (x && x.json ? x : { json: x }));
  ciktilar[ad] = liste;
  return liste;
}
async function openai(ad, govde) {
  log(ad, "→ OpenAI", govde.model || "");
  const buf = await kapi({ islem: "openai", govde });
  const c = JSON.parse(buf.toString("utf8"));
  if (c.error) throw new Error(`${ad}: ${JSON.stringify(c.error).slice(0, 300)}`);
  const it = [{ json: {}, binary: { data: buf } }];
  ciktilar[ad] = it;
  return it;
}
async function kurallar(ad) {
  const satirlar = JSON.parse((await kapi({ islem: "kurallar" })).toString("utf8"));
  const it = satirlar.map((r) => ({ json: r }));
  ciktilar[ad] = it.length ? it : [{ json: {} }];
  return ciktilar[ad];
}

/** Önceki plan ön kontrolden geçemediyse hatalar her yapay zekâ adımına (Yönetmen, Editör, Kısaltma) bildirilir. */
function hatalariEkle(govde, istek) {
  bankaEkle(govde, istek);
  const h = Array.isArray(istek.onceki_hatalar) ? istek.onceki_hatalar : [];
  if (!h.length || !govde?.messages?.[0]) return;
  const m = govde.messages[0];
  const ek = "\n\nÖNCEKİ PLANIN ÖN KONTROL HATALARI — bu planda KESİNLİKLE OLMAYACAK (her oda/özellik yalnız BİR sahnenin sözünde geçer; aynı kelimeyi başka sahnede kullanma):\n- " + h.join("\n- ");
  if (typeof m.content === "string") m.content += ek;
  else if (Array.isArray(m.content)) m.content.push({ type: "text", text: ek });
}

/** Cümle bankası: sesleri Manus'ta önceden kaydedilmiş cümleler. Söz yalnız bunlardan seçilir. */
function bankaEkle(govde, istek) {
  const b = Array.isArray(istek.cumle_bankasi) ? istek.cumle_bankasi : [];
  if (!b.length || !govde?.messages?.[0]) return;
  const m = govde.messages[0];
  const ek = "\n\nSÖZ KURALI (EN ÖNEMLİ, diğer söz kurallarının önüne geçer): Seslendirme kayıtlı bir sesle yapılır. Her sahnenin \"soz\" alanına AŞAĞIDAKİ LİSTEDEN bir cümleyi HARFİ HARFİNE (noktalama dahil) yaz; listede olmayan, değiştirilmiş ya da birleştirilmiş cümle YAZMA. Kapanış sahnesi sabittir. Aynı cümleyi iki sahnede kullanma. Kelime sınırı bu listedeki cümleler için geçerli sayılır.\nCÜMLE LİSTESİ:\n- " + b.join("\n- ");
  if (typeof m.content === "string") { if (!m.content.includes("SÖZ KURALI (EN ÖNEMLİ")) m.content += ek; }
  else if (Array.isArray(m.content)) m.content.push({ type: "text", text: ek });
}

async function plan(istek) {
  ciktilar["Yönetmen İsteği"] = [{ json: { body: istek, headers: {}, query: {} } }];
  const model = istek.model || "gpt-4.1";
  let x = await kurallar("Kuralları Oku (Yönetmen)");
  x = await kod("Kuralları Topla (Yönetmen)", x);
  const ilan = JSON.parse((await kapi({ islem: "ilan", ilan_id: x[0].json.body.ilan_id })).toString("utf8"));
  if (!ilan.length) throw new Error("İlan bulunamadı: " + istek.ilan_id);
  ciktilar["İlan Bilgisi"] = ilan.map((r) => ({ json: r }));
  x = await kod("İlan Düzeltme", ciktilar["İlan Bilgisi"]);
  x = await kod("Yönetmen İstemi", x);
  x = await kod("Drone Kuralları", x);
  x = await kod("Kural Katmanı (Yönetmen)", x);
  hatalariEkle(x[0].json.govde, istek);
  x = await openai("OpenAI Yönetmen", Object.assign({}, x[0].json.govde, { model }));
  x = await kod("Editör İstemi", x);
  x = await kod("Editör Ek Kuralları", x);
  x = await kod("Kural Katmanı (Editör)", x);
  hatalariEkle(x[0].json.govde, istek);
  x = await openai("OpenAI Editör", Object.assign({}, x[0].json.govde, { model }));
  x = await kod("Planı Çöz", x);
  for (let tur = 0; tur < 5; tur++) {
    x = await kod("Kural Bekçisi", x);
    if (!x[0].json.uzun) break;
    log("plan uzun, kısaltılıyor (tur " + (tur + 1) + ")");
    x = await kod("Kısaltma İstemi", x);
    x = await kod("Kural Katmanı (Kısaltma)", x);
    hatalariEkle(x[0].json.govde, istek);
    x = await openai("OpenAI Kısalt", x[0].json.govde);
    x = await kod("Kısaltmayı Uygula", x);
  }
  x = await kod("Ses Talimatı", x);
  x = await kod("Yönetmen Yanıtı", x);
  return x[0].json;
}

async function drone(istek) {
  ciktilar["Drone Yönetmen İsteği"] = [{ json: { body: istek, headers: {}, query: {} } }];
  let x = await kurallar("Kuralları Oku (Drone)");
  x = await kod("Kuralları Topla (Drone)", x);
  x = await kod("Drone Yönetmen İstemi", x);
  x = await kod("Drone Ek Kurallar", x);
  x = await kod("Kural Katmanı (Drone Yönetmen)", x);
  x = await openai("OpenAI Drone Yönetmen", x[0].json.govde);
  x = await kod("Drone Editör İstemi", x);
  x = await kod("Drone Editör Ek Kurallar", x);
  x = await kod("Kural Katmanı (Drone Editör)", x);
  x = await openai("OpenAI Drone Editör", x[0].json.govde);
  x = await kod("Drone Planı Çöz", x);
  // Manus ses görevi yok (ses ses_nova ile üretilir): yanıt doğrudan plandan.
  x = await kod("Drone Yanıtı", [{ json: {} }]);
  return x[0].json;
}

async function kontrol(istek) {
  ciktilar["Video Kontrol İsteği"] = [{ json: { body: istek, headers: {}, query: {} } }];
  let x = await kurallar("Kuralları Oku (Kontrol)");
  x = await kod("Kuralları Topla (Kontrol)", x);
  x = await kod("Kontrol İstemi", x);
  x = await kod("Kural Katmanı (Kontrol)", x);
  x = await openai("OpenAI Son Kontrol", x[0].json.govde);
  x = await kod("Kontrol Sonucu", x);
  return x[0].json;
}

const [mod, dosya] = process.argv.slice(2);
const istek = JSON.parse(readFileSync(dosya || "/dev/stdin", "utf8"));
const sonuc = mod === "kontrol" ? await kontrol(istek) : mod === "drone" ? await drone(istek) : await plan(istek);
process.stdout.write(JSON.stringify(sonuc));
