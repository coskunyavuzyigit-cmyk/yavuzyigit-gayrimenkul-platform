// Manus AI integration proxy — keeps the API key server-side.
// POST { action: "voiceover_script" | "enrich_description", payload }
// Calls the real Manus public API (https://api.manus.ai/v2) to run an AI
// agent task asynchronously, polls for completion, and returns the agent output.
//
// Actions:
//   voiceover_script  — turns listing data into a professional Turkish voiceover script
//   enrich_description — turns raw listing facts into an SEO-friendly sales description

import { createClient as createSupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { requireAdmin, withCors } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const MANUS_BASE = "https://api.manus.ai/v2";
const POLL_INTERVAL_MS = 2500;
const MAX_POLL_MS = 120_000; // 2 dakika üst sınır

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  const auth = await requireAdmin(req);
  if (!auth.ok) return withCors(auth.response, corsHeaders);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    let apiKey = Deno.env.get("MANUS_API_KEY") ?? "";
    if (!apiKey && supabaseUrl && serviceKey) {
      const { data } = await createSupabaseClient(supabaseUrl, serviceKey)
        .from("site_settings")
        .select("manus_api_key")
        .eq("id", 1)
        .maybeSingle();
      apiKey = (data?.manus_api_key ?? "").trim();
    }
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error:
            "Manus AI anahtarı yapılandırılmamış. Yönetim paneli > Sistem Ayarları bölümünden ekleyin.",
        }),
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
    const action: string = typeof body?.action === "string" ? body.action : "";
    const payload: Record<string, unknown> =
      body?.payload && typeof body.payload === "object" ? body.payload as Record<string, unknown> : {};

    if (action !== "voiceover_script" && action !== "enrich_description") {
      return new Response(
        JSON.stringify({ error: "Geçersiz action. 'voiceover_script' veya 'enrich_description' bekleniyor." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (JSON.stringify(payload).length > 12000) {
      return new Response(
        JSON.stringify({ error: "AI isteği veri boyutu sınırını aşıyor." }),
        { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const prompt = buildPrompt(action, payload);
    if (!prompt.trim()) {
      return new Response(
        JSON.stringify({ error: "İlan verileri eksik — Manus AI için yeterli bilgi bulunamadı." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 1) Manus'ta asenkron görev oluştur
    const createRes = await fetch(`${MANUS_BASE}/task.create`, {
      method: "POST",
      headers: {
        "x-manus-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          content: [{ type: "text", text: prompt, visibility: "visible" }],
        },
      }),
    });

    if (!createRes.ok) {
      const detail = await createRes.text();
      return new Response(
        JSON.stringify({ error: `Manus görev oluşturma hatası (${createRes.status}): ${detail.slice(0, 300)}` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const createData = await createRes.json();
    const taskId: string | undefined = createData?.data?.id ?? createData?.id ?? createData?.task_id;
    if (!taskId) {
      return new Response(
        JSON.stringify({ error: "Manus görev kimliği alınamadı." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 2) Görev tamamlanana kadar polling yap
    const started = Date.now();
    let lastError: string | null = null;
    while (Date.now() - started < MAX_POLL_MS) {
      await sleep(POLL_INTERVAL_MS);

      const pollRes = await fetch(`${MANUS_BASE}/task.listMessages?task_id=${encodeURIComponent(taskId)}`, {
        headers: { "x-manus-api-key": apiKey },
      });
      if (!pollRes.ok) {
        const detail = await pollRes.text();
        lastError = `Manus polling hatası (${pollRes.status}): ${detail.slice(0, 200)}`;
        continue;
      }
      const pollData = await pollRes.json();
      const status: string = pollData?.data?.agent_status ?? pollData?.agent_status ?? "running";

      if (status === "running" || status === "waiting") continue;
      if (status === "stopped" || status === "completed" || status === "success") {
        const output = extractAgentOutput(pollData);
        if (output) {
          return new Response(
            JSON.stringify({ ok: true, output, action }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
        lastError = "Manus görevi tamamlandı ancak çıktı alınamadı.";
        continue;
      }
      if (status === "failed" || status === "error") {
        return new Response(
          JSON.stringify({ error: lastError ?? "Manus görevi başarısız oldu." }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    return new Response(
      JSON.stringify({
        error:
          lastError ??
          "Manus AI görevi zaman aşımına uğradı. Daha kısa metinle tekrar deneyin.",
      }),
      { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Manus yanıtı farklı şekillerde gelir; en bilgilendirici metin parçasını seçer.
function extractAgentOutput(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  const nested = root.data && typeof root.data === "object"
    ? root.data as Record<string, unknown>
    : undefined;
  const rawMessages = nested?.messages ?? root.messages;
  const messages = Array.isArray(rawMessages) ? rawMessages : [];
  const agentMessages = messages.filter((message) => {
    if (!message || typeof message !== "object") return false;
    const record = message as Record<string, unknown>;
    return record.role === "agent" || record.role === "assistant" || record.type === "agent" || record.type === "message";
  });

  for (let i = agentMessages.length - 1; i >= 0; i--) {
    const message = agentMessages[i] as Record<string, unknown>;
    const content = message.content ?? message.text ?? message.message ?? message.output;
    if (typeof content === "string" && content.trim()) return content.trim();
    if (Array.isArray(content)) {
      const joined = content
        .map((part) => {
          if (typeof part === "string") return part;
          if (!part || typeof part !== "object") return "";
          const record = part as Record<string, unknown>;
          const text = record.text ?? record.content;
          return typeof text === "string" ? text : "";
        })
        .filter(Boolean)
        .join("\n");
      if (joined.trim()) return joined.trim();
    }
  }

  const direct = nested?.result ?? root.result ?? nested?.output ?? root.output;
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  return null;
}

function buildPrompt(action: string, p: Record<string, unknown>): string {
  const title = str(p.title);
  const district = str(p.district);
  const neighborhood = str(p.neighborhood);
  const price = num(p.price);
  const area = num(p.area_m2);
  const ada = str(p.ada);
  const parsel = str(p.parsel);
  const zoning = str(p.zoning_status);
  const description = str(p.description);
  const infra = p.infrastructure;
  const infraList = Array.isArray(infra)
    ? infra.map(str).filter(Boolean).join(", ")
    : typeof infra === "object" && infra
      ? Object.keys(infra as Record<string, unknown>)
          .filter((k) => (infra as Record<string, unknown>)[k])
          .join(", ")
      : "";
  const roi = num(p.estimated_roi_percentage);

  const facts = [
    `Başlık: ${title}`,
    district && `İlçe: ${district}`,
    neighborhood && `Mahalle: ${neighborhood}`,
    area > 0 && `Alan: ${area} m²`,
    price > 0 && `Fiyat: ${new Intl.NumberFormat("tr-TR").format(price)} ₺`,
    ada && `Ada: ${ada}`,
    parsel && `Parsel: ${parsel}`,
    zoning && `İmar durumu: ${zoning}`,
    infraList && `Altyapı: ${infraList}`,
    roi > 0 && `Tahmini ROI: %${roi}`,
    description && `Mevcut açıklama: ${description}`,
  ]
    .filter(Boolean)
    .join("\n");

  if (action === "voiceover_script") {
    return [
      "Sen profesyonel bir gayrimenkul seslendirme metni yazarısın.",
      "Aşağıdaki ilan verilerinden yola çıkarak, Türkçe ve seslendirmeye uygun,",
      "akıcı ve ikna edici bir gayrimenkul tanıtım seslendirme metni (voiceover script) yaz.",
      "",
      "Kurallar:",
      "- Sadece seslendirilecek metni yaz; başlık, liste veya açıklama ekleme.",
      "- Fiyat ve sayıları yazıyla değil, rakamla yaz (ör. '15.500.000 Türk Lirası').",
      "- 60-90 kelime arası, kısa ve etkili tut.",
      "- Son cümle 'Karasu Mertyapı güvencesiyle detaylı bilgi ve yer görme randevusu için bizimle iletişime geçin.' olsun.",
      "",
      "İlan verileri:",
      facts,
    ].join("\n");
  }

  // enrich_description
  return [
    "Sen tecrübeli bir gayrimenkul pazarlama metni yazarısın.",
    "Aşağıdaki ilan verilerinden yola çıkarak, SEO uyumlu, dikkat çekici ve satış odaklı",
    "bir ilan açıklaması yaz. Türkçe yaz. 2-3 paragraf tut.",
    "",
    "Kurallar:",
    "- Sadece açıklama metnini yaz; başlık, etiket veya liste formatı kullanma.",
    "- Bölge avantajlarını, altyapıyı, yatırım fırsatını vurgula.",
    "- Doğal, akıcı ve profesyonel bir ton kullan.",
    "",
    "İlan verileri:",
    facts,
  ].join("\n");
}

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}
function num(v: unknown): number {
  const n = typeof v === "number" ? v : parseFloat(str(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}
