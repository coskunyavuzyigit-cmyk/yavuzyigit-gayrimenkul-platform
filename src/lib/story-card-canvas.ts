/**
 * Dikey paylaşım kartı (1080x1920, 9:16): sitedeki ilan kartının aynısı — 3:4 dik fotoğraf,
 * fiyat, başlık, konum, özellik rozetleri — altında logo + site adı. WhatsApp Durum / Instagram
 * Hikâye tam ekran gösterir. Yalnız tuval çizimi; veri ve renkler çağırandan gelir (bağımlılıksız,
 * iki sitede aynı dosya).
 */

export const STORY_W = 1080;
export const STORY_H = 1920;

export type StoryImage = CanvasImageSource & { width: number; height: number };

export type StoryTheme = {
  pageTop: string;
  pageBottom: string;
  card: string;
  border: string;
  text: string;
  title: string;
  muted: string;
  accent: string;
  chipBg: string;
  chipBorder: string;
  chipText: string;
  displayFont: string;
  bodyFont: string;
  /** Fotoğrafın kart kenarından iç boşluğu (0 = kenara dayalı). */
  photoInset: number;
  cardRadius: number;
  /** Konum fotoğrafın altında hap olarak mı (true) yoksa başlığın altında satır olarak mı. */
  placeOnPhoto: boolean;
};

export type StoryChip = { label: string; icon?: StoryImage | null };
export type StoryBadge = { label: string; bg: string; fg: string };

export type StoryCardData = {
  photo: StoryImage | null;
  /** "contain": yazılı yatay görsel kırpılmadan sığdırılır (fotoğrafsız ilan). */
  photoFit?: "cover" | "contain";
  price: string;
  oldPrice?: string;
  subPrice?: string;
  title: string;
  place: string;
  placeIcon?: StoryImage | null;
  chips: StoryChip[];
  badges: StoryBadge[];
  brand: string;
  footer: string;
  logo?: StoryImage | null;
};

const CARD_W = 880;
const BODY_PAD = 36;
const CHIP_H = 60;
const CHIP_GAP = 12;
const FOOTER_H = 104;
const FOOTER_GAP = 40;

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let line = "";
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i]!;
    if (ctx.measureText(test).width > max && line) {
      if (out.length === lines - 1) {
        out.push(fit(ctx, words.slice(i - line.split(" ").length).join(" "), max));
        return out;
      }
      out.push(line);
      line = words[i]!;
    } else line = test;
  }
  if (line) out.push(out.length === lines - 1 ? fit(ctx, line, max) : line);
  return out.slice(0, lines);
}

