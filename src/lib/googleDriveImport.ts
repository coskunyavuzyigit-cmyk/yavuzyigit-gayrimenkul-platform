import { supabase } from '@/lib/supabase';
// Google Drive'dan dosya seçmek için Google Identity Services + Picker kullanır.
// Yönetim panelinden çağrılır. OAuth istemci kimliği Sistem Ayarları'ndan alınır.

// Google Identity Services / Picker resmî tip paketi olmadan çalışma anında yüklenir;
// bu yüzden global nesneler bilinçli olarak tipsiz bırakılır.
/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    google?: any;
    gapi?: any;
    tokenClient?: any;
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

interface GoogleTokenResponse { access_token?: string }
interface GoogleError { message?: string }
interface PickerResult { action: string; docs?: { id?: string; name?: string }[] }

export interface PickedDriveFile {
  fileId: string;
  fileName: string;
  accessToken: string;
}

const PICKER_SCOPE = "https://www.googleapis.com/auth/drive.readonly";

let pickerLoaded = false;
let gisLoaded = false;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const el = document.createElement("script");
    el.src = src;
    el.async = true;
    el.defer = true;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`Betik yüklenemedi: ${src}`));
    document.head.appendChild(el);
  });
}

async function ensureLibrariesLoaded(): Promise<void> {
  await Promise.all([
    loadScript("https://apis.google.com/js/api.js").then(() =>
      new Promise<void>((resolve) => window.gapi?.load("picker", { callback: () => resolve() })),
    ),
    loadScript("https://accounts.google.com/gsi/client").then(() => {
      gisLoaded = !!window.google?.accounts?.oauth2;
    }),
  ]);
  pickerLoaded = !!window.google?.picker;
}

// Erişim belirteci alır ve Google Picker'ı açar; yönetici tek bir dosya seçer.
export async function pickDriveArchive(oauthClientId: string): Promise<PickedDriveFile | null> {
  if (!oauthClientId.trim()) {
    throw new Error(
      "Google OAuth İstemci Kimliği yapılandırılmamış. Sistem Ayarları'ndan ekleyin.",
    );
  }
  await ensureLibrariesLoaded();
  if (!pickerLoaded || !gisLoaded) {
    throw new Error("Google Picker kütüphaneleri yüklenemedi. Tarayıcı engelini kontrol edin.");
  }

  const accessToken = await requestAccessToken(oauthClientId);
  const file = await openPicker(accessToken, oauthClientId);
  if (!file) return null;
  return { fileId: file.id, fileName: file.name, accessToken };
}

function requestAccessToken(clientId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: PICKER_SCOPE,
      callback: (resp: GoogleTokenResponse) => {
        if (resp?.access_token) resolve(resp.access_token);
        else reject(new Error("Google erişim belirteci alınamadı."));
      },
      error_callback: (err: GoogleError) =>
        reject(new Error(err?.message ?? "Google izni reddedildi.")),
    });
    client.requestAccessToken();
  });
}

function openPicker(token: string, appId: string): Promise<{ id: string; name: string } | null> {
  return new Promise((resolve) => {
    const docsView = new window.google.picker.DocsView(window.google.picker.ViewId.DOCS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMode(window.google.picker.DocsViewMode.LIST);

    const picker = new window.google.picker.PickerBuilder()
      .setAppId(appId)
      .setOAuthToken(token)
      .addView(docsView)
      .addView(window.google.picker.ViewId.FOLDERS)
      .setTitle("Google Drive'dan arşiv seçin (ZIP, klasör, CSV/Excel veya HTML)")
      .setCallback((data: PickerResult) => {
        if (data.action === window.google.picker.Action.PICKED) {
          const doc = data.docs?.[0];
          if (doc?.id) resolve({ id: doc.id, name: doc.name ?? "arsiv" });
          else resolve(null);
        } else if (data.action === window.google.picker.Action.CANCEL) {
          resolve(null);
        }
      })
      .build();
    picker.setVisible(true);
  });
}

// Sunucu tarafına içe aktarım isteği gönderir.
export async function importInstagramArchive(
  picked: PickedDriveFile,
): Promise<{
  ok: boolean;
  imported: number;
  attempted: number;
  drafts: Array<{ id: string; title: string }>;
  errors: string[];
  summary?: string;
  scanned?: number;
}> {
  const sessionToken = (await supabase.auth.getSession()).data.session?.access_token;
  if (!sessionToken) throw new Error('Bu işlem için yönetici girişi gerekli.');
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/import-instagram-archive`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({
      accessToken: picked.accessToken,
      fileId: picked.fileId,
      fileName: picked.fileName,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error ?? `İçe aktarım başarısız (${res.status})`);
  }
  if (!data.ok && data.error) {
    throw new Error(data.error);
  }
  return data;
}
