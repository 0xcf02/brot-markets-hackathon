/**
 * Purpose: the weekly card drawn on a canvas, 1080 × 1350 (4:5, the Instagram feed's portrait; X shows it whole), in the
 *          brand's dark face (BRAND.md §5: navy #10151c, panels #171e29, orange #eea546, Barlow Condensed 700 for
 *          figures, Inter for the rest) with the real loaf and the mascot from the site's own files. Top: the mark and
 *          the week; the hero (bakers, with the last weeks' line); four tiles; then two tables side by side, releases
 *          and the main bugs fixed, each line wrapped to two rows at most. Browser only: the fonts are the page's.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { asset } from "@/lib/base-path";
import type { CardModel, Tile } from "./card-model";
import { wrap } from "./wrap";

export const CARD_W = 1080;
export const CARD_H = 1350;
const PAD = 64;
const GAP = 24;
const C = { bg: "#10151c", panel: "#171e29", line: "#263041", text: "#f7eedb", dim: "#a3acba", orange: "#eea546" };
const UP = "#a6ffcf";

type Ctx = CanvasRenderingContext2D;
type Fonts = { display: string; body: string };

function fontsOfPage(): Fonts {
  const style = getComputedStyle(document.body);
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return { display: pick("--font-barlow", "'Barlow Condensed', 'Arial Narrow'"), body: pick("--font-inter", "Inter") };
}

const image = (src: string) =>
  new Promise<HTMLImageElement | null>((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });

function box(ctx: Ctx, x: number, y: number, w: number, h: number, stroke = C.line, width = 2) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 28);
  ctx.fillStyle = C.panel;
  ctx.fill();
  ctx.lineWidth = width;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

function text(ctx: Ctx, s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "left") {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(s, x, y);
}

function spark(ctx: Ctx, values: number[], x: number, y: number, w: number, h: number) {
  if (values.length < 2) return;
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  ctx.beginPath();
  values.forEach((v, i) => {
    const px = x + (w * i) / (values.length - 1);
    const py = y + h - (h * (v - lo)) / span;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.lineWidth = 6;
  ctx.lineJoin = "round";
  ctx.strokeStyle = C.orange;
  ctx.stroke();
}

function tile(ctx: Ctx, f: Fonts, t: Tile, x: number, y: number, w: number, h: number) {
  box(ctx, x, y, w, h);
  text(ctx, t.label, x + 32, y + 52, `500 24px ${f.body}`, C.dim);
  text(ctx, t.value, x + 32, y + 140, `700 92px ${f.display}`, C.text);
  text(ctx, t.note, x + 32, y + 174, `400 24px ${f.body}`, t.note.startsWith("+") ? UP : C.dim);
}

// Type sizes for a table's lines, largest first: three lines that each wrap to two rows overflow the box at 26 px,
// so the table takes the largest size whose last row still sits inside it.
const LIST_TYPE = [
  { px: 26, row: 34, gap: 10 },
  { px: 23, row: 29, gap: 8 },
  { px: 21, row: 26, gap: 6 },
] as const;

function table(ctx: Ctx, f: Fonts, title: string, lines: string[], x: number, y: number, w: number, h: number) {
  box(ctx, x, y, w, h);
  text(ctx, title, x + 32, y + 52, `500 24px ${f.body}`, C.orange);
  const measure = (s: string) => ctx.measureText(s).width;
  const laid = (t: (typeof LIST_TYPE)[number]) => {
    ctx.font = `400 ${t.px}px ${f.body}`;
    const parts = lines.map((line) => wrap(measure, line, w - 92));
    const rows = parts.reduce((n, p) => n + p.length, 0);
    const last = y + 100 + (rows - 1) * t.row + (parts.length - 1) * t.gap;
    return { t, parts, fits: last <= y + h - 24 };
  };
  const pick = LIST_TYPE.map(laid).find((l) => l.fits) ?? laid(LIST_TYPE[LIST_TYPE.length - 1]!);
  const font = `400 ${pick.t.px}px ${f.body}`;
  let row = y + 100;
  for (const parts of pick.parts) {
    parts.forEach((part, i) => {
      if (i === 0) text(ctx, "•", x + 32, row, font, C.orange);
      text(ctx, part, x + 60, row, font, C.text);
      row += pick.t.row;
    });
    row += pick.t.gap;
  }
}

/** Draws the card on `canvas` (resized to 1080 × 1350) once the page's fonts and the two images are ready. */
export async function drawCard(canvas: HTMLCanvasElement, m: CardModel): Promise<void> {
  const f = fontsOfPage();
  await Promise.all([document.fonts.load(`700 92px ${f.display}`), document.fonts.load(`400 26px ${f.body}`)]);
  const [loaf, mascot] = await Promise.all([image(asset("/img/brot-loaf.webp")), image(asset("/mascot/point.png"))]);
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  if (loaf) ctx.drawImage(loaf, PAD, PAD - 4, 64, 64);
  text(ctx, "brot", PAD + 80, PAD + 52, `700 60px ${f.display}`, C.text);
  const brot = ctx.measureText("brot").width;
  text(ctx, ".markets", PAD + 80 + brot, PAD + 52, `700 60px ${f.display}`, C.orange);
  text(ctx, m.title, CARD_W - PAD, PAD + 22, `500 24px ${f.body}`, C.dim, "right");
  text(ctx, m.dates, CARD_W - PAD, PAD + 56, `400 24px ${f.body}`, C.dim, "right");

  const inner = CARD_W - 2 * PAD;
  const half = (inner - GAP) / 2;
  box(ctx, PAD, 170, inner, 300, C.orange, 3);
  text(ctx, m.hero.label, PAD + 36, 230, `500 26px ${f.body}`, C.dim);
  text(ctx, m.hero.value, PAD + 36, 395, `700 170px ${f.display}`, C.orange);
  text(ctx, m.hero.note, PAD + 36, 440, `400 28px ${f.body}`, m.hero.note.startsWith("+") ? UP : C.dim);
  spark(ctx, m.spark, CARD_W - PAD - 36 - 360, 260, 360, 140);

  const [a, b, c, d] = m.tiles;
  tile(ctx, f, a, PAD, 494, half, 196);
  tile(ctx, f, b, PAD + half + GAP, 494, half, 196);
  tile(ctx, f, c, PAD, 714, half, 196);
  tile(ctx, f, d, PAD + half + GAP, 714, half, 196);

  table(ctx, f, "RELEASES", m.releases, PAD, 934, half, 290);
  table(ctx, f, "BUGS FIXED", m.bugs, PAD + half + GAP, 934, half, 290);

  text(ctx, "Closed beta · bakers and campaigns counted on-chain", PAD, CARD_H - 52, `400 22px ${f.body}`, C.dim);
  if (mascot) {
    const h = 96;
    const w = (mascot.width / mascot.height) * h;
    ctx.drawImage(mascot, CARD_W - PAD - w, CARD_H - 24 - h, w, h);
  }
}

/** The canvas as a PNG file, for sharing, copying and downloading. */
export const cardFile = (canvas: HTMLCanvasElement, week: number) =>
  new Promise<File | null>((done) =>
    canvas.toBlob(
      (blob) => done(blob ? new File([blob], `brot-build-log-week-${week}.png`, { type: "image/png" }) : null),
      "image/png",
    ),
  );
