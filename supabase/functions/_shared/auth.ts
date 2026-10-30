import { createClient } from "npm:@supabase/supabase-js@2.57.4";

export type AuthResult =
  | { ok: true; userId: string; role: string }
  | { ok: false; response: Response };

const jsonHeaders = { "Content-Type": "application/json" };

function deny(message: string, status = 401): AuthResult {
  return {
    ok: false,
    response: new Response(JSON.stringify({ error: message }), {
      status,
      headers: jsonHeaders,
    }),
  };
}

export async function requireAdmin(req: Request): Promise<AuthResult> {
  const authorization = req.headers.get("Authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return deny("Yönetici oturumu gerekli.");

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) return deny("Sunucu kimlik doğrulama yapılandırması eksik.", 503);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await adminClient.auth.getUser(match[1]);
  if (error || !data.user) return deny("Geçersiz veya süresi dolmuş oturum.");
  if (data.user.app_metadata?.role !== "admin") return deny("Yönetici yetkisi gerekli.", 403);

  return { ok: true, userId: data.user.id, role: "admin" };
}

// Constant-time string comparison so secrets cannot be guessed by timing.
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function requireCronSecret(req: Request): AuthResult {
  const configured = (Deno.env.get("CRON_SECRET") ?? "").trim();
  const supplied = (req.headers.get("x-cron-secret") ?? "").trim();
  if (!configured || !supplied || !safeEqual(supplied, configured)) {
    return deny("Cron yetkisi geçersiz.", 403);
  }
  return { ok: true, userId: "cron", role: "cron" };
}

export async function requireAdminOrCron(req: Request): Promise<AuthResult> {
  if ((req.headers.get("x-cron-secret") ?? "").trim()) {
    const cron = requireCronSecret(req);
    if (cron.ok) return cron;
  }
  return requireAdmin(req);
}

export function withCors(response: Response, corsHeaders: Record<string, string>): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}
