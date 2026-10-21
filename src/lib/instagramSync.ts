import { supabase } from '@/lib/supabase';
// Instagram otomatik senkronizasyon worker'ı için frontend istemcisi.
// Admin panelindeki "Instagram Senkron" sekmesi tarafından çağrılır.

export interface IgSyncRun {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: 'running' | 'success' | 'error';
  scanned: number;
  imported: number;
  published: number;
  new_post_urls: string[];
  errors: string[];
  summary: string | null;
}

export interface IgSyncResult {
  ok: boolean;
  status: 'success' | 'error' | 'skipped';
  scanned: number;
  imported: number;
  published: number;
  newPostUrls: string[];
  errors: string[];
  summary: string;
  logId?: string;
  error?: string;
}

export async function runInstagramSync(force: boolean): Promise<IgSyncResult> {
  const sessionToken = (await supabase.auth.getSession()).data.session?.access_token;
  if (!sessionToken) throw new Error('Bu işlem için yönetici girişi gerekli.');
  const endpoint = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/instagram-sync`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({ force }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error ?? `Senkronizasyon başarısız (${res.status})`);
  }
  return data as IgSyncResult;
}

export interface IgSyncSettings {
  ig_sync_profile_url: string | null;
  ig_sync_autopublish: boolean;
  ig_sync_interval_min: number;
  ig_sync_last_run: string | null;
}

export function timeAgo(iso: string | null): string {
  if (!iso) return 'hiç çalışmadı';
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'az önce';
  if (min < 60) return `${min} dk önce`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} saat önce`;
  const day = Math.floor(hr / 24);
  return `${day} gün önce`;
}

export function timeUntilNext(lastRun: string | null, intervalMin: number): string {
  if (!lastRun) return 'hazır';
  const elapsed = Date.now() - new Date(lastRun).getTime();
  const intervalMs = Math.max(5, intervalMin) * 60000;
  const remain = intervalMs - elapsed;
  if (remain <= 0) return 'hazır';
  const min = Math.ceil(remain / 60000);
  if (min < 60) return `${min} dk sonra`;
  return `${Math.ceil(min / 60)} saat sonra`;
}
