/**
 * Purpose: the win card painted on a canvas in the browser (card-layout.ts says what, this says how): the site's own
 *          fonts (Barlow Condensed, Inter and Pixelify Sans, loaded by next/font, read from their CSS variables), the
 *          loaf and the win art from the site's own files (so the canvas stays clean for `toBlob`), the rounded card
 *          with its coin tint, dots and glow, and the rotated stamp and bubble tail. Also the PNG file the share
 *          buttons hand out. Nothing leaves the browser.
 * Version: 0.2.0 (the redesign: two themes, the tint, rotation; 0.1.0, the first card)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { asset } from "@/lib/base-path";
import type { Money } from "@/features/usdc/money";
import { cardLayout, SIZE, type CardInput, type Font, type Format, type Op, type Show, type Theme } from "./card-layout";
import { PALETTE } from "./card-parts";

/** Baked in the sack of flour, handing out the coin the baker won (the founder's art, 2026-11-13). */
export const ART: Record<Money, `/${string}`> = { SOL: "/mascot/win-sol.webp", USDC: "/mascot/win-usdc.webp" };

const RADIUS = 26;
const loaded = new Map<string, Promise<HTMLImageElement>>();

function image(src: string): Promise<HTMLImageElement> {
  let found = loaded.get(src);
  if (!found) {
    const img = new Image();
    img.src = src;
    found = img.decode().then(() => img);
    found.catch(() => loaded.delete(src));
    loaded.set(src, found);
  }
  return found;
}

function families(): Record<Font, string> {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string) => css.getPropertyValue(name).trim() || "sans-serif";
  return { display: read("--font-barlow"), body: read("--font-inter"), pixel: read("--font-pixel") };
}

const fontOf = (font: Font, size: number, weight: number, fam: Record<Font, string>) =>
  `${weight} ${size}px ${fam[font]}`;

/** The theme the site shows now: the card follows it. */
export const siteTheme = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

type Pics = Record<"loaf" | "art", HTMLImageElement>;

function background(ctx: CanvasRenderingContext2D, op: Extract<Op, { t: "card" }>) {
  const c = PALETTE[op.theme];
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, op.w, op.h);
  // CSS's linear-gradient(115deg): along the angle's direction, over the length that reaches both corners.
  const a = (115 * Math.PI) / 180;
  const [dx, dy] = [Math.sin(a), -Math.cos(a)];
  const half = (Math.abs(op.w * dx) + Math.abs(op.h * dy)) / 2;
  const tint = ctx.createLinearGradient(op.w / 2 - dx * half, op.h / 2 - dy * half, op.w / 2 + dx * half, op.h / 2 + dy * half);
  for (const [at, colour] of op.tint) tint.addColorStop(at, colour);
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, op.w, op.h);
  ctx.fillStyle = c.dot;
  for (let x = 15; x < op.w; x += 30)
    for (let y = 15; y < op.h; y += 30) {
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  const [gx, gy] = op.glow;
  const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, 380);
  glow.addColorStop(0, c.glow[0]);
  glow.addColorStop(0.4, c.glow[1]);
  glow.addColorStop(0.64, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(gx - 380, gy - 380, 760, 760);
}

function paint(ctx: CanvasRenderingContext2D, op: Op, fam: Record<Font, string>, pics: Pics) {
  switch (op.t) {
    case "card":
      return background(ctx, op);
    case "border":
      return;
    case "rect":
      ctx.beginPath();
      ctx.roundRect(op.x, op.y, op.w, op.h, op.r);
      if (op.fill) {
        ctx.fillStyle = op.fill;
        ctx.fill();
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = op.line ?? 2;
        ctx.stroke();
      }
      return;
    case "text":
      ctx.font = fontOf(op.font, op.size, op.weight, fam);
      ctx.fillStyle = op.color;
      ctx.textAlign = op.align;
      ctx.textBaseline = "alphabetic";
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${op.spacing}px`;
      ctx.fillText(op.text, op.x, op.y);
      return;
    case "image":
      ctx.drawImage(pics[op.src], op.x, op.y, op.w, op.h);
      return;
    case "rotate":
      ctx.save();
      ctx.translate(op.cx, op.cy);
      ctx.rotate((op.deg * Math.PI) / 180);
      ctx.translate(-op.cx, -op.cy);
      for (const inner of op.ops) paint(ctx, inner, fam, pics);
      ctx.restore();
  }
}

/** Paints the card on `canvas` at its real size, in `theme` (the page scales it down for the preview). */
export async function drawCard(canvas: HTMLCanvasElement, input: CardInput, show: Show, format: Format, theme: Theme) {
  const fam = families();
  const want = [fontOf("display", 40, 700, fam), fontOf("body", 20, 500, fam), fontOf("body", 20, 600, fam), fontOf("pixel", 16, 600, fam)];
  await Promise.all(want.map((f) => document.fonts.load(f).catch(() => [])));
  const [loaf, art] = await Promise.all([image(asset("/img/brot-loaf.webp")), image(asset(ART[input.coin]))]);
  const [W, H] = SIZE[format];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const measure = (value: string, size: number, font: Font, weight: number) => {
    ctx.font = fontOf(font, size, weight, fam);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    return ctx.measureText(value).width;
  };
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, RADIUS);
  ctx.clip();
  const ops = cardLayout(input, show, format, theme, measure);
  for (const op of ops) paint(ctx, op, fam, { loaf, art });
  ctx.restore();
  const edge = ops.find((op) => op.t === "border");
  if (edge && edge.t === "border") {
    ctx.beginPath();
    ctx.roundRect(0.75, 0.75, W - 1.5, H - 1.5, RADIUS);
    ctx.strokeStyle = edge.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

/** What `canvas` shows, as the PNG file the share buttons hand out; `null` when the browser cannot encode it. */
export async function canvasFile(canvas: HTMLCanvasElement, format: Format): Promise<File | null> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  return blob ? new File([blob], `brot-win-${format}.png`, { type: "image/png" }) : null;
}
