import type { jsPDF as JsPDFTypes } from 'jspdf';
import type { Listing } from '@/lib/supabase';
import { formatTRY, formatM2, pricePerM2, formatNumber } from '@/lib/format';
import type { SiteSettings } from '@/lib/siteSettings';
import { INFRA_OPTIONS, INFRA_LABELS } from '@/lib/descriptionParser';
import { BRAND_NAME, BRAND_SLUG } from '@/lib/brand';

const GOLD: [number, number, number] = [217, 119, 6];
const DARK: [number, number, number] = [15, 23, 42];
const SLATE: [number, number, number] = [71, 85, 105];
const LIGHT: [number, number, number] = [241, 245, 249];

// Generates and downloads a luxury-styled PDF investment report for a listing.
// jsPDF is dynamically imported on first call so the homepage/detail page
// doesn't pay the ~400KB bundle cost up front.
export async function generateListingPdfReport(l: Listing, settings?: SiteSettings | null): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentW = pageW - margin * 2;
  const ppm2 = pricePerM2(l.price, l.area_m2);
  const infra = l.infrastructure ?? {};
  // Brand is fixed in code; an old company name left in settings must not leak into reports.
  const companyName = BRAND_NAME;
  const phone = settings?.phone_display ?? '+90 532 627 61 94';
  const whatsapp = settings?.whatsapp_phone ?? '905326276194';

  // ---- Header band (dark) ----
  doc.setFillColor(...DARK);
  doc.rect(0, 0, pageW, 90, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 90, pageW, 3, 'F');

  doc.setTextColor(...GOLD);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(companyName.toUpperCase(), margin, 38);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  const titleLines = doc.splitTextToSize(l.title, contentW);
  doc.text(titleLines.slice(0, 2), margin, 62);
  if (titleLines.length > 2) {
    doc.setFontSize(11);
    doc.setTextColor(203, 213, 225);
    doc.text(titleLines.slice(2).join(' '), margin, 80);
  }

  // Phone top-right
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(phone, pageW - margin, 38, { align: 'right' });
  doc.text(new Date().toLocaleDateString('tr-TR'), pageW - margin, 52, { align: 'right' });

  // ---- Location + price card ----
  let y = 118;
  doc.setFillColor(...LIGHT);
  doc.roundedRect(margin, y, contentW, 70, 8, 8, 'F');
  doc.setTextColor(...SLATE);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('KONUM', margin + 16, y + 20);
  doc.text('ADA / PARSEL', margin + 220, y + 20);
  doc.text('FİYAT', margin + 380, y + 20);
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${l.district} • ${l.neighborhood}`, margin + 16, y + 42);
  doc.text(`${l.ada ?? '-'} / ${l.parsel ?? '-'}`, margin + 220, y + 42);
  doc.setTextColor(...GOLD);
  doc.text(formatTRY(l.price), margin + 380, y + 42);
  doc.setTextColor(...SLATE);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${formatM2(l.area_m2)} • m² Fiyat: ${formatTRY(ppm2)}`, margin + 16, y + 58);
  if (l.estimated_roi_percentage != null && Number(l.estimated_roi_percentage) > 0) {
    doc.text(`Tahmini Yıllık Getiri: %${l.estimated_roi_percentage}`, margin + 380, y + 58);
  }
  y += 90;

  // ---- Section: Tapu & İmar ----
  sectionTitle(doc, 'İMAR & TAPU DETAYLARI', margin, y);
  y += 22;
  const imarRows: Array<[string, string]> = [
    ['İmar Durumu', l.zoning_status ?? 'Belirtilmemiş'],
    ['KAKS / Emsal', l.kaks_emsal != null && Number(l.kaks_emsal) > 0 ? formatNumber(l.kaks_emsal, 2) : 'Belirtilmemiş'],
    ['TAKS', l.taks != null && Number(l.taks) > 0 ? formatNumber(l.taks, 2) : 'Belirtilmemiş'],
    ['Gabari', l.gabari ?? 'Belirtilmemiş'],
    ['Tapu Tipi', 'Müstakil Parsel'],
    ['GPS Koordinatı', (l.latitude != null && l.longitude != null) ? `${Number(l.latitude).toFixed(6)}, ${Number(l.longitude).toFixed(6)}` : 'Belirtilmemiş'],
  ];
  y = dataTable(doc, imarRows, margin, y, contentW);
  y += 16;

  // ---- Section: Altyapı ----
  if (y > pageH - 200) {
    doc.addPage();
    y = margin;
  }
  sectionTitle(doc, 'ALTYAPI & KADASTRO', margin, y);
  y += 22;
  const infraRows: Array<[string, string]> = INFRA_OPTIONS.map((k) => [
    INFRA_LABELS[k],
    infra[k] ? 'Var' : '—',
  ]);
  y = dataTable(doc, infraRows, margin, y, contentW);
  y += 16;

  // ---- Section: Yatırım Özeti ----
  if (y > pageH - 200) {
    doc.addPage();
    y = margin;
  }
  sectionTitle(doc, 'YATIRIM ÖZETİ', margin, y);
  y += 22;
  const totalCost = l.price;
  const roiRaw = l.estimated_roi_percentage;
  const hasRoi = roiRaw != null && Number(roiRaw) > 0;
  const roi = hasRoi ? Number(roiRaw) : 0;
  const estAnnualProfit = (totalCost * roi) / 100;
  const investRows: Array<[string, string]> = [
    ['Toplam Alış Fiyatı', formatTRY(l.price)],
    ['m² Birim Fiyat', formatTRY(ppm2)],
    ['Tahmini Yıllık Getiri', hasRoi ? `%${roi}` : 'Belirtilmemiş'],
    ['Tahmini Yıllık Kâr', hasRoi ? formatTRY(estAnnualProfit) : 'Belirtilmemiş'],
  ];
  y = dataTable(doc, investRows, margin, y, contentW);
  y += 16;

  // ---- Description ----
  if (l.description) {
    if (y > pageH - 160) {
      doc.addPage();
      y = margin;
    }
    sectionTitle(doc, 'AÇIKLAMA', margin, y);
    y += 22;
    doc.setTextColor(...SLATE);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const descLines = doc.splitTextToSize(l.description, contentW);
    const lineH = 14;
    for (const line of descLines) {
      if (y > pageH - margin) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += lineH;
    }
  }

  // ---- Footer on every page ----
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFillColor(...DARK);
    doc.rect(0, pageH - 32, pageW, 32, 'F');
    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`${companyName} • Coşkun Yavuzyiğit • ${phone} • wa.me/${whatsapp}`, margin, pageH - 14);
    doc.text(`Sayfa ${i} / ${pageCount}`, pageW - margin, pageH - 14, { align: 'right' });
  }

  const safeName = l.title.replace(/[^\p{L}\p{N}\s-]/gu, '').slice(0, 50).trim() || 'ilan';
  doc.save(`${BRAND_SLUG}-${safeName}.pdf`);
}

function sectionTitle(doc: JsPDFTypes, label: string, x: number, y: number): void {
  doc.setTextColor(...GOLD);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(label, x, y);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(1.2);
  doc.line(x, y + 4, x + 28, y + 4);
}

function dataTable(
  doc: JsPDFTypes,
  rows: Array<[string, string]>,
  x: number,
  y: number,
  w: number,
): number {
  const rowH = 22;
  for (const [label, value] of rows) {
    doc.setFillColor(...LIGHT);
    doc.roundedRect(x, y, w, rowH, 4, 4, 'F');
    doc.setTextColor(...SLATE);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(label, x + 12, y + 14);
    doc.setTextColor(...DARK);
    doc.setFont('helvetica', 'bold');
    doc.text(value, x + w - 12, y + 14, { align: 'right' });
    y += rowH + 4;
  }
  return y;
}