function cover(
  ctx: CanvasRenderingContext2D,
  img: StoryImage,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s;
  const dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

type ChipBox = { chip: StoryChip; x: number; y: number; w: number };

/** Rozetleri satırlara dizer (en fazla `rows` satır; sığmayan atlanır). */
function layoutChips(
  ctx: CanvasRenderingContext2D,
  chips: StoryChip[],
  maxW: number,
  rows: number,
  font: string,
): ChipBox[] {
  ctx.font = font;
  const out: ChipBox[] = [];
  let x = 0;
  let row = 0;
  for (const chip of chips) {
    const w = Math.ceil(ctx.measureText(chip.label).width) + (chip.icon ? 34 + 10 : 0) + 36;
    if (x > 0 && x + w > maxW) {
      row += 1;
      x = 0;
    }
    if (row >= rows) break;
    if (w > maxW) continue;
    out.push({ chip, x, y: row * (CHIP_H + CHIP_GAP), w });
    x += w + CHIP_GAP;
  }
  return out;
}

export function drawStoryCard(data: StoryCardData, t: StoryTheme): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const bg = ctx.createLinearGradient(0, 0, 0, STORY_H);
  bg.addColorStop(0, t.pageTop);
  bg.addColorStop(1, t.pageBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, STORY_W, STORY_H);

  const inset = t.photoInset;
  const photoW = CARD_W - inset * 2;
  const photoH = Math.round((photoW * 4) / 3);
  const textW = CARD_W - BODY_PAD * 2;

  // Gövde yüksekliği önce ölçülür; kart + alt bilgi dikeyde ortalanır.
  const subFont = `500 30px ${t.bodyFont}`;
  const titleFont = `600 40px ${t.displayFont}`;
  const placeFont = `500 32px ${t.bodyFont}`;
  const chipFont = `600 30px ${t.bodyFont}`;
  ctx.font = titleFont;
  const titleLines = wrap(ctx, data.title, textW, 2);
  const chipBoxes = layoutChips(ctx, data.chips, textW, 2, chipFont);
  const chipRows = chipBoxes.length
    ? Math.max(...chipBoxes.map((c) => c.y)) / (CHIP_H + CHIP_GAP) + 1
    : 0;
  const showPlaceLine = !t.placeOnPhoto && !!data.place;
  const bodyH =
    BODY_PAD -
    6 +
    80 +
    (data.subPrice ? 42 : 0) +
    14 +
    titleLines.length * 50 +
    (showPlaceLine ? 50 : 0) +
    (chipRows ? 18 + chipRows * CHIP_H + (chipRows - 1) * CHIP_GAP : 0) +
    BODY_PAD;
  const cardH = inset + photoH + bodyH;
  const total = cardH + FOOTER_GAP + FOOTER_H;
  const cardX = (STORY_W - CARD_W) / 2;
  const cardY = Math.max(40, Math.round((STORY_H - total) / 2));

  // Kart
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  rr(ctx, cardX, cardY, CARD_W, cardH, t.cardRadius);
  ctx.fillStyle = t.card;
  ctx.fill();
  ctx.restore();
  rr(ctx, cardX, cardY, CARD_W, cardH, t.cardRadius);
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Fotoğraf
  const px = cardX + inset;
  const py = cardY + inset;
  ctx.save();
  if (inset > 0) rr(ctx, px, py, photoW, photoH, Math.max(8, t.cardRadius - inset));
  else {
    rr(ctx, cardX, cardY, CARD_W, cardH, t.cardRadius);
    ctx.clip();
    ctx.beginPath();
    ctx.rect(px, py, photoW, photoH);
  }
  ctx.clip();
  ctx.fillStyle = t.pageBottom;
  ctx.fillRect(px, py, photoW, photoH);
  if (data.photo && data.photoFit === "contain") {
    const k = Math.min(photoW / data.photo.width, photoH / data.photo.height);
    const dw = data.photo.width * k;
    const dh = data.photo.height * k;
    ctx.drawImage(data.photo, px + (photoW - dw) / 2, py + (photoH - dh) / 2, dw, dh);
  } else if (data.photo) cover(ctx, data.photo, px, py, photoW, photoH);
  if (t.placeOnPhoto) {
    const g = ctx.createLinearGradient(0, py + photoH * 0.55, 0, py + photoH);
    g.addColorStop(0, "rgba(2,6,23,0)");
    g.addColorStop(1, "rgba(2,6,23,0.8)");
    ctx.fillStyle = g;
    ctx.fillRect(px, py, photoW, photoH);
  }
  ctx.restore();

  // Fotoğraf üstü durum rozetleri
  let bx = px + 22;
  ctx.font = `700 28px ${t.bodyFont}`;
  ctx.textBaseline = "middle";
  for (const b of data.badges) {
    const w = ctx.measureText(b.label).width + 40;
    rr(ctx, bx, py + 22, w, 52, 26);
    ctx.fillStyle = b.bg;
    ctx.fill();
    ctx.fillStyle = b.fg;
    ctx.fillText(b.label, bx + 20, py + 22 + 27);
    bx += w + 12;
  }

  // Fotoğraf altında konum hapı
  if (t.placeOnPhoto && data.place) {
    ctx.font = `600 30px ${t.bodyFont}`;
    const iconW = data.placeIcon ? 32 + 10 : 0;
    const label = fit(ctx, data.place, photoW - 44 - iconW - 40);
    const w = ctx.measureText(label).width + iconW + 40;
    const y = py + photoH - 22 - 56;
    rr(ctx, px + 22, y, w, 56, 28);
    ctx.fillStyle = "rgba(2,6,23,0.6)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.stroke();
    if (data.placeIcon) ctx.drawImage(data.placeIcon, px + 22 + 18, y + 12, 32, 32);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, px + 22 + 20 + iconW, y + 29);
  }

  // Gövde
  const x = cardX + BODY_PAD;
  let y = py + photoH + BODY_PAD - 6;
  ctx.textBaseline = "alphabetic";
  // Eski fiyat (üstü çizili) + fiyat tek satıra sığana kadar yazı küçülür (sitedeki gibi 0,72 oran).
  let size = 80;
  let oldW = 0;
  for (; size >= 48; size -= 4) {
    ctx.font = `700 ${Math.round(size * 0.72)}px ${t.displayFont}`;
    oldW = data.oldPrice ? ctx.measureText(data.oldPrice).width + 22 : 0;
    ctx.font = `800 ${size}px ${t.displayFont}`;
    if (oldW + ctx.measureText(data.price).width <= textW) break;
  }
  if (data.oldPrice) {
    ctx.font = `700 ${Math.round(size * 0.72)}px ${t.displayFont}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(data.oldPrice, x, y + 68);
    ctx.fillRect(x, y + 68 - Math.round(size * 0.24), oldW - 22, 4);
  }
  ctx.font = `800 ${size}px ${t.displayFont}`;
  ctx.fillStyle = t.text;
  ctx.fillText(fit(ctx, data.price, textW - oldW), x + oldW, y + 68);
  y += 80;
  if (data.subPrice) {
    ctx.font = subFont;
    ctx.fillStyle = t.muted;
    ctx.fillText(fit(ctx, data.subPrice, textW), x, y + 34);
    y += 42;
  }
  y += 14;
  ctx.font = titleFont;
  ctx.fillStyle = t.title;
  for (const line of titleLines) {
    ctx.fillText(line, x, y + 40);
    y += 50;
  }
  if (showPlaceLine) {
    ctx.font = placeFont;
    const iconW = data.placeIcon ? 34 + 10 : 0;
    if (data.placeIcon) ctx.drawImage(data.placeIcon, x, y + 9, 34, 34);
    ctx.fillStyle = t.muted;
    ctx.fillText(fit(ctx, data.place, textW - iconW), x + iconW, y + 38);
    y += 50;
  }
  if (chipBoxes.length) {
    y += 18;
    ctx.font = chipFont;
    ctx.textBaseline = "middle";
    for (const c of chipBoxes) {
      const cx = x + c.x;
      const cy = y + c.y;
      rr(ctx, cx, cy, c.w, CHIP_H, 14);
      ctx.fillStyle = t.chipBg;
      ctx.fill();
      ctx.strokeStyle = t.chipBorder;
      ctx.lineWidth = 2;
      ctx.stroke();
      let tx = cx + 18;
      if (c.chip.icon) {
        ctx.drawImage(c.chip.icon, tx, cy + (CHIP_H - 34) / 2, 34, 34);
        tx += 44;
      }
      ctx.fillStyle = t.chipText;
      ctx.fillText(c.chip.label, tx, cy + CHIP_H / 2 + 2);
    }
    ctx.textBaseline = "alphabetic";
  }

  // Alt bilgi: logo + marka + adres/telefon
  const fy = cardY + cardH + FOOTER_GAP;
  const logoSize = data.logo ? FOOTER_H : 0;
  ctx.font = `800 40px ${t.displayFont}`;
  const brandW = ctx.measureText(data.brand).width;
  ctx.font = `500 30px ${t.bodyFont}`;
  const footW = ctx.measureText(data.footer).width;
  const blockW =
    logoSize + (logoSize ? 26 : 0) + Math.min(Math.max(brandW, footW), STORY_W - 160 - logoSize);
  let fx = (STORY_W - blockW) / 2;
  if (data.logo) {
    ctx.save();
    rr(ctx, fx, fy, logoSize, logoSize, 20);
    ctx.clip();
    ctx.drawImage(data.logo, fx, fy, logoSize, logoSize);
    ctx.restore();
    fx += logoSize + 26;
  }
  const maxText = STORY_W - 80 - fx;
  ctx.font = `800 40px ${t.displayFont}`;
  ctx.fillStyle = t.accent;
  ctx.fillText(fit(ctx, data.brand, maxText), fx, fy + 46);
  ctx.font = `500 30px ${t.bodyFont}`;
  ctx.fillStyle = t.muted;
  ctx.fillText(fit(ctx, data.footer, maxText), fx, fy + 90);

  return canvas;
}

/** SVG metnini (ör. simge) tuvale çizilebilir görsele çevirir. */
export function svgImage(svg: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob | null> {
  return new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
}
