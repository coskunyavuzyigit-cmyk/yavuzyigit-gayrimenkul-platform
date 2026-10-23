import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LogIn,
  LogOut,
  Plus,
  Pencil,
  Trash2,
  Save,
  X,
  ShieldCheck,
  Loader2,
  AlertTriangle,
  Activity,
  Settings as SettingsIcon,
  Box,
  HeartPulse,
  CheckCircle2,
  XCircle,
  KeyRound,
  Phone,
  MessageCircle,
  Globe,
  Instagram,
  Facebook,
  Youtube,
  Linkedin,
} from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import MiniTestViewer from '@/components/MiniTestViewer';
import { supabase, type Listing, type ListingInput } from '@/lib/supabase';
import {
  useSiteSettings,
  updateSiteSettings,
  type SiteSettingsInput,
} from '@/lib/siteSettings';
import { computeListingHealth, healthColor } from '@/lib/healthCheck';
import { navigate } from '@/lib/router';
import { formatTRY, formatM2, DISTRICTS, ZONING_TYPES, hasValidCoordinates } from '@/lib/format';
import { generateTtsNarration } from '@/lib/audioTour';
import {
  generateAndUploadVoiceover,
  generateManusVoiceoverScript,
  enrichDescriptionWithManus,
  VOICE_PROFILES,
  type VoiceProfileKey,
  type ManusListingPayload,
} from '@/lib/voiceover';
import { parseDescription, INFRA_OPTIONS, INFRA_LABELS, type InfraKey, type InfraFlags } from '@/lib/descriptionParser';
import { lookupParcelCoordinates } from '@/lib/parcelLocator';
import { parseParcelGeometry } from '@/lib/parcelGeoJsonImport';
import { MapPin, Search, Upload, Hexagon } from 'lucide-react';
import MediaUploader from '@/components/MediaUploader';
import { pathFromUrl } from '@/lib/mediaUpload';
import { coverDataFromListing } from '@/lib/videoCover';
import { Volume2, Sparkles as SparklesIcon, Wand2, Images } from 'lucide-react';
import { pickDriveArchive, importInstagramArchive } from '@/lib/googleDriveImport';
import { Cloud, FolderDown, Send, Eye, Link2, Play, Image as ImageIcon, Rocket, RefreshCw, Clock, ExternalLink, ChevronDown } from 'lucide-react';
import { importInstagramUrl, isValidInstagramUrl, type IgUrlImportPreview } from '@/lib/instagramUrlImport';
import { runInstagramSync, type IgSyncRun } from '@/lib/instagramSync';

const CEMRE_PANEL_URL = 'https://cemre-kontro-znpvtq73.manus.space/';

type AdminTab = 'diagnostic' | 'listings' | 'drafts' | 'import' | 'settings';

