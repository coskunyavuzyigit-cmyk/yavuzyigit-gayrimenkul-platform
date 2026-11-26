import { Phone, MessageCircle, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { navigate, type Route } from '@/lib/router';
import { useSiteSettings } from '@/lib/siteSettings';
import { BRAND_FIRST, BRAND_SECOND } from '@/lib/brand';

interface HeaderProps {
  route: Route;
}

export default function Header({ route }: HeaderProps) {
  const [open, setOpen] = useState(false);
  const { settings } = useSiteSettings();
  const phoneDisplay = settings.phone_display;
  const phoneTel = settings.phone_tel;
  const whatsapp = settings.whatsapp_phone;
  const isHome = route.name === 'home';
  const isListing = route.name === 'listing';
  const isAdmin = route.name === 'admin';

  const go = (r: Route) => {
    setOpen(false);
    navigate(r);
  };

  return (
    <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        <button
          onClick={() => go({ name: 'home' })}
          className="flex items-center gap-3 text-left"
          aria-label="Anasayfa"
        >
          <img src="/favicon.svg" alt="" width={44} height={44} className="h-11 w-11 rounded-xl shadow-lg shadow-amber-500/20" />
          <span className="flex flex-col leading-tight">
            <span className="font-serif text-base font-bold tracking-wide text-white sm:text-lg">
              {BRAND_FIRST} <span className="text-gradient-gold">{BRAND_SECOND}</span>
            </span>
            <span className="text-[10px] uppercase tracking-[0.25em] text-slate-400 sm:text-[11px]">
              Arsa · Anahtar Teslim Ev
            </span>
          </span>
        </button>

        <nav className="hidden items-center gap-1 md:flex">
          <NavLink active={isHome} onClick={() => go({ name: 'home' })}>
            Anasayfa
          </NavLink>
          <NavLink active={isListing} onClick={() => go({ name: 'home' })}>
            Portföy
          </NavLink>
          <NavLink active={route.name === 'videolar'} onClick={() => go({ name: 'videolar' })}>
            Videolar
          </NavLink>
          <NavLink active={route.name === 'drone'} onClick={() => go({ name: 'drone' })}>
            Drone Stüdyo
          </NavLink>
          <a
            href={`tel:${phoneTel}`}
            className="ml-3 inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-400"
          >
            <Phone className="h-4 w-4" />
            {phoneDisplay}
          </a>
          <a
            href={`https://wa.me/${whatsapp}`}
            target="_blank"
            rel="noreferrer"
            className="btn-whatsapp ml-2 !px-4 !py-2"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp
          </a>
        </nav>

        <button
          className="grid h-10 w-10 place-items-center rounded-lg border border-slate-700 text-slate-200 md:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label="Menü"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-slate-800 bg-slate-950/95 px-4 py-4 md:hidden">
          <div className="flex flex-col gap-2">
            <button
              onClick={() => go({ name: 'home' })}
              className={`rounded-lg px-3 py-2 text-left text-sm font-medium ${
                isHome ? 'bg-amber-500/10 text-amber-400' : 'text-slate-200'
              }`}
            >
              Anasayfa
            </button>
            <button
              onClick={() => go({ name: 'videolar' })}
              className="rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-200"
            >
              Videolar
            </button>
            <button
              onClick={() => go({ name: 'drone' })}
              className={`rounded-lg px-3 py-2 text-left text-sm font-medium ${
                route.name === 'drone' ? 'bg-amber-500/10 text-amber-400' : 'text-slate-200'
              }`}
            >
              Drone Stüdyo
            </button>
            <button
              onClick={() => go({ name: 'admin' })}
              className={`rounded-lg px-3 py-2 text-left text-sm font-medium ${
                isAdmin ? 'bg-amber-500/10 text-amber-400' : 'text-slate-200'
              }`}
            >
              Yönetim Paneli
            </button>
            <a
              href={`tel:${phoneTel}`}
              className="btn-ghost mt-2"
            >
              <Phone className="h-4 w-4" />
              {phoneDisplay}
            </a>
            <a
              href={`https://wa.me/${whatsapp}`}
              target="_blank"
              rel="noreferrer"
              className="btn-whatsapp"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp ile İletişime Geç
            </a>
          </div>
        </div>
      )}
    </header>
  );
}

function NavLink({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active ? 'text-amber-400' : 'text-slate-300 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}
