import { supabase } from '@/lib/supabase';

export type MediaKind = 'image' | 'video';

export interface UploadedMedia {
  url: string;
  path: string;
  kind: MediaKind;
  name: string;
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
const VIDEO_TYPES = ['video/mp4', 'video/webm'];
const MAX_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB
const MAX_VIDEO_BYTES = 80 * 1024 * 1024; // 80 MB

export function classifyFile(file: File): MediaKind | null {
  if (IMAGE_TYPES.includes(file.type)) return 'image';
  if (VIDEO_TYPES.includes(file.type)) return 'video';
  return null;
}

export function validateFile(file: File): { ok: true; kind: MediaKind } | { ok: false; reason: string } {
  const kind = classifyFile(file);
  if (!kind) {
    return { ok: false, reason: `${file.name}: desteklenmeyen dosya türü (yalnızca JPG/PNG/MP4).` };
  }
  const limit = kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (file.size > limit) {
    const mb = Math.round(limit / 1024 / 1024);
    return { ok: false, reason: `${file.name}: ${kind === 'image' ? 'Görsel' : 'Video'} ${mb} MB sınırını aşıyor.` };
  }
  return { ok: true, kind };
}

function extFor(file: File): string {
  const dot = file.name.lastIndexOf('.');
  if (dot >= 0) return file.name.slice(dot);
  if (file.type === 'image/jpeg' || file.type === 'image/jpg') return '.jpg';
  if (file.type === 'image/png') return '.png';
  if (file.type === 'image/webp') return '.webp';
  if (file.type === 'video/mp4') return '.mp4';
  if (file.type === 'video/webm') return '.webm';
  return '';
}

export async function uploadMedia(
  file: File,
  listingId: string,
  kind: MediaKind,
): Promise<UploadedMedia> {
  const check = validateFile(file);
  if (!check.ok) throw new Error(check.reason);
  const folder = kind === 'image' ? 'images' : 'videos';
  const slug = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${listingId}/${folder}/${slug}${extFor(file)}`;

  const { error } = await supabase.storage
    .from('property-media')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(`Yükleme hatası: ${error.message}`);

  const { data } = supabase.storage.from('property-media').getPublicUrl(path);
  if (!data?.publicUrl) throw new Error('Yüklenen dosyanın adresi alınamadı.');
  return { url: data.publicUrl, path, kind, name: file.name };
}

export async function removeMedia(path: string): Promise<void> {
  const { error } = await supabase.storage.from('property-media').remove([path]);
  if (error) throw new Error(`Silme hatası: ${error.message}`);
}

/** Parse a storage public URL back into a bucket path for deletion. */
export function pathFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const idx = u.pathname.indexOf('/property-media/');
    if (idx < 0) return null;
    return decodeURIComponent(u.pathname.slice(idx + '/property-media/'.length));
  } catch {
    return null;
  }
}