export default function AdminPage() {
  const [session, setSession] = useState<boolean | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(!!s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setAuthLoading(false);
    if (error) setAuthError('Giriş bilgileri geçersiz veya bu hesaba yönetim yetkisi verilmemiş.');
  };

  if (session === null) {
    return (
      <div className="min-h-screen">
        <Header route={{ name: 'admin' }} />
        <div className="grid place-items-center py-20 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen">
        <Header route={{ name: 'admin' }} />
        <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
          <div className="glass-card p-6">
            <div className="mb-4 flex items-center gap-2 text-amber-400">
              <ShieldCheck className="h-5 w-5" />
              <h1 className="text-lg font-bold text-white">Yönetim Girişi</h1>
            </div>
            <p className="mb-5 text-sm text-slate-400">
              İlan eklemek, düzenlemek ve silmek için Supabase hesabınızla giriş yapın.
            </p>
            <form onSubmit={signIn} className="space-y-3">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">E-posta</label>
                <input type="email" required className="input-field mt-1" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@yavuzyigit.com" />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Şifre</label>
                <input type="password" required className="input-field mt-1" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              </div>
              {authError && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-300">{authError}</div>
              )}
              <button type="submit" disabled={authLoading} className="btn-primary w-full">
                {authLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                Giriş Yap
              </button>
            </form>
            <button onClick={() => navigate({ name: 'home' })} className="mt-4 w-full text-center text-xs text-slate-500 hover:text-amber-400">
              ← Anasayfaya dön
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <AdminDashboard onSignOut={() => supabase.auth.signOut()} />;
}

function collectListingMediaPaths(listing: Listing | undefined): { media: string[]; audio: string[] } {
  if (!listing) return { media: [], audio: [] };
  const media: string[] = [];
  const audio: string[] = [];
  const coverPath = pathFromUrl(listing.cover_image ?? '');
  if (coverPath) media.push(coverPath);
  for (const url of listing.gallery_images ?? []) {
    const p = pathFromUrl(url);
    if (p) media.push(p);
  }
  for (const url of listing.gallery_videos ?? []) {
    const p = pathFromUrl(url);
    if (p) media.push(p);
  }
  const audioPath = pathFromUrl(listing.audio_narration_url ?? '');
  if (audioPath) audio.push(audioPath);
  return { media, audio };
}

function AdminDashboard({ onSignOut }: { onSignOut: () => void }) {
  const [tab, setTab] = useState<AdminTab>('diagnostic');
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ListingInput | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { settings } = useSiteSettings();

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from('listings').select('*').order('created_at', { ascending: false });
    if (error) setError('İlanlar yüklenemedi. Yönetici yetkinizi kontrol edin.');
    else setListings((data as Listing[]) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const startCreate = () => { setEditingId(null); setEditing(emptyListing()); };
  const startEdit = (l: Listing) => { setEditingId(l.id); setEditing({ ...l }); };
  const remove = async (id: string) => {
    if (!confirm('Bu ilanı silmek istediğinize emin misiniz?')) return;
    const target = listings.find((l) => l.id === id);
    const paths = collectListingMediaPaths(target);
    if (paths.media.length > 0 || paths.audio.length > 0) {
      await supabase.storage.from('property-media').remove(paths.media);
      await supabase.storage.from('property-audio').remove(paths.audio);
    }
    const { error } = await supabase.from('listings').delete().eq('id', id);
    if (error) { alert(`Silme hatası: ${error.message}`); return; }
    setListings((prev) => prev.filter((l) => l.id !== id));
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    const payload = normalizeListing(editing);
    if (!payload.title.trim() || !payload.district.trim() || !payload.neighborhood.trim() || payload.price <= 0 || payload.area_m2 <= 0 || !hasValidCoordinates(payload.latitude, payload.longitude)) {
      setError('Başlık, konum, fiyat, alan ve geçerli koordinatlar zorunludur.');
      setSaving(false);
      return;
    }
    const result = editingId
      ? await supabase.from('listings').update(payload).eq('id', editingId)
      : await supabase.from('listings').insert(payload);
    setSaving(false);
    if (result.error) {
      setError('İlan kaydedilemedi. Yetkinizi ve zorunlu alanları kontrol edin.');
      return;
    }
    setEditing(null);
    setEditingId(null);
    load();
  };

  const healthData = useMemo(
    () => listings.map((l) => ({ listing: l, health: computeListingHealth(l) })),
    [listings],
  );
  const avgHealth = healthData.length
    ? Math.round(healthData.reduce((a, h) => a + h.health.score, 0) / healthData.length)
    : 0;
  const draftCount = listings.filter((l) => l.status === 'draft').length;
  const publishedCount = listings.filter((l) => l.status === 'published').length;
  const verifiedCount = listings.filter((l) => l.status === 'published' && l.is_verified).length;
  const unverifiedCount = listings.filter((l) => l.status === 'published' && !l.is_verified).length;

  const publishDraft = async (id: string) => {
    const { error } = await supabase.from('listings').update({ status: 'published' }).eq('id', id);
    if (error) { setError(error.message); return; }
    load();
  };

  return (
    <div className="min-h-screen">
      <Header route={{ name: 'admin' }} />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-eyebrow">YÖNETİM</span>
            <h1 className="heading-2 mt-1">Akıllı Yönetim Paneli</h1>
            <p className="text-sm text-slate-400">
              {loading ? 'İlanlar yükleniyor…' : `${listings.length} aktif ilan • ${publishedCount} yayında • ${verifiedCount} doğrulanmış • ${draftCount} taslak`}
            </p>
          </div>
          <div className="flex gap-2">
            <a href={CEMRE_PANEL_URL} target="_blank" rel="noreferrer" className="btn-ghost">
              <MessageCircle className="h-4 w-4" /> Cemre Operasyon <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button onClick={startCreate} className="btn-primary">
              <Plus className="h-4 w-4" /> Yeni İlan
            </button>
            <button onClick={onSignOut} className="btn-ghost">
              <LogOut className="h-4 w-4" /> Çıkış
            </button>
          </div>
        </div>

        {/* Visibility breakdown cards */}
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
            <div className="flex items-center gap-2 text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              <span className="text-sm font-bold text-white">Yayında & Doğrulanmış</span>
            </div>
            <div className="mt-2 text-2xl font-extrabold text-emerald-300">{verifiedCount}</div>
            <p className="mt-1 text-xs text-slate-400">Ziyaretçiye açık sitede görünür</p>
          </div>
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <div className="flex items-center gap-2 text-amber-400">
              <AlertTriangle className="h-4 w-4" />
              <span className="text-sm font-bold text-white">Yayında & Doğrulanmamış</span>
            </div>
            <div className="mt-2 text-2xl font-extrabold text-amber-300">{unverifiedCount}</div>
            <p className="mt-1 text-xs text-slate-400">Doğrulama kutusu işaretli değil — public sitede görünmez</p>
          </div>
          <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-4">
            <div className="flex items-center gap-2 text-slate-400">
              <FolderDown className="h-4 w-4" />
              <span className="text-sm font-bold text-white">Taslak</span>
            </div>
            <div className="mt-2 text-2xl font-extrabold text-slate-300">{draftCount}</div>
            <p className="mt-1 text-xs text-slate-400">Henüz yayına alınmamış</p>
          </div>
        </div>

        {unverifiedCount > 0 && (
          <div className="glass-card mb-5 flex items-start gap-3 border-amber-500/40 p-4 text-sm text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong>{unverifiedCount} ilan yayında ancak doğrulanmamış.</strong> Doğrulama kutusu işaretli olmayan ilanlar
              public sitede ziyaretçilere gösterilmez — yalnızca yönetim panelinde görünür. Doğrulamak için ilanı düzenleyip
              "Doğrulandı" kutusunu işaretleyin ve kaydedin.
            </div>
          </div>
        )}

        {error && (
          <div className="glass-card mb-5 flex items-center gap-2 border-red-500/40 p-4 text-sm text-red-300">
            <AlertTriangle className="h-4 w-4" /> {error}
          </div>
        )}

        {/* TABS */}
        <div className="mb-6 flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-slate-900/40 p-1">
          <TabBtn active={tab === 'diagnostic'} onClick={() => setTab('diagnostic')} icon={<Activity className="h-4 w-4" />}>
            Sistem Diagnostik
          </TabBtn>
          <TabBtn active={tab === 'listings'} onClick={() => setTab('listings')} icon={<Box className="h-4 w-4" />}>
            İlan Yönetimi
          </TabBtn>
          <TabBtn active={tab === 'drafts'} onClick={() => setTab('drafts')} icon={<FolderDown className="h-4 w-4" />}>
            Taslak İlanlar
            {draftCount > 0 && <span className="ml-1 rounded-full bg-amber-500/20 px-1.5 text-[10px] font-bold text-amber-300">{draftCount}</span>}
          </TabBtn>
          <TabBtn active={tab === 'import'} onClick={() => setTab('import')} icon={<Link2 className="h-4 w-4" />}>
            İçe Aktar
          </TabBtn>
          <TabBtn active={tab === 'settings'} onClick={() => setTab('settings')} icon={<SettingsIcon className="h-4 w-4" />}>
            Sistem Ayarları
          </TabBtn>
        </div>

        {tab === 'diagnostic' && (
          <DiagnosticTab
            listings={listings}
            healthData={healthData}
            loading={loading}
            settings={settings}
            onSelectEdit={(l) => { setTab('listings'); startEdit(l); }}
          />
        )}

        {tab === 'listings' && (
          <ListingsTab listings={listings.filter((l) => l.status !== 'draft')} loading={loading} onEdit={startEdit} onDelete={remove} />
        )}

        {tab === 'drafts' && (
          <DraftsTab
            listings={listings}
            loading={loading}
            onEdit={(l) => { setTab('listings'); startEdit(l); }}
            onPublish={publishDraft}
            onDelete={remove}
            onRefresh={load}
          />
        )}

        {tab === 'import' && (
          <ImportTab settings={settings} onImported={() => { load(); setTab('drafts'); }} />
        )}

        {tab === 'settings' && <SettingsTab />}
      </div>

      {editing && (
        <EditingDrawer
          value={editing}
          onChange={setEditing}
          onClose={() => { setEditing(null); setEditingId(null); }}
          onSave={save}
          saving={saving}
          isEdit={!!editingId}
          listingId={editingId ?? undefined}
        />
      )}
      <Footer />
    </div>
  );
}

function TabBtn({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
        active ? 'bg-amber-500/10 text-amber-400' : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

// =================== DIAGNOSTIC TAB ===================
function DiagnosticTab({
  listings,
  healthData,
  loading,
  settings,
  onSelectEdit,
}: {
  listings: Listing[];
  healthData: Array<{ listing: Listing; health: ReturnType<typeof computeListingHealth> }>;
  loading: boolean;
  settings: ReturnType<typeof useSiteSettings>['settings'];
  onSelectEdit: (l: Listing) => void;
}) {
  const hasGoogleKey = !!(settings?.google_maps_api_key ?? '').trim();
  const hasWhatsapp = !!(settings?.whatsapp_phone ?? '').trim();
  const testListing = listings[0] ?? null;
  const avg = healthData.length ? Math.round(healthData.reduce((a, h) => a + h.health.score, 0) / healthData.length) : 0;
  const lowHealth = healthData.filter((h) => h.health.score < 80);

  return (
    <div className="space-y-6">
      {/* System status cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SystemCard
          icon={<KeyRound className="h-5 w-5" />}
          label="Google Maps API"
          ok={hasGoogleKey}
          okText="Yapılandırılmış"
          warnText="Anahtar eksik — 3D binalar devre dışı"
        />
        <SystemCard
          icon={<MessageCircle className="h-5 w-5" />}
          label="WhatsApp Numarası"
          ok={hasWhatsapp}
          okText={settings?.whatsapp_phone ?? '—'}
          warnText="Numara eksik"
        />
        <SystemCard
          icon={<Phone className="h-5 w-5" />}
          label="Telefon Hattı"
          ok={!!(settings?.phone_tel ?? '').trim()}
          okText={settings?.phone_display ?? '—'}
          warnText="Telefon eksik"
        />
        <SystemCard
          icon={<HeartPulse className="h-5 w-5" />}
          label="Ort. İlan Sağlığı"
          ok={avg >= 80}
          okText={`%${avg}`}
          warnText={`%${avg} — düzeltme gerekli`}
        />
      </div>

      {!hasGoogleKey && (
        <div className="glass-card flex items-start gap-3 border-amber-500/40 p-4 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Google Maps API anahtarı eksik.</strong> Sistem Ayarları sekmesinden ekleyin. Anahtar olmadan Cesium
            yalnızca varsayılan dünya dokusunu gösterir; fotorealistik 3D binalar/ağaçlar görüntülenmez.
          </div>
        </div>
      )}

      {/* Health check list */}
      <div className="glass-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <HeartPulse className="h-4 w-4 text-amber-500" />
            İlan Sağlık Kontrolü
          </h2>
          <span className="text-xs text-slate-400">{healthData.length} ilan değerlendirildi</span>
        </div>
        {loading ? (
          <div className="grid place-items-center py-10 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : healthData.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">Henüz ilan yok.</p>
        ) : (
          <div className="space-y-2">
            {healthData.map(({ listing, health }) => {
              const tone = healthColor(health.score);
              const barColor = tone === 'emerald' ? 'bg-emerald-500' : tone === 'amber' ? 'bg-amber-500' : 'bg-red-500';
              const textColor = tone === 'emerald' ? 'text-emerald-400' : tone === 'amber' ? 'text-amber-400' : 'text-red-400';
              return (
                <div key={listing.id} className="rounded-xl border border-slate-800 bg-slate-800/30 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-white">{listing.title}</div>
                      <div className="text-xs text-slate-400">{listing.district} • Ada {listing.ada ?? '-'} / Parsel {listing.parsel ?? '-'}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="hidden w-32 sm:block">
                        <div className="h-2 overflow-hidden rounded-full bg-slate-700">
                          <div className={`h-full ${barColor}`} style={{ width: `${health.score}%` }} />
                        </div>
                      </div>
                      <span className={`text-sm font-bold ${textColor}`}>%{health.score}</span>
                      <button onClick={() => onSelectEdit(listing)} className="btn-ghost !px-3 !py-1.5 !text-xs">
                        <Pencil className="h-3 w-3" /> Düzelt
                      </button>
                    </div>
                  </div>
                  {(health.issues.length > 0 || health.warnings.length > 0) && (
                    <div className="mt-3 grid gap-1 text-xs sm:grid-cols-2">
                      {health.issues.map((i) => (
                        <div key={i} className="flex items-center gap-1.5 text-red-300">
                          <XCircle className="h-3 w-3" /> {i}
                        </div>
                      ))}
                      {health.warnings.map((w) => (
                        <div key={w} className="flex items-center gap-1.5 text-amber-300">
                          <AlertTriangle className="h-3 w-3" /> {w}
                        </div>
                      ))}
                    </div>
                  )}
                  {health.issues.length === 0 && health.warnings.length === 0 && (
                    <div className="mt-3 flex items-center gap-1.5 text-xs text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" /> Tüm alanlar tamam.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {lowHealth.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200">
            {lowHealth.length} ilan %80 altında sağlık skoruna sahip. Eksik alanları tamamlamak için "Düzelt" ile düzenleyin.
          </div>
        )}
      </div>

      {/* Mini 3D Test Viewer */}
      <div className="glass-card p-5">
        <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
          <Box className="h-4 w-4 text-amber-500" />
          3D Uçuş Test Görüntüleyicisi
        </h2>
        <p className="mb-4 text-xs text-slate-400">
          Yayımlamadan önce ilk ilanın 3D fly-to animasyonunu, parsel sınırını ve Google 3D Tiles katmanını test edin.
        </p>
        {!hasGoogleKey && (
          <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
            Google Maps API anahtarı eksik — 3D Tiles katmanı çalışmaz, yalnızca temel Cesium dokusu gösterilir.
            Test uçuşu yine de çalışabilir ancak fotorealistik binalar görünmez.
          </div>
        )}
        {!testListing && (
          <div className="mb-4 rounded-lg border border-slate-700 bg-slate-800/30 p-3 text-xs text-slate-400">
            Test için en az bir ilan gerekli. Henüz ilan yok.
          </div>
        )}
        {testListing && !hasValidCoordinates(testListing.latitude, testListing.longitude) && (
          <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
            Test ilanının koordinatları geçersiz — uçuş başlatılamaz. İlanı düzenleyip geçerli GPS koordinatı girin.
          </div>
        )}
        <MiniTestViewer listing={testListing} apiKey={settings?.google_maps_api_key ?? ''} height="380px" />
      </div>
    </div>
  );
}

function SystemCard({
  icon,
  label,
  ok,
  okText,
  warnText,
}: {
  icon: React.ReactNode;
  label: string;
  ok: boolean;
  okText: string;
  warnText: string;
}) {
  return (
    <div className={`rounded-xl border p-4 ${ok ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-amber-500/30 bg-amber-500/5'}`}>
      <div className="flex items-center justify-between">
        <span className={`grid h-9 w-9 place-items-center rounded-lg ${ok ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
          {icon}
        </span>
        {ok ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <AlertTriangle className="h-5 w-5 text-amber-400" />}
      </div>
      <div className="mt-3 text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-0.5 text-sm font-bold ${ok ? 'text-emerald-300' : 'text-amber-300'}`}>{ok ? okText : warnText}</div>
    </div>
  );
}

// =================== LISTINGS TAB ===================
function ListingsTab({ listings, loading, onEdit, onDelete }: { listings: Listing[]; loading: boolean; onEdit: (l: Listing) => void; onDelete: (id: string) => void }) {
  if (loading) return <div className="grid place-items-center py-20 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {listings.map((l) => {
        const health = computeListingHealth(l);
        const tone = healthColor(health.score);
        const textColor = tone === 'emerald' ? 'text-emerald-400' : tone === 'amber' ? 'text-amber-400' : 'text-red-400';
        return (
          <div key={l.id} className="glass-card flex flex-col p-4">
            {l.cover_image && <img src={l.cover_image} alt={l.title} className="mb-3 h-32 w-full rounded-lg object-cover" loading="lazy" />}
            {!l.cover_image && (!l.gallery_images || l.gallery_images.length === 0) && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Bu ilanın kapak fotoğrafı yok. Vitrin görseli "Görsel bekleniyor" yer tutucusu ile üretilecek.
              </div>
            )}
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-bold text-white">{l.title}</div>
              <span className={`shrink-0 text-xs font-bold ${textColor}`}>%{health.score}</span>
            </div>
            <div className="text-xs text-slate-400">{l.district} • Ada {l.ada ?? '-'} / Parsel {l.parsel ?? '-'}</div>
            <div className="mt-1 flex items-center gap-2 text-xs">
              {l.is_verified ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Doğrulanmış
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-300">
                  <AlertTriangle className="h-3 w-3" /> Doğrulanmamış
                </span>
              )}
            </div>
            <div className="mt-1 text-sm font-bold text-amber-400">{formatTRY(l.price)}</div>
            <div className="text-xs text-slate-500">{formatM2(l.area_m2)}</div>
            <div className="mt-3 flex gap-2">
              <button onClick={() => onEdit(l)} className="btn-ghost flex-1 !py-2 !text-xs">
                <Pencil className="h-3.5 w-3.5" /> Düzenle
              </button>
              <button onClick={() => onDelete(l.id)} className="btn-ghost !px-3 !py-2 !text-xs !border-red-500/40 hover:!border-red-500/70 hover:!text-red-400">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// =================== DRAFTS TAB ===================
function DraftsTab({
  listings,
  loading,
  onEdit,
  onPublish,
  onDelete,
  onRefresh,
}: {
  listings: Listing[];
  loading: boolean;
  onEdit: (l: Listing) => void;
  onPublish: (id: string) => void;
  onDelete: (id: string) => void;
  onRefresh: () => void;
}) {
  const drafts = listings.filter((l) => l.status === 'draft');
  if (loading) return <div className="grid place-items-center py-20 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (drafts.length === 0) {
    return (
      <div className="glass-card p-10 text-center">
        <FolderDown className="mx-auto h-10 w-10 text-amber-500/60" />
        <h3 className="mt-3 text-base font-bold text-white">Taslak ilan yok</h3>
        <p className="mt-1 text-sm text-slate-400">
          Google Drive'dan Instagram arşivi içe aktardığınızda, ayrıştırılan paylaşımlar buraya taslak olarak gelir. İnceleyip yayınlayabilirsiniz. CSV/Excel toplu aktarımlar da buraya düşer.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-400">{drafts.length} taslak ilan değerlendirme bekliyor.</p>
        <button onClick={onRefresh} className="btn-ghost !py-2 !text-xs"><RefreshIcon /> Yenile</button>
      </div>
      {drafts.map((l) => {
        const health = computeListingHealth(l);
        return (
          <div key={l.id} className="glass-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            {l.cover_image ? (
              <img src={l.cover_image} alt={l.title} className="h-24 w-full rounded-lg object-cover sm:w-32" loading="lazy" />
            ) : (
              <div className="grid h-24 w-full place-items-center rounded-lg border border-amber-500/30 bg-amber-500/5 text-amber-400/60 sm:w-32">
                <div className="flex flex-col items-center gap-1">
                  <Images className="h-6 w-6" />
                  <span className="text-[9px] font-semibold text-amber-400/80">Görsel yok</span>
                </div>
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-bold text-white">{l.title}</span>
                {l.import_source === 'instagram_archive' && (
                  <span className="shrink-0 rounded-full border border-fuchsia-500/40 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-300">Instagram</span>
                )}
              </div>
              <div className="text-xs text-slate-400">{l.district} • Ada {l.ada ?? '-'} / Parsel {l.parsel ?? '-'}</div>
              <div className="mt-1 flex flex-wrap gap-2 text-xs">
                <span className="text-amber-400">{formatTRY(l.price)}</span>
                <span className="text-slate-500">{formatM2(l.area_m2)}</span>
                <span className={health.score >= 80 ? 'text-emerald-400' : 'text-amber-400'}>Sağlık %{health.score}</span>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button onClick={() => onPublish(l.id)} className="btn-primary !py-2 !text-xs">
                <Send className="h-3.5 w-3.5" /> Yayınla
              </button>
              <button onClick={() => onEdit(l)} className="btn-ghost !px-3 !py-2 !text-xs">
                <Pencil className="h-3.5 w-3.5" /> Düzenle
              </button>
              <button onClick={() => onDelete(l.id)} className="btn-ghost !px-3 !py-2 !text-xs !border-red-500/40 hover:!border-red-500/70 hover:!text-red-400">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// =================== IMPORT TAB (consolidated) ===================
function ImportTab({
  settings,
  onImported,
}: {
  settings: ReturnType<typeof useSiteSettings>['settings'];
  onImported: () => void;
}) {
  return (
    <div className="space-y-5">
      <InstagramUrlSection onImported={onImported} />
      <AdvancedImportSection settings={settings} onImported={onImported} />
    </div>
  );
}

function InstagramUrlSection({ onImported }: { onImported: () => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<IgUrlImportPreview | null>(null);
  const [publishImmediately, setPublishImmediately] = useState(false);
  const canImport = url.trim().length > 0 && isValidInstagramUrl(url) && !busy;

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidInstagramUrl(url)) {
      setErr('Lütfen geçerli bir Instagram bağlantısı yapıştırın (instagram.com/reel/... veya /p/...).');
      return;
    }
    setBusy(true);
    setErr(null);
    setPreview(null);
    try {
      const result = await importInstagramUrl(url.trim(), publishImmediately);
      setPreview(result);
      if (result.ok) onImported();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    setUrl('');
    setPreview(null);
    setErr(null);
  };

  return (
    <div className="glass-card p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <Link2 className="h-5 w-5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-white">Instagram'dan İlan Aktar</h3>
          <p className="mt-1 text-sm text-slate-400">
            Bir <strong>Instagram Reels veya gönderi bağlantısını</strong> yapıştırın. Sistem gönderinin
            <strong> açıklama metnini</strong>, <strong>videosunu</strong> ve <strong>kapak görselini</strong> otomatik çekerek
            ilan taslağını oluşturur. Metindeki fiyat, m², ilçe gibi bilgiler ilgili alanlara işlenir.
          </p>
        </div>
      </div>

      <form onSubmit={handleImport} className="mt-5 space-y-4">
        <div>
          <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Instagram Gönderi / Reels Bağlantısı
          </label>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="url"
                className="input-field pl-10"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.instagram.com/reel/XXXXXXXX/ veya /p/XXXXXXXX/"
                disabled={busy}
                required
              />
            </div>
            <button type="submit" disabled={!canImport} className="btn-primary justify-center sm:w-auto">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              İçe Aktar
            </button>
          </div>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={publishImmediately}
            onChange={(e) => setPublishImmediately(e.target.checked)}
            className="h-4 w-4 rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500"
            disabled={busy}
          />
          <Rocket className="h-4 w-4 text-amber-500" />
          Hemen yayına al (işaretlenmezse taslak olarak kaydedilir)
        </label>
      </form>

      {err && (
        <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
          {err}
        </div>
      )}
      {busy && (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Instagram gönderisi ayrıştırılıyor, medya indiriliyor…
        </div>
      )}
      {preview && preview.ok && <InstagramPreviewCard preview={preview} onReset={handleReset} />}
    </div>
  );
}

function AdvancedImportSection({
  settings,
  onImported,
}: {
  settings: ReturnType<typeof useSiteSettings>['settings'];
  onImported: () => void;
}) {
  const [open, setOpen] = useState<'none' | 'drive' | 'sync'>('none');
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
        <button
          type="button"
          onClick={() => setOpen(open === 'sync' ? 'none' : 'sync')}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-200 hover:bg-slate-800/40"
        >
          <span className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-amber-500" />
            Otomatik Instagram Senkronizasyon
          </span>
          <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open === 'sync' ? 'rotate-180' : ''}`} />
        </button>
        {open === 'sync' && (
          <div className="border-t border-slate-800 p-4">
            <InstagramSyncPanel settings={settings} onImported={onImported} />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
        <button
          type="button"
          onClick={() => setOpen(open === 'drive' ? 'none' : 'drive')}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-200 hover:bg-slate-800/40"
        >
          <span className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-amber-500" />
            Google Drive'dan Toplu Aktarım
          </span>
          <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open === 'drive' ? 'rotate-180' : ''}`} />
        </button>
        {open === 'drive' && (
          <div className="border-t border-slate-800 p-4">
            <DriveImportPanel settings={settings} onImported={onImported} />
          </div>
        )}
      </div>
    </div>
  );
}

function DriveImportPanel({
  settings,
  onImported,
}: {
  settings: ReturnType<typeof useSiteSettings>['settings'];
  onImported: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ imported: number; attempted: number; errors: string[]; summary?: string; scanned?: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pickedName, setPickedName] = useState<string | null>(null);
  const oauthClientId = (settings?.google_oauth_client_id ?? '').trim();

  const handlePickAndImport = async () => {
    setBusy(true);
    setErr(null);
    setResult(null);
    try {
      const picked = await pickDriveArchive(oauthClientId);
      if (!picked) { setBusy(false); return; }
      setPickedName(picked.fileName);
      const res = await importInstagramArchive(picked);
      setResult({ imported: res.imported, attempted: res.attempted, errors: res.errors ?? [], summary: res.summary, scanned: res.scanned });
      if (res.imported > 0) onImported();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-400">
        Drive'ınızdaki bir <strong>klasörü veya ZIP dosyasını</strong> seçin: Instagram arşivi (HTML/JSON), CSV/Excel tabloları,
        metin dosyaları ve görseller otomatik taranır. Tüm kayıtlar taslak olarak eklenir.
      </p>
      {!oauthClientId && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
          Google OAuth İstemci Kimliği yapılandırılmamış. Sistem Ayarları sekmesinden ekleyin.
        </div>
      )}
      <button
        onClick={handlePickAndImport}
        disabled={busy || !oauthClientId}
        className="btn-primary w-full justify-center sm:w-auto"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderDown className="h-4 w-4" />}
        Google Drive'dan Arşiv Seç
      </button>
      {pickedName && !err && !result && (
        <p className="text-xs text-slate-400">Seçilen dosya: {pickedName} — ayrıştırılıyor…</p>
      )}
      {err && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">{err}</div>
      )}
      {result && (
        <div className="space-y-2">
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-200">
            <CheckCircle2 className="mr-1 inline h-4 w-4" />
            {result.summary ?? `${result.imported}/${result.attempted} ilan taslak olarak kaydedildi.`}
          </div>
          {result.errors.length > 0 && (
            <details className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200">
              <summary className="cursor-pointer font-semibold">{result.errors.length} uyarı/bilgi</summary>
              <ul className="mt-2 list-disc space-y-0.5 pl-4">
                {result.errors.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

function InstagramPreviewCard({ preview, onReset }: { preview: IgUrlImportPreview; onReset: () => void }) {
  const ex = preview.extracted;
  const hasVideo = (preview.gallery_videos?.length ?? 0) > 0 || !!preview.video_url;
  const hasImage = (preview.gallery_images?.length ?? 0) > 0 || !!preview.cover_image;
  return (
    <div className="mt-5 space-y-4">
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-200">
        <CheckCircle2 className="mr-1 inline h-4 w-4" />
        {preview.status === 'published'
          ? 'İlan başarıyla oluşturuldu ve yayına alındı. Site üzerinde anında görünecek.'
          : 'İlan taslak olarak kaydedildi. Taslak İlanlar sekmesinden inceleyip yayınlayabilirsiniz.'}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Medya önizleme */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <Play className="h-3.5 w-3.5 text-amber-500" /> Medya Önizleme
          </div>
          {hasVideo ? (
            <video
              src={preview.gallery_videos?.[0] ?? preview.video_url ?? undefined}
              poster={preview.gallery_images?.[0] ?? preview.cover_image ?? undefined}
              controls
              className="aspect-[9/16] w-full max-h-80 rounded-lg bg-black object-contain"
            />
          ) : hasImage ? (
            <img
              src={preview.gallery_images?.[0] ?? preview.cover_image ?? undefined}
              alt={preview.title}
              className="max-h-80 w-full rounded-lg object-cover"
            />
          ) : (
            <div className="grid h-40 place-items-center rounded-lg border border-slate-800 text-xs text-slate-500">
              <ImageIcon className="mb-1 h-6 w-6" /> Medya bulunamadı
            </div>
          )}
        </div>

        {/* Metin + çıkarılan alanlar */}
        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <Eye className="h-3.5 w-3.5 text-amber-500" /> Açıklama
            </div>
            <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
              {preview.caption ?? 'Açıklama bulunamadı.'}
            </p>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Otomatik Çıkarılan Alanlar
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <PreviewField label="Başlık" value={preview.title} />
              <PreviewField label="İlçe" value={ex.district || '—'} />
              <PreviewField label="Mahalle" value={ex.neighborhood || '—'} />
              <PreviewField label="Fiyat (₺)" value={ex.price > 0 ? ex.price.toLocaleString('tr-TR') : '—'} />
              <PreviewField label="Alan (m²)" value={ex.area_m2 > 0 ? String(ex.area_m2) : '—'} />
              <PreviewField label="Ada" value={ex.ada || '—'} />
              <PreviewField label="Parsel" value={ex.parsel || '—'} />
              <PreviewField label="İmar" value={ex.zoning_status || '—'} />
            </div>
          </div>
          {preview.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-[11px] text-amber-200">
              {preview.warnings.join(' ')}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button onClick={onReset} className="btn-ghost">
          Yeni Bağlantı
        </button>
      </div>
    </div>
  );
}

function PreviewField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 truncate text-slate-200" title={value}>{value}</div>
    </div>
  );
}

// =================== INSTAGRAM AUTO-SYNC PANEL ===================
function InstagramSyncPanel({
  settings,
  onImported,
}: {
  settings: ReturnType<typeof useSiteSettings>['settings'];
  onImported: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<{ summary: string; status: string; imported: number; scanned: number; errors: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [logs, setLogs] = useState<IgSyncRun[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [profileUrl, setProfileUrl] = useState('');
  const [autoPublish, setAutoPublish] = useState(false);
  const [intervalMin, setIntervalMin] = useState(60);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    if (settings) {
      setProfileUrl(settings.ig_sync_profile_url ?? '');
      setAutoPublish(settings.ig_sync_autopublish ?? false);
      setIntervalMin(settings.ig_sync_interval_min ?? 60);
    }
  }, [settings]);

  const loadLogs = async () => {
    setLogsLoading(true);
    const { data } = await supabase
      .from('ig_sync_log')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(15);
    setLogs((data as IgSyncRun[]) ?? []);
    setLogsLoading(false);
  };

  useEffect(() => { loadLogs(); }, []);

  const saveSettings = async () => {
    setSavingSettings(true);
    setErr(null);
    try {
      await updateSiteSettings({
        company_name: settings!.company_name,
        phone_display: settings!.phone_display,
        phone_tel: settings!.phone_tel,
        whatsapp_phone: settings!.whatsapp_phone,
        whatsapp_default_message: settings!.whatsapp_default_message,
        google_maps_api_key: settings!.google_maps_api_key,
        company_logo_url: settings!.company_logo_url,
        instagram_url: settings!.instagram_url,
        facebook_url: settings!.facebook_url,
        youtube_url: settings!.youtube_url,
        linkedin_url: settings!.linkedin_url,
        elevenlabs_api_key: settings!.elevenlabs_api_key,
        manus_api_key: settings!.manus_api_key,
        google_oauth_client_id: settings!.google_oauth_client_id,
        google_drive_api_key: settings!.google_drive_api_key,
        ig_sync_profile_url: profileUrl.trim() || null,
        ig_sync_autopublish: autoPublish,
        ig_sync_interval_min: Math.max(5, Math.min(1440, Number(intervalMin) || 60)),
        ig_sync_last_run: settings!.ig_sync_last_run,
      });
      setSettingsSaved(true);
      setTimeout(() => setSettingsSaved(false), 2500);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSync = async (force: boolean) => {
    if (!profileUrl.trim()) {
      setErr('Önce Instagram profil URL\'sini girip kaydedin.');
      return;
    }
    setBusy(true);
    setErr(null);
    setLastResult(null);
    try {
      const result = await runInstagramSync(force);
      setLastResult({
        summary: result.summary,
        status: result.status,
        imported: result.imported,
        scanned: result.scanned,
        errors: result.errors,
      });
      if (result.imported > 0) onImported();
      loadLogs();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const lastRun = settings?.ig_sync_last_run ?? null;
  const interval = settings?.ig_sync_interval_min ?? 60;
  const lastRunLabel = lastRun
    ? new Date(lastRun).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })
    : 'hiç çalışmadı';

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-400">
        Instagram profilindeki <strong>Reels ve gönderileri</strong> arka planda tarar, yeni eklenenleri otomatik ilana
        dönüştürür. Aynı gönderi iki kez içe aktarılmaz.
      </p>

      <div className="grid gap-2 sm:grid-cols-3">
        <StatusPill icon={<Clock className="h-4 w-4" />} label="Son Çalışma" value={lastRunLabel} tone="neutral" />
        <StatusPill icon={<RefreshCw className="h-4 w-4" />} label="Aralık" value={`${interval} dk`} tone="neutral" />
        <StatusPill icon={<Rocket className="h-4 w-4" />} label="Otomatik Yayın" value={settings?.ig_sync_autopublish ? 'Açık' : 'Kapalı'} tone={settings?.ig_sync_autopublish ? 'success' : 'neutral'} />
      </div>

      {!profileUrl.trim() && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
          Instagram profil URL'si yapılandırılmamış. Aşağıdaki kutuya girip kaydedin.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button onClick={() => handleSync(true)} disabled={busy || !profileUrl.trim()} className="btn-primary">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Şimdi Senkronize Et
        </button>
        {profileUrl.trim() && (
          <a href={profileUrl.trim()} target="_blank" rel="noreferrer" className="btn-ghost">
            <ExternalLink className="h-4 w-4" /> Profili Aç
          </a>
        )}
      </div>

      {err && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5" /> {err}
        </div>
      )}

      {lastResult && (
        <div className={`rounded-lg border p-3 text-xs ${lastResult.status === 'success' ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200' : 'border-amber-500/30 bg-amber-500/5 text-amber-200'}`}>
          <div className="flex items-center gap-1.5 font-semibold">
            {lastResult.status === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
            {lastResult.summary}
          </div>
        </div>
      )}

      {/* Senkron ayarları */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
        <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-400">
          <SettingsIcon className="h-3.5 w-3.5 text-amber-500" /> Senkron Ayarları
        </h4>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Instagram Profil URL'si</label>
            <input
              type="url"
              className="input-field mt-1"
              value={profileUrl}
              onChange={(e) => setProfileUrl(e.target.value)}
              placeholder="https://www.instagram.com/kullanici/"
              disabled={savingSettings}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Senkron Aralığı (dk)</label>
              <input type="number" min={5} max={1440} className="input-field mt-1" value={intervalMin} onChange={(e) => setIntervalMin(Number(e.target.value))} disabled={savingSettings} />
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-sm text-slate-200">
              <input type="checkbox" checked={autoPublish} onChange={(e) => setAutoPublish(e.target.checked)} className="h-4 w-4 rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500" disabled={savingSettings} />
              Otomatik yayına al
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={saveSettings} disabled={savingSettings} className="btn-primary !py-2 !text-xs">
              {savingSettings ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Ayarları Kaydet
            </button>
            {settingsSaved && <span className="flex items-center gap-1.5 text-xs text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Kaydedildi</span>}
          </div>
        </div>
      </div>

      {/* Çalışma geçmişi */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-400">
            <Clock className="h-3.5 w-3.5 text-amber-500" /> Senkron Geçmişi
          </h4>
          <button onClick={loadLogs} className="btn-ghost !py-1 !text-xs">
            <RefreshCw className="h-3 w-3" /> Yenile
          </button>
        </div>
        {logsLoading ? (
          <div className="grid place-items-center py-8 text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : logs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">Henüz senkronizasyon çalışmamış.</p>
        ) : (
          <div className="space-y-2">
            {logs.map((log) => <SyncLogRow key={log.id} log={log} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function StatusPill({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone: 'success' | 'neutral' }) {
  const toneCls = tone === 'success'
    ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200'
    : 'border-slate-800 bg-slate-900/40 text-slate-200';
  return (
    <div className={`rounded-xl border p-3 ${toneCls}`}>
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-400">
        {icon} {label}
      </div>
      <div className="mt-1 truncate text-sm font-semibold" title={value}>{value}</div>
    </div>
  );
}

function SyncLogRow({ log }: { log: IgSyncRun }) {
  const toneCls = log.status === 'success'
    ? 'border-emerald-500/30 bg-emerald-500/5'
    : log.status === 'error'
    ? 'border-red-500/30 bg-red-500/5'
    : 'border-amber-500/30 bg-amber-500/5';
  const icon = log.status === 'success' ? <CheckCircle2 className="h-4 w-4 text-emerald-400" />
    : log.status === 'error' ? <XCircle className="h-4 w-4 text-red-400" />
    : <Loader2 className="h-4 w-4 animate-spin text-amber-400" />;
  const started = new Date(log.started_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
  return (
    <div className={`rounded-xl border p-3 ${toneCls}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
            {icon} {started}
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-300">{log.summary ?? 'Özet yok'}</p>
        </div>
        <div className="flex shrink-0 gap-2 text-[11px] text-slate-400">
          <span>{log.scanned} taranan</span>
          <span className="text-emerald-400">{log.imported} yeni</span>
          {log.published > 0 && <span className="text-amber-400">{log.published} yayın</span>}
        </div>
      </div>
      {log.new_post_urls?.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">{log.new_post_urls.length} yeni gönderi</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-500">
            {log.new_post_urls.slice(0, 10).map((u, i) => (
              <li key={i}><a href={u} target="_blank" rel="noreferrer" className="text-amber-400/80 hover:text-amber-300">{u}</a></li>
            ))}
          </ul>
        </details>
      )}
      {log.errors?.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] text-amber-300/80 hover:text-amber-200">{log.errors.length} uyarı/hata</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-amber-200/60">
            {log.errors.slice(0, 8).map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" />
    </svg>
  );
}

// =================== SETTINGS TAB ===================
function SettingsTab() {
  const { settings, loading } = useSiteSettings();
  const [form, setForm] = useState<SiteSettingsInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    if (settings && !form) {
      const { id: _id, updated_at: _u, ...rest } = settings;
      void _id; void _u;
      setForm(rest);
    }
  }, [settings, form]);

  const set = <K extends keyof SiteSettingsInput>(k: K, v: SiteSettingsInput[K]) =>
    setForm((f) => (f ? { ...f, [k]: v } : f));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setErr(null);
    setSaved(false);
    try {
      await updateSiteSettings(form);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setSaving(false);
  };

  if (loading || !form) return <div className="grid place-items-center py-20 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-2">
      {/* Company info */}
      <div className="glass-card p-6">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
          <SettingsIcon className="h-4 w-4 text-amber-500" /> Şirket Bilgileri
        </h3>
        <div className="space-y-3">
          <FieldText label="Şirket Adı" value={form.company_name} onChange={(v) => set('company_name', v)} />
          <FieldText label="Logo URL (opsiyonel)" value={form.company_logo_url ?? ''} onChange={(v) => set('company_logo_url', v)} />
          <div className="grid grid-cols-2 gap-3">
            <FieldText label="Telefon (görünüm)" value={form.phone_display} onChange={(v) => set('phone_display', v)} />
            <FieldText label="Telefon (tel:)" value={form.phone_tel} onChange={(v) => set('phone_tel', v)} />
          </div>
          <FieldText label="WhatsApp Numarası (uluslararası, + olmadan)" value={form.whatsapp_phone} onChange={(v) => set('whatsapp_phone', v)} />
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">WhatsApp Varsayılan Mesaj</label>
            <textarea className="input-field mt-1 min-h-[70px]" value={form.whatsapp_default_message} onChange={(e) => set('whatsapp_default_message', e.target.value)} />
          </div>
        </div>
      </div>

      {/* Integrations + social */}
      <div className="space-y-5">
        <div className="glass-card p-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
            <Globe className="h-4 w-4 text-amber-500" /> Entegrasyonlar
          </h3>
          <div>
            <label className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <KeyRound className="h-3.5 w-3.5 text-amber-500" /> Google Maps API Anahtarı
            </label>
            <input
              type="password"
              className="input-field mt-1"
              value={form.google_maps_api_key ?? ''}
              onChange={(e) => set('google_maps_api_key', e.target.value)}
              placeholder="AIza..."
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Maps Tiles API etkin olmalı. Anahtar girildiğinde fotorealistik 3D binalar gösterilir; yoksa temiz OSM 3D küre kullanılır.
            </p>
          </div>

          <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/40">
            <button
              type="button"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-200 hover:bg-slate-800/40"
            >
              <span className="flex items-center gap-2">
                <SettingsIcon className="h-4 w-4 text-amber-500" />
                Gelişmiş API Anahtarları
              </span>
              <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
            </button>
            {advancedOpen && (
              <div className="space-y-4 border-t border-slate-800 p-4">
                <div>
                  <label className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    <Cloud className="h-3.5 w-3.5 text-amber-500" /> Google OAuth İstemci Kimliği (Drive)
                  </label>
                  <input
                    type="text"
                    className="input-field mt-1"
                    value={form.google_oauth_client_id ?? ''}
                    onChange={(e) => set('google_oauth_client_id', e.target.value)}
                    placeholder="xxxxx.apps.googleusercontent.com"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Drive'dan toplu aktarım için. Google Cloud Console'da Drive API etkin olmalı.
                  </p>
                </div>
                <div>
                  <label className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    <SparklesIcon className="h-3.5 w-3.5 text-amber-500" /> Manus AI API Anahtarı
                  </label>
                  <input
                    type="password"
                    className="input-field mt-1"
                    value={form.manus_api_key ?? ''}
                    onChange={(e) => set('manus_api_key', e.target.value)}
                    placeholder="sk-manus-..."
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Seslendirme metni ve açıklama zenginleştirme için. open.manus.ai adresinden alın.
                  </p>
                </div>
                <div>
                  <label className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    <Volume2 className="h-3.5 w-3.5 text-amber-500" /> ElevenLabs API Anahtarı
                  </label>
                  <input
                    type="password"
                    className="input-field mt-1"
                    value={form.elevenlabs_api_key ?? ''}
                    onChange={(e) => set('elevenlabs_api_key', e.target.value)}
                    placeholder="sk-..."
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Profesyonel seslendirme (TTS) için. elevenlabs.io adresinden alın.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="glass-card p-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
            <Instagram className="h-4 w-4 text-amber-500" /> Sosyal Medya
          </h3>
          <div className="space-y-3">
            <SocialField icon={<Instagram className="h-4 w-4" />} label="Instagram" value={form.instagram_url ?? ''} onChange={(v) => set('instagram_url', v)} />
            <SocialField icon={<Facebook className="h-4 w-4" />} label="Facebook" value={form.facebook_url ?? ''} onChange={(v) => set('facebook_url', v)} />
            <SocialField icon={<Youtube className="h-4 w-4" />} label="YouTube" value={form.youtube_url ?? ''} onChange={(v) => set('youtube_url', v)} />
            <SocialField icon={<Linkedin className="h-4 w-4" />} label="LinkedIn" value={form.linkedin_url ?? ''} onChange={(v) => set('linkedin_url', v)} />
          </div>
        </div>
      </div>

      <div className="lg:col-span-2 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Ayarları Kaydet
        </button>
        {saved && <span className="flex items-center gap-1.5 text-sm text-emerald-400"><CheckCircle2 className="h-4 w-4" /> Kaydedildi</span>}
        {err && <span className="flex items-center gap-1.5 text-sm text-red-400"><AlertTriangle className="h-4 w-4" /> {err}</span>}
      </div>
    </form>
  );
}

function SocialField({ icon, label, value, onChange }: { icon: React.ReactNode; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-slate-700 text-slate-300">{icon}</span>
      <input className="input-field" value={value} onChange={(e) => onChange(e.target.value)} placeholder={`https://${label.toLowerCase()}.com/...`} />
    </div>
  );
}

// =================== EDITING DRAWER ===================
function EditingDrawer({ value, onChange, onClose, onSave, saving, isEdit, listingId }: { value: ListingInput; onChange: (v: ListingInput) => void; onClose: () => void; onSave: (e: React.FormEvent) => void; saving: boolean; isEdit: boolean; listingId?: string }) {
  const set = <K extends keyof ListingInput>(k: K, v: ListingInput[K]) => onChange({ ...value, [k]: v });
  const toggleInfra = (k: InfraKey, checked: boolean) => {
    const next: InfraFlags = { ...(value.infrastructure ?? {}) };
    if (checked) next[k] = true;
    else delete next[k];
    onChange({ ...value, infrastructure: next });
  };
  const [voiceProfile, setVoiceProfile] = useState<VoiceProfileKey>('corporate_male');
  const [voiceScript, setVoiceScript] = useState('');
  const [generatingVoice, setGeneratingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [enrichingDescription, setEnrichingDescription] = useState(false);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [parseStatus, setParseStatus] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  const manusPayload = (): ManusListingPayload => ({
    title: value.title,
    district: value.district,
    neighborhood: value.neighborhood,
    price: value.price,
    area_m2: value.area_m2,
    ada: value.ada ?? null,
    parsel: value.parsel ?? null,
    zoning_status: value.zoning_status ?? null,
    description: value.description ?? null,
    infrastructure: value.infrastructure ?? null,
    estimated_roi_percentage: value.estimated_roi_percentage ?? null,
  });

  const handleManusScript = async () => {
    setGeneratingScript(true);
    setVoiceError(null);
    try {
      const script = await generateManusVoiceoverScript(manusPayload());
      setVoiceScript(script);
    } catch (e) {
      setVoiceError(e instanceof Error ? e.message : String(e));
    } finally {
      setGeneratingScript(false);
    }
  };

  const handleEnrichDescription = async () => {
    setEnrichingDescription(true);
    setEnrichError(null);
    try {
      const enriched = await enrichDescriptionWithManus(manusPayload());
      onChange({ ...value, description: enriched });
      setParseStatus('İlan açıklaması Manus AI ile zenginleştirildi.');
      setTimeout(() => setParseStatus(null), 4000);
    } catch (e) {
      setEnrichError(e instanceof Error ? e.message : String(e));
    } finally {
      setEnrichingDescription(false);
    }
  };

  const handleAutoLocate = async () => {
    setLocationError(null);
    setLocationStatus(null);
    setLocating(true);
    try {
      const result = await lookupParcelCoordinates(value.district, value.ada ?? '', value.parsel ?? '');
      onChange({ ...value, latitude: result.latitude, longitude: result.longitude });
      setLocationStatus(result.message);
    } catch (e) {
      setLocationError(e instanceof Error ? e.message : String(e));
    } finally {
      setLocating(false);
    }
  };

  const handleAutoFill = () => {
    const raw = value.description ?? '';
    if (!raw.trim()) {
      setParseStatus('Açıklama alanı boş — önce metni yapıştırın.');
      return;
    }
    const parsed = parseDescription(raw);
    const next: ListingInput = { ...value };
    let filled = 0;
    if (parsed.area_m2) { next.area_m2 = parsed.area_m2; filled++; }
    if (parsed.price) { next.price = parsed.price; filled++; }
    if (parsed.ada) { next.ada = parsed.ada; filled++; }
    if (parsed.parsel) { next.parsel = parsed.parsel; filled++; }
    if (parsed.kaks_emsal) { next.kaks_emsal = parsed.kaks_emsal; filled++; }
    if (parsed.taks) { next.taks = parsed.taks; filled++; }
    if (parsed.gabari) { next.gabari = parsed.gabari; filled++; }
    if (parsed.zoning_status) { next.zoning_status = parsed.zoning_status; filled++; }
    if (parsed.district) { next.district = parsed.district; filled++; }
    if (parsed.neighborhood) { next.neighborhood = parsed.neighborhood; filled++; }
    if (parsed.title && !value.title.trim()) { next.title = parsed.title; filled++; }
    if (parsed.infrastructure) {
      const merged: InfraFlags = { ...(value.infrastructure ?? {}) };
      for (const k of INFRA_OPTIONS) {
        if (parsed.infrastructure[k]) merged[k] = true;
      }
      next.infrastructure = merged;
      filled += Object.keys(parsed.infrastructure).length;
    }
    onChange(next);
    setParseStatus(filled > 0 ? `${filled} alan açıklamadan otomatik dolduruldu.` : 'Açıklamadan tanımlanabilir alan bulunamadı.');
    setTimeout(() => setParseStatus(null), 4000);
  };

  const handleGenerateVoice = async () => {
    if (!listingId) {
      setVoiceError('Seslendirme oluşturmak için önce ilanı kaydedin.');
      return;
    }
    setGeneratingVoice(true);
    setVoiceError(null);
    try {
      const { audioUrl } = await generateAndUploadVoiceover(voiceScript, voiceProfile, listingId);
      onChange({ ...value, audio_narration_url: audioUrl });
    } catch (e) {
      setVoiceError(e instanceof Error ? e.message : String(e));
    } finally {
      setGeneratingVoice(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={onSave} onClick={(e) => e.stopPropagation()} className="scrollbar-thin h-full w-full max-w-xl overflow-y-auto border-l border-slate-800 bg-slate-950 p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">{isEdit ? 'İlanı Düzenle' : 'Yeni İlan Ekle'}</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-4">
          <FieldText label="Başlık" value={value.title} onChange={(v) => set('title', v)} required />
          <div className="grid grid-cols-2 gap-3">
            <FieldSelect label="İlçe" value={value.district} onChange={(v) => set('district', v)} options={[...DISTRICTS]} required />
            <FieldText label="Mahalle" value={value.neighborhood} onChange={(v) => set('neighborhood', v)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FieldNumber label="Fiyat (₺)" value={value.price} onChange={(v) => set('price', v)} required />
            <FieldNumber label="Alan (m²)" value={value.area_m2} onChange={(v) => set('area_m2', v)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FieldText label="Ada" value={value.ada ?? ''} onChange={(v) => set('ada', v)} />
            <FieldText label="Parsel" value={value.parsel ?? ''} onChange={(v) => set('parsel', v)} />
          </div>
          <FieldSelect label="İmar Durumu" value={value.zoning_status ?? ''} onChange={(v) => set('zoning_status', v)} options={[...ZONING_TYPES]} allowEmpty />
          <div className="grid grid-cols-3 gap-3">
            <FieldNumber label="KAKS/Emsal" value={value.kaks_emsal ?? 0} onChange={(v) => set('kaks_emsal', v)} step={0.01} />
            <FieldNumber label="TAKS" value={value.taks ?? 0} onChange={(v) => set('taks', v)} step={0.01} />
            <FieldText label="Gabari" value={value.gabari ?? ''} onChange={(v) => set('gabari', v)} />
          </div>
          {/* Koordinat + otomatik konum bulma */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-amber-500" />
                Koordinat (Enlem / Boylam)
              </div>
              <button
                type="button"
                disabled={locating}
                onClick={handleAutoLocate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 transition-colors hover:border-amber-500/70 hover:text-amber-200 disabled:opacity-50"
              >
                {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                Konumu Otomatik Bul
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FieldNumber label="Latitude" value={value.latitude} onChange={(v) => set('latitude', v)} step={0.0001} required />
              <FieldNumber label="Longitude" value={value.longitude} onChange={(v) => set('longitude', v)} step={0.0001} required />
            </div>
            {locationStatus && (
              <div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] text-emerald-200">{locationStatus}</div>
            )}
            {locationError && (
              <div className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">{locationError}</div>
            )}
            <p className="mt-1.5 text-[11px] text-slate-500">
              “Konumu Otomatik Bul” ilçe, ada ve parsel bilgisinden parselin yaklaşık konumunu hesaplar. Tam parseli görmek için koordinatı manuel düzeltebilirsiniz.
            </p>
          </div>
          {/* Parsel sınırı (KML/GeoJSON import) */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <Hexagon className="h-3.5 w-3.5 text-amber-500" />
              Parsel Sınırı (Kadastro Geometrisi)
            </div>
            <ParcelGeometrySection value={value} set={set} />
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <Images className="h-3.5 w-3.5 text-amber-500" />
              Medya (Görsel & Video)
            </div>
            <MediaUploader
              listingId={listingId ?? null}
              coverImage={value.cover_image ?? null}
              galleryImages={(value.gallery_images ?? []) as string[]}
              galleryVideos={(value.gallery_videos ?? []) as string[]}
              listingData={coverDataFromListing(value)}
              onChange={(next) =>
                onChange({
                  ...value,
                  cover_image: next.cover_image,
                  gallery_images: next.gallery_images,
                  gallery_videos: next.gallery_videos,
                })
              }
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Açıklama</label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={handleAutoFill}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 transition-colors hover:border-amber-500/70 hover:text-amber-200"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  Metinden Otomatik Doldur
                </button>
                <button
                  type="button"
                  disabled={enrichingDescription}
                  onClick={handleEnrichDescription}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 transition-colors hover:border-amber-500/70 hover:text-amber-200 disabled:opacity-50"
                >
                  {enrichingDescription ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SparklesIcon className="h-3.5 w-3.5" />}
                  Manus AI ile Metni Geliştir
                </button>
              </div>
            </div>
            <textarea className="input-field mt-1 min-h-[100px]" value={value.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="İlan metnini buraya yapıştırın; buton m², fiyat, ada/parsel, imar ve altyapı bilgilerini otomatik doldurur." />
            {parseStatus && (
              <div className="mt-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 px-2.5 py-1.5 text-[11px] text-amber-200">{parseStatus}</div>
            )}
            {enrichError && <div className="mt-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">{enrichError}</div>}
          </div>
          <FieldNumber label="Tahmini ROI (%)" value={value.estimated_roi_percentage ?? 0} onChange={(v) => set('estimated_roi_percentage', v)} step={0.1} />
          {/* Audio narration section */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <Volume2 className="h-3.5 w-3.5 text-amber-500" />
              Profesyonel Seslendirme (Manus AI)
            </div>
            <div className="space-y-3">
              {(value.audio_narration_url ?? '').trim() !== '' && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                  <div className="mb-1.5 text-[10px] uppercase tracking-wide text-emerald-400">Mevcut seslendirme hazır</div>
                  <audio controls src={value.audio_narration_url as string} className="w-full" style={{ height: 36 }} />
                </div>
              )}
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Ses Profili</label>
                <select
                  className="input-field mt-1"
                  value={voiceProfile}
                  onChange={(e) => setVoiceProfile(e.target.value as VoiceProfileKey)}
                >
                  {VOICE_PROFILES.map((p) => (
                    <option key={p.key} value={p.key}>{p.label} — {p.description}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Seslendirme Metni</label>
                <textarea
                  className="input-field mt-1 min-h-[90px]"
                  value={voiceScript}
                  onChange={(e) => setVoiceScript(e.target.value)}
                  placeholder="Seslendirilecek metni yazın veya otomatik oluşturun..."
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={generatingScript}
                    onClick={handleManusScript}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:border-amber-500/70 hover:text-amber-200 disabled:opacity-50"
                  >
                    {generatingScript ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SparklesIcon className="h-3.5 w-3.5" />}
                    Manus AI ile Seslendir
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceScript(generateTtsNarration(value))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/40 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
                  >
                    <SparklesIcon className="h-3.5 w-3.5" />
                    Otomatik Metin
                  </button>
                  <button
                    type="button"
                    disabled={generatingVoice || !voiceScript.trim()}
                    onClick={handleGenerateVoice}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:border-amber-500/70 hover:text-amber-200 disabled:opacity-50"
                  >
                    {generatingVoice ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
                    {(value.audio_narration_url ?? '').trim() !== '' ? 'Yeniden Üret' : 'Seslendirme Oluştur'}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  "Manus AI ile Seslendir" ilan verilerinden profesyonel tanıtım metni yazar; ardından "Seslendirme Oluştur" bu metni MP3'e dönüştürür. Fiyat ve sayılar otomatik olarak Türkçe okunuşa çevrilir.
                </p>
                {voiceError && <div className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-300">{voiceError}</div>}
              </div>
            </div>
          </div>
          <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <label className="flex items-start gap-2 text-sm text-slate-200">
              <input type="checkbox" checked={!!value.is_verified} onChange={(e) => set('is_verified', e.target.checked)} className="mt-0.5 accent-amber-500" />
              <span><strong>Verileri doğruladım</strong><span className="mt-0.5 block text-xs text-slate-400">Yalnızca resmi kaynaktan kontrol edilen bilgiler için işaretleyin. İşaretlenmeyen ilan ziyaretçilere gösterilmez.</span></span>
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={!!value.is_featured} onChange={(e) => set('is_featured', e.target.checked)} className="accent-amber-500" />
              Öne çıkan ilan olarak göster
            </label>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Altyapı (işaretli olanlar ilan sayfasında rozet olarak yayınlanır)</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {INFRA_OPTIONS.map((key) => {
                const checked = !!value.infrastructure?.[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleInfra(key, !checked)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      checked
                        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
                        : 'border-slate-700 bg-slate-800/40 text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    <span
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${
                        checked ? 'border-emerald-400 bg-emerald-500 text-slate-950' : 'border-slate-500'
                      }`}
                    >
                      {checked && <CheckCircle2 className="h-3 w-3" />}
                    </span>
                    {INFRA_LABELS[key]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <button type="submit" disabled={saving} className="btn-primary flex-1">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Kaydet
            </button>
            <button type="button" onClick={onClose} className="btn-ghost">İptal</button>
          </div>
        </div>
      </form>
    </div>
  );
}

function ParcelGeometrySection({ value, set }: { value: ListingInput; set: <K extends keyof ListingInput>(k: K, v: ListingInput[K]) => void }) {
  const [geoText, setGeoText] = useState('');
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const hasGeometry = !!value.parcel_geometry && !!value.parcel_geometry_verified;
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleImport = () => {
    if (!geoText.trim()) {
      setImportMsg({ ok: false, text: 'Önce KML/GeoJSON içeriğini yapıştırın veya dosya yükleyin.' });
      return;
    }
    const result = parseParcelGeometry(geoText);
    if (result.geometry) {
      set('parcel_geometry', result.geometry);
      set('parcel_geometry_source', result.source);
      set('parcel_geometry_verified', true);
      setImportMsg({ ok: true, text: `Parsel sınırı yüklendi (${result.source}). Kaydedince 3D haritada görünecek.` });
      setGeoText('');
    } else {
      setImportMsg({ ok: false, text: result.error ?? 'Ayrıştırma başarısız.' });
    }
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setGeoText(text);
      const result = parseParcelGeometry(text);
      if (result.geometry) {
        set('parcel_geometry', result.geometry);
        set('parcel_geometry_source', result.source);
        set('parcel_geometry_verified', true);
        setImportMsg({ ok: true, text: `${file.name} yüklendi (${result.source}). Kaydedince 3D haritada görünecek.` });
      } else {
        setImportMsg({ ok: false, text: result.error ?? 'Dosya ayrıştırılamadı.' });
      }
    };
    reader.onerror = () => setImportMsg({ ok: false, text: 'Dosya okunamadı.' });
    reader.readAsText(file);
  };

  const handleClear = () => {
    set('parcel_geometry', null);
    set('parcel_geometry_source', null);
    set('parcel_geometry_verified', false);
    setImportMsg({ ok: true, text: 'Parsel sınırı silindi. Kaydedince uygulanır.' });
  };

  return (
    <div className="space-y-3">
      {hasGeometry ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-emerald-200">
              <CheckCircle2 className="mr-1.5 inline h-3.5 w-3.5" />
              Doğrulanmış parsel sınırı yüklü ({value.parcel_geometry_source ?? 'kml'})
            </div>
            <button type="button" onClick={handleClear} className="text-xs text-red-300 hover:text-red-200">Sil</button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-[11px] text-amber-200">
          Parsel sınırı yüklenmedi. 3D haritada sadece nokta görünecek. TAKBİS/KML dosyası yüklemek için aşağıyı kullanın.
        </div>
      )}
      <div>
        <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">KML / GeoJSON Dosyası</label>
        <div className="mt-1 flex gap-2">
          <input ref={fileRef} type="file" accept=".kml,.geojson,.json,.xml" onChange={handleFile} className="hidden" />
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:border-amber-500/70">
            <Upload className="h-3.5 w-3.5" /> Dosya Seç (.kml / .geojson)
          </button>
        </div>
      </div>
      <div>
        <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Veya KML/GeoJSON Yapıştır</label>
        <textarea className="input-field mt-1 min-h-[80px] font-mono text-[11px]" value={geoText} onChange={(e) => setGeoText(e.target.value)} placeholder='<kml>...</kml> veya {"type":"Polygon",...}' />
        <div className="mt-1.5 flex gap-2">
          <button type="button" onClick={handleImport} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:border-amber-500/70">
            <Hexagon className="h-3.5 w-3.5" /> Parsel Sınırını Yükle
          </button>
        </div>
      </div>
      {importMsg && (
        <div className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${importMsg.ok ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200' : 'border-red-500/40 bg-red-500/10 text-red-300'}`}>
          {importMsg.text}
        </div>
      )}
    </div>
  );
}

function FieldText({ label, value, onChange, required }: { label: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <div>
      <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</label>
      <input className="input-field mt-1" value={value} onChange={(e) => onChange(e.target.value)} required={required} />
    </div>
  );
}
function FieldNumber({ label, value, onChange, required, step }: { label: string; value: number; onChange: (v: number) => void; required?: boolean; step?: number }) {
  return (
    <div>
      <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</label>
      <input type="number" step={step ?? 1} className="input-field mt-1" value={Number.isNaN(value) ? '' : value} onChange={(e) => onChange(Number(e.target.value))} required={required} />
    </div>
  );
}
function FieldSelect({ label, value, onChange, options, required, allowEmpty }: { label: string; value: string; onChange: (v: string) => void; options: string[]; required?: boolean; allowEmpty?: boolean }) {
  return (
    <div>
      <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</label>
      <select className="input-field mt-1" value={value} onChange={(e) => onChange(e.target.value)} required={required}>
        {allowEmpty && <option value="">— Seçiniz —</option>}
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

function emptyListing(): ListingInput {
  return {
    title: '',
    district: 'Karasu',
    neighborhood: '',
    price: 0,
    area_m2: 0,
    ada: '',
    parsel: '',
    zoning_status: 'Konut Alanı',
    kaks_emsal: 0,
    taks: 0,
    gabari: '',
    latitude: 41.07,
    longitude: 30.69,
    cover_image: '',
    gallery_images: [],
    gallery_videos: [],
    is_featured: true,
    description: '',
    estimated_roi_percentage: 0,
    health_score: null,
    audio_narration_url: '',
    tts_narration_text: '',
    infrastructure: {},
    status: 'draft',
    is_verified: false,
    parcel_geometry: null,
    parcel_geometry_source: null,
    parcel_geometry_verified: false,
    import_source: 'manual',
    import_raw_post_id: null,
  };
}

function normalizeListing(input: ListingInput): Omit<ListingInput, 'id' | 'created_at'> & { gallery_images: string[]; gallery_videos: string[] } {
  const infra = input.infrastructure ?? {};
  const cleanInfra: InfraFlags = {};
  for (const k of INFRA_OPTIONS) {
    if (infra[k]) cleanInfra[k] = true;
  }
  return {
    ...input,
    gallery_images: Array.isArray(input.gallery_images) ? input.gallery_images : [],
    gallery_videos: Array.isArray(input.gallery_videos) ? input.gallery_videos : [],
    infrastructure: cleanInfra,
  };
}
