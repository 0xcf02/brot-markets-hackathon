/**
 * Purpose: the win card painted on a canvas in the browser (card-layout.ts says what, this says how): the site's own
 *          fonts (Barlow Condensed and Inter, which next/font already loaded, read from their CSS variables), the
 *          loaf and the win art from the site's own files (so the canvas stays clean for `toBlob`), the dark ground
 *          with its glow and dots. Also the PNG file the share buttons hand out. Nothing leaves the browser.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { asset } from "@/lib/base-path";
import type { Money } from "@/features/usdc/money";
import { cardLayout, SIZE, type CardInput, type Font, type Format, type Op, type Show } from "./card-layout";
import { COLOR } from "./card-parts";

/** Baked in the sack of flour, handing out the coin the baker won (Ronaldo's art, 2026-11-13). */
export const ART: Record<Money, `/${string}`> = { SOL: "/mascot/win-sol.webp", USDC: "/mascot/win-usdc.webp" };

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
  const display = css.getPropertyValue("--font-barlow").trim();
  const body = css.getPropertyValue("--font-inter").trim();
  return { display: display || "sans-serif", body: body || "sans-serif" };
}

const fontOf = (font: Font, size: number, weight: number, fam: Record<Font, string>) =>
  `${weight} ${size}px ${fam[font]}`;

function paint(ctx: CanvasRenderingContext2D, op: Op, fam: Record<Font, string>, art: Record<"loaf" | "art", HTMLImageElement>) {
  switch (op.t) {
    case "bg": {
      ctx.fillStyle = COLOR.bg;
      ctx.fillRect(0, 0, op.w, op.h);
      const glow = ctx.createRadialGradient(op.w * 0.78, op.h * 0.55, 0, op.w * 0.78, op.h * 0.55, op.w * 0.55);
      glow.addColorStop(0, "rgba(238, 165, 70, 0.2)");
      glow.addColorStop(1, "rgba(238, 165, 70, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, op.w, op.h);
      ctx.fillStyle = "rgba(150, 175, 235, 0.16)";
      for (let x = 16; x < op.w; x += 32)
        for (let y = 16; y < op.h; y += 32) {
          ctx.beginPath();
          ctx.arc(x, y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      return;
    }
    case "rect":
      ctx.beginPath();
      ctx.roundRect(op.x, op.y, op.w, op.h, op.r);
      if (op.fill) {
        ctx.fillStyle = op.fill;
        ctx.fill();
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = 2;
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
      ctx.save();
      if (op.src === "art") {
        ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
        ctx.shadowBlur = 30;
        ctx.shadowOffsetY = 18;
      }
      ctx.drawImage(art[op.src], op.x, op.y, op.w, op.h);
      ctx.restore();
  }
}

/** Paints the card on `canvas` at its real size (the page scales it down for the preview). */
export async function drawCard(canvas: HTMLCanvasElement, input: CardInput, show: Show, format: Format, money: Money) {
  const fam = families();
  await Promise.all(
    [fontOf("display", 40, 700, fam), fontOf("body", 20, 600, fam), fontOf("body", 20, 400, fam)].map((f) =>
      document.fonts.load(f).catch(() => []),
    ),
  );
  const [loaf, art] = await Promise.all([image(asset("/img/brot-loaf.webp")), image(asset(ART[money]))]);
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
  for (const op of cardLayout(input, show, format, measure)) paint(ctx, op, fam, { loaf, art });
}

/** What `canvas` shows, as the PNG file the share buttons hand out; `null` when the browser cannot encode it. */
export async function canvasFile(canvas: HTMLCanvasElement, format: Format): Promise<File | null> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  return blob ? new File([blob], `brot-win-${format}.png`, { type: "image/png" }) : null;
}
