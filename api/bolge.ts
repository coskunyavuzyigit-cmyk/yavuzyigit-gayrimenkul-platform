// /karasu-satilik-arsa, /kocaali-satilik-arsa, /kaynarca-satilik-arsa — bölge rehberi sayfaları.
// Uygulama tek sayfalı olduğu için arama motoru boş bir kabuk görürdü; burada sayfanın başlığı,
// açıklaması, canonical adresi, paylaşım etiketleri, JSON-LD (FAQPage + BreadcrumbList) ve tanıtım
// yazısının tamamı ile o ilçedeki ilanlara bağlantılar HTML'e baştan yazılır. React açılınca #root'u
// kendi sayfasıyla değiştirir. Metinler src/content/regions.ts'den gelir (tek kaynak).
import { anaIlanlar } from '../worker/ana';
import type { Env } from '../worker/index';
import { REGIONS, regionByPath, regionFaq, type Region } from '../src/content/regions';

import { ANA_SITE, BU_SITE } from '../src/lib/anaSite';
const BRAND = 'Karasu Mertyapı';
const HIDDEN = ['passive', 'sold', 'draft'];
const MAX_LINKS = 30;

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
const fmt = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(n);
const safeJson = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c');

function setMeta(html: string, attr: 'name' | 'property', key: string, value: string): string {
  const tag = `<meta ${attr}="${key}" content="${esc(value)}" />`;
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[.:]/g, '\\$&')}"[^>]*>`, 'i');
  return re.test(html) ? html.replace(re, tag) : html.replace('</head>', `    ${tag}\n</head>`);
}

type Link = { href: string; text: string };

async function districtLinks(r: Region): Promise<Link[]> {
  let rows: Row[] = [];
  try {
    rows = await anaIlanlar();
  } catch {
    return [];
  }
  const d = r.district.toLocaleLowerCase('tr');
  return rows
    .filter((row) => !HIDDEN.includes(str(row.status) || 'published'))
    .filter((row) => str(row.region).toLocaleLowerCase('tr').includes(d))
    .slice(0, MAX_LINKS)
    .map((row) => {
      const area = num(row.area_m2);
      const price = num(row.price);
      const title = str(row.title) || `${r.district} satılık arsa`;
      const extra = [area > 0 ? `${fmt(area)} m²` : '', price > 0 ? `${fmt(price)} TL` : ''].filter(Boolean).join(' · ');
      return {
        href: `/ilan/${encodeURIComponent(str(row.slug) || str(row.id))}`,
        text: extra ? `${title} (${extra})` : title,
      };
    });
}

function body(r: Region, links: Link[]): string {
  const faq = regionFaq(r);
  const others = REGIONS.filter((x) => x.slug !== r.slug);
  return `<main style="max-width:860px;margin:0 auto;padding:32px 20px;background:#0f172a;color:#e2e8f0;font-family:Inter,system-ui,sans-serif;line-height:1.6">
<nav><a href="/" style="color:#fbbf24">${esc(BRAND)}</a> › ${esc(r.district)} satılık arsa</nav>
<h1 style="font-size:26px;line-height:1.25">${esc(r.h1)}</h1>
<p>${esc(r.summary)}</p>
<h2>${esc(r.district)} bölgesini tanıyın</h2>
${r.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('\n')}
<h3>Bölgenin öne çıkanları</h3>
<ul>${r.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
<p><strong>Kimler için uygun?</strong> ${esc(r.suitableFor)}</p>
<p><a href="${ANA_SITE}/${r.slug}" style="color:#fbbf24">${esc(r.district)} ilanlarının tamamı ve rehberler: yavuzyigitgayrimenkul.com</a></p>
<p><small>Bu yazı genel bir bölge rehberidir, yatırım tavsiyesi değildir. Parselin imar bilgisini belediyeden teyit edin.</small></p>
<h2>${esc(r.district)} satılık arsa ilanları</h2>
${links.length ? `<ul>${links.map((l) => `<li><a href="${esc(l.href)}" style="color:#fbbf24">${esc(l.text)}</a></li>`).join('')}</ul>` : '<p>Güncel ilanlar sayfa açılınca yüklenir.</p>'}
<h2>Sık sorulan sorular</h2>
${faq.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('\n')}
<h2>Diğer bölge rehberleri</h2>
<ul>${others.map((o) => `<li><a href="${o.path}" style="color:#fbbf24">${esc(o.district)} satılık arsa</a></li>`).join('')}</ul>
</main>`;
}

export default async function handler(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const region = regionByPath(url.pathname);
  if (!region) return env.ASSETS.fetch(request);
  // Tek adres: sondaki / ya da büyük harfli yazım → asıl adrese.
  if (url.pathname !== region.path) return Response.redirect(new URL(region.path, url.origin).toString(), 301);

  const shellRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { headers: { accept: 'text/html' } }));
  if (!shellRes.ok) return env.ASSETS.fetch(request);
  let html = await shellRes.text();

  // Asıl adres ana sitedeki bölge sayfasıdır (src/lib/anaSite.ts).
  const canonical = `${ANA_SITE}/${region.slug}`;
  const title = `${region.seoTitle} | ${BRAND}`;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
  html = html.replace(/<meta\s+name="description"[\s\S]*?\/>/i, `<meta name="description" content="${esc(region.seoDescription)}" />`);
  html = html.replace(/<link rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(canonical)}" />`);
  html = setMeta(html, 'property', 'og:type', 'website');
  html = setMeta(html, 'property', 'og:url', `${BU_SITE}${region.path}`); // paylaşım önizlemesi bu sitenin adresinde
  html = setMeta(html, 'property', 'og:title', region.seoTitle);
  html = setMeta(html, 'property', 'og:description', region.seoDescription);
  html = setMeta(html, 'name', 'twitter:title', region.seoTitle);
  html = setMeta(html, 'name', 'twitter:description', region.seoDescription);

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: regionFaq(region).map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'YAVUZYİĞİT Gayrimenkul', item: `${ANA_SITE}/` },
      { '@type': 'ListItem', position: 2, name: `${region.district} satılık arsa`, item: canonical },
    ],
  };
  html = html.replace('</head>', `    <script type="application/ld+json">${safeJson(faqLd)}</script>\n    <script type="application/ld+json">${safeJson(breadcrumb)}</script>\n</head>`);

  const links = await districtLinks(region);
  html = html.replace(/<div id="root">[\s\S]*?<\/div>\s*<noscript>/i, `<div id="root">${body(region, links)}</div>\n    <noscript>`);

  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=300' },
  });
}
