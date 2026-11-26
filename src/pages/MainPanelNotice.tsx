import { ExternalLink, MessageCircle, ShieldCheck } from 'lucide-react';
import Header from '@/components/Header';
import { navigate } from '@/lib/router';
import { BRAND_NAME } from '@/lib/brand';

export const MAIN_PANEL_URL = 'https://yavuzyigitgayrimenkul.com/panel';
const CEMRE_PANEL_URL = 'https://cemre-kontro-znpvtq73.manus.space/';

// Listings on this site are mirrored from the main site, so they are managed
// in the main site's panel. This page just points there.
export default function MainPanelNotice() {
  return (
    <div className="min-h-screen">
      <Header route={{ name: 'admin' }} />
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="glass-card p-6">
          <div className="mb-3 flex items-center gap-2 text-amber-400">
            <ShieldCheck className="h-5 w-5" />
            <h1 className="text-lg font-bold text-white">İlan yönetimi tek panelde</h1>
          </div>
          <p className="text-sm leading-relaxed text-slate-300">
            {BRAND_NAME} ilanları ana panelden yönetilir. Orada yayına aldığınız ilan bu sitede de
            otomatik olarak görünür; kaldırdığınız ilan buradan da kalkar.
          </p>
          <a href={MAIN_PANEL_URL} className="btn-primary mt-5 w-full">
            Yönetim paneline git <ExternalLink className="h-4 w-4" />
          </a>
          <a href={CEMRE_PANEL_URL} target="_blank" rel="noreferrer" className="btn-ghost mt-3 w-full">
            <MessageCircle className="h-4 w-4" /> Cemre Operasyon <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button onClick={() => navigate({ name: 'home' })} className="mt-3 w-full text-center text-xs text-slate-500 hover:text-amber-400">
            ← Anasayfaya dön
          </button>
        </div>
      </div>
    </div>
  );
}
