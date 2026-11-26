import { FormEvent, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Home, MapPin, MessageCircle, ShieldCheck, Sparkles } from 'lucide-react';
import { navigate } from '@/lib/router';
import { BRAND_UPPER, usePageTitle } from '@/lib/brand';
import { SITE_SETTINGS } from '@/lib/siteSettings';

const { whatsapp_phone: WA, phone_tel: TEL, phone_display: TEL_SHOW } = SITE_SETTINGS;

type CampaignSlug = 'kocaali-arsa' | 'arsa-anahtar-teslim-ev' | 'karasu-villa';

type Campaign = {
  title: string;
  eyebrow: string;
  description: string;
  promise: string;
  region: string;
  bullets: string[];
  questions: string[];
  whatsappPrefix: string;
};

const campaigns: Record<CampaignSlug, Campaign> = {
  'kocaali-arsa': {
    title: 'Kocaali’de bütçenize uygun arsayı birlikte bulalım',
    eyebrow: 'Kocaali · İmarlı ve yatırım amaçlı arsa seçenekleri',
    description: 'Tapu, imar, ada-parsel ve konum bilgisini birlikte değerlendirerek size uygun seçenekleri çıkaralım.',
    promise: 'Bütçenizi ve kullanım amacınızı bırakın; uygun portföyleri aynı gün paylaşalım.',
    region: 'Kocaali',
    bullets: ['Müstakil tapu ve imar durumu kontrolü', 'Kullanım amacına göre parsel eşleştirme', 'Konum, ulaşım ve altyapı değerlendirmesi'],
    questions: ['Bütçe aralığınız', 'Yatırım mı, ev yapmak mı?', 'Yaklaşık m² ihtiyacınız', 'Satın alma zamanınız'],
    whatsappPrefix: 'Kocaali imarlı arsa kampanyasından geldim',
  },
  'arsa-anahtar-teslim-ev': {
    title: 'Arsa + anahtar teslim ev projenizi birlikte planlayalım',
    eyebrow: 'Kocaali · Karasu · Arsa, proje ve inşaat tek süreçte',
    description: 'Arsanız varsa projelendirelim; arsanız yoksa bölge ve bütçenize uygun arsayı birlikte değerlendirelim.',
    promise: 'Arsa durumu, ev büyüklüğü ve toplam bütçenizi yazın; ilk proje çerçevesini çıkaralım.',
    region: 'Kocaali · Karasu',
    bullets: ['Arsa ve hukuki/imar ön kontrolü', 'Proje, ruhsat ve maliyet planı', 'Yazılı süreç ve teslim planlaması'],
    questions: ['Arsanız var mı?', 'Ev büyüklüğü tercihiniz', 'Toplam bütçe', 'Ne zaman başlamak istiyorsunuz?'],
    whatsappPrefix: 'Arsa + anahtar teslim ev kampanyasından geldim',
  },
  'karasu-villa': {
    title: 'Karasu’da yaşamınıza uygun konut ve villa seçenekleri',
    eyebrow: 'Karasu · Konut · Villa · Yazlık',
    description: 'Oda sayısı, bütçe, kredi tercihi ve taşınma zamanınıza göre güncel seçenekleri birlikte daraltalım.',
    promise: 'Aradığınız konut tipini yazın; size uygun ilanları ve alternatifleri paylaşalım.',
    region: 'Karasu',
    bullets: ['Konut ve villa portföyü', 'Bütçe ve kredi tercihine göre eşleştirme', 'Yer gösterme ve danışman desteği'],
    questions: ['Bütçeniz', 'Oda sayısı', 'Kredi kullanacak mısınız?', 'Taşınma zamanınız'],
    whatsappPrefix: 'Karasu konut/villa kampanyasından geldim',
  },
};

function campaignFromLocation(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  return Object.fromEntries(new URLSearchParams(window.location.search).entries());
}

