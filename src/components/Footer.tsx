import { Phone, MessageCircle, MapPin, Mail, ShieldCheck, Instagram, Facebook, Youtube, Linkedin, User } from 'lucide-react';
import { navigate } from '@/lib/router';
import { useSiteSettings } from '@/lib/siteSettings';

export default function Footer() {
  const { settings } = useSiteSettings();
  const socials = [
    { url: settings.instagram_url, Icon: Instagram, label: 'Instagram' },
    { url: settings.facebook_url, Icon: Facebook, label: 'Facebook' },
    { url: settings.youtube_url, Icon: Youtube, label: 'YouTube' },
    { url: settings.linkedin_url, Icon: Linkedin, label: 'LinkedIn' },
  ].filter((s) => s.url);
  return (
    <footer className="mt-20 border-t border-slate-800 bg-slate-950/80">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-4 lg:px-8">
        <div className="lg:col-span-2">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-900">
              <MapPin className="h-6 w-6" />
            </span>
            <div>
              <div className="text-lg font-extrabold tracking-tight text-white">
                {settings.company_name?.toUpperCase?.() ?? 'YAVUZYİĞİT GAYRİMENKUL'}
              </div>
              <div className="text-[11px] uppercase tracking-[0.25em] text-slate-400">
                Sakarya Arsa & Arazi
              </div>
            </div>
          </div>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-400">
            Sakarya Karasu, Kocaali ve Serdivan başta olmak üzere değer katan arsa ve arazi
            portföyü. İmar analizi, 3D keşif uçuşu ve yatırım ROI simülasyonu ile geleceğinizi
            planlayın.
          </p>
          <button
            onClick={() => navigate({ name: 'admin' })}
            className="mt-5 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 transition-colors hover:text-amber-400"
          >
            <ShieldCheck className="h-4 w-4" />
            Yönetim Paneli
          </button>
        </div>

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">İletişim</h4>
          <ul className="mt-4 space-y-3 text-sm text-slate-300">
            <li className="flex items-center gap-2">
              <User className="h-4 w-4 text-amber-500" />
              Coşkun Yavuzyiğit
            </li>
            <li>
              <a href={`tel:${settings.phone_tel}`} className="flex items-center gap-2 hover:text-amber-400">
                <Phone className="h-4 w-4 text-amber-500" />
                {settings.phone_display}
              </a>
            </li>
            <li>
              <a
                href={`https://wa.me/${settings.whatsapp_phone}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 hover:text-amber-400"
              >
                <MessageCircle className="h-4 w-4 text-emerald-500" />
                WhatsApp Destek Hattı
              </a>
            </li>
            <li className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-amber-500" />
              info@yavuzyigitgayrimenkul.com
            </li>
            <li className="flex items-start gap-2">
              <MapPin className="h-4 w-4 text-amber-500" />
              <span>Sakarya / Türkiye</span>
            </li>
          </ul>
          {socials.length > 0 && (
            <div className="mt-4 flex gap-2">
              {socials.map(({ url, Icon, label }) => (
                <a
                  key={label}
                  href={url ?? '#'}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={label}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-700 text-slate-300 transition-colors hover:border-amber-500/50 hover:text-amber-400"
                >
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          )}
        </div>

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Bölgeler</h4>
          <ul className="mt-4 space-y-2 text-sm text-slate-400">
            <li>Karasu Arsaları</li>
            <li>Kocaali Arazi</li>
            <li>Kaynarca Arsaları</li>
            <li>Ferizli Fındık Bahçeleri</li>
          </ul>
        </div>
      </div>

      <div className="border-t border-slate-800/80">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} {settings.company_name}. Tüm hakları saklıdır.</span>
          <span>Sakarya • Türkiye</span>
        </div>
      </div>
    </footer>
  );
}