export default function CampaignLandingPage({ slug }: { slug: CampaignSlug }) {
  const campaign = campaigns[slug];
  usePageTitle(campaign.title);
  const query = useMemo(campaignFromLocation, []);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [budget, setBudget] = useState('');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const source = query.utm_source || 'website';
    const message = [
      campaign.whatsappPrefix,
      `Ad Soyad: ${name}`,
      `Telefon: ${phone}`,
      `Bütçe: ${budget || 'Belirtilmedi'}`,
      `Not: ${note || '—'}`,
      `Kaynak: ${source}`,
      query.utm_campaign ? `Kampanya: ${query.utm_campaign}` : '',
    ].filter(Boolean).join('\n');
    setSent(true);
    window.open(`https://wa.me/${WA}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  };

  return <main className="min-h-screen bg-slate-950 text-slate-100">
    <header className="border-b border-white/10 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
        <button onClick={() => navigate({ name: 'home' })} className="flex items-center gap-3 text-left">
          <img src="/favicon.svg" alt="" width={36} height={36} className="h-9 w-9 rounded-xl" />
          <span><strong className="block text-sm tracking-wide">{BRAND_UPPER}</strong><small className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Arsa & Anahtar Teslim</small></span>
        </button>
        <a href={`tel:${TEL}`} className="hidden text-sm text-amber-300 sm:block">{TEL_SHOW}</a>
      </div>
    </header>
    <section className="relative overflow-hidden border-b border-white/10 bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/40">
      <div className="absolute -right-32 -top-28 h-80 w-80 rounded-full bg-amber-400/10 blur-3xl" />
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[1.1fr_.9fr] lg:items-center lg:py-20">
        <div>
          <div className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-amber-300"><MapPin className="h-4 w-4" /> {campaign.eyebrow}</div>
          <h1 className="max-w-3xl text-4xl font-black leading-tight tracking-tight sm:text-6xl">{campaign.title}</h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-slate-300 sm:text-lg">{campaign.description}</p>
          <div className="mt-7 flex flex-wrap gap-3"><a href="#talep" className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300">Uygun seçenekleri iste <ArrowRight className="h-4 w-4" /></a><a href={`https://wa.me/${WA}`} className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"><MessageCircle className="h-4 w-4" /> WhatsApp’tan sor</a></div>
          <p className="mt-5 text-xs text-slate-400">{campaign.promise}</p>
        </div>
        <form id="talep" onSubmit={submit} className="rounded-2xl border border-white/10 bg-white/[0.07] p-5 shadow-2xl shadow-black/20 backdrop-blur sm:p-7">
          <div className="mb-5"><span className="text-xs font-bold uppercase tracking-[0.16em] text-amber-300">30 saniyelik ön talep</span><h2 className="mt-2 text-2xl font-bold">Size uygun seçenekleri çıkaralım</h2><p className="mt-2 text-sm leading-6 text-slate-400">Bilgileriniz WhatsApp üzerinden Coşkun Bey’e iletilir; Cemre ön görüşmeyi başlatır.</p></div>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs text-slate-300">Ad soyad<input required value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-3 text-sm text-white outline-none focus:border-amber-300" placeholder="Adınız soyadınız" /></label><label className="text-xs text-slate-300">Telefon<input required value={phone} onChange={e => setPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-3 text-sm text-white outline-none focus:border-amber-300" placeholder="05xx xxx xx xx" /></label></div>
          <label className="mt-3 block text-xs text-slate-300">Bütçe aralığı<select value={budget} onChange={e => setBudget(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-3 text-sm text-white outline-none focus:border-amber-300"><option value="">Seçiniz</option><option>1 milyon TL altı</option><option>1–2 milyon TL</option><option>2–4 milyon TL</option><option>4 milyon TL üzeri</option></select></label>
          <label className="mt-3 block text-xs text-slate-300">Kısa not<textarea value={note} onChange={e => setNote(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-3 text-sm text-white outline-none focus:border-amber-300" placeholder={campaign.questions.join(' · ')} /></label>
          <button type="submit" className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3.5 text-sm font-bold text-slate-950 hover:bg-amber-300"><MessageCircle className="h-4 w-4" /> {sent ? 'WhatsApp açıldı · tekrar gönder' : 'Talebimi WhatsApp’tan gönder'}</button>
          <p className="mt-3 text-center text-[11px] leading-5 text-slate-500">Göndererek WhatsApp görüşmesini başlatırsınız. Nihai imar, tapu, fiyat ve maliyet bilgileri parsel/proje bazında teyit edilir.</p>
        </form>
      </div>
    </section>
    <section className="mx-auto grid max-w-6xl gap-4 px-5 py-10 sm:grid-cols-3 sm:px-8"><ValueCard icon={<ShieldCheck />} title="Kontrollü bilgi" text="Tapu, imar, ada-parsel ve konum verisini birlikte değerlendiririz." /><ValueCard icon={<Sparkles />} title="Bölge uzmanlığı" text={`${campaign.region} ve çevresindeki güncel portföyü sahadan takip ederiz.`} /><ValueCard icon={<Home />} title="İnsan desteği" text="Cemre ön bilgiyi toplar, karar aşamasında danışmana devreder." /></section>
    <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-8"><div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8"><h2 className="text-2xl font-bold">Bu kampanyada neleri birlikte değerlendiriyoruz?</h2><div className="mt-6 grid gap-4 sm:grid-cols-3">{campaign.bullets.map(item => <div key={item} className="flex gap-3 text-sm leading-6 text-slate-300"><CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-amber-300" />{item}</div>)}</div></div></section>
  </main>;
}

function ValueCard({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <article className="rounded-2xl border border-white/10 bg-white/[0.04] p-5"><div className="mb-4 grid h-9 w-9 place-items-center rounded-xl bg-amber-400/15 text-amber-300">{icon}</div><h3 className="font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-400">{text}</p></article>;
}
