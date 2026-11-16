/**
 * Purpose: the win card drawn on the site's server (2026-11-16, the founder: the X post carries the campaign's link and
 *          the win's picture shows by itself), from the same layout as the browser's card (card-layout.ts) and its
 *          operations painted as next/og's absolutely placed boxes instead of a canvas (card-draw.ts): the tinted
 *          ground with its dots and glow, the rectangles (a stroke is centred on the edge, as the canvas strokes it),
 *          the text on the layout's baseline (og-font.ts), the loaf and the art (PNG copies in app/assets/og), and the
 *          rotated stamp and bubble tail. Always the wide format (1200 × 630, X's large card) and square cornered (X
 *          rounds its own). Sprint 34 kept share cards in the browser; this one is drawn on the server because a link
 *          can only carry a picture a server answers for, and it is drawn only from the chain's record of the win.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { ImageResponse } from "next/og";

import { cardLayout, SIZE, type CardInput, type Op, type Show, type Theme } from "./card-layout";
import { PALETTE } from "./card-parts";
import { cardFonts, FAMILY, type CardFonts } from "./og-font";

const [W, H] = SIZE.wide;
type Pics = Record<"loaf" | "art", string>;

const pictures = new Map<string, string>();
function picture(dir: string, file: string): string {
  let found = pictures.get(file);
  if (!found) {
    found = `data:image/png;base64,${readFileSync(join(dir, file)).toString("base64")}`;
    pictures.set(file, found);
  }
  return found;
}

/** A canvas `roundRect` radius (one value, or one to four) as CSS corners, grown by `grow` (a centred stroke). */
function corners(r: number | number[], grow: number): Record<string, number> {
  const list = Array.isArray(r) ? r : [r];
  const [tl, tr, br, bl] =
    list.length === 1
      ? [list[0], list[0], list[0], list[0]]
      : list.length === 2
        ? [list[0], list[1], list[0], list[1]]
        : list.length === 3
          ? [list[0], list[1], list[2], list[1]]
          : list;
  const g = (v: number | undefined) => (v ?? 0) + (v ? grow : 0);
  return {
    borderTopLeftRadius: g(tl),
    borderTopRightRadius: g(tr),
    borderBottomRightRadius: g(br),
    borderBottomLeftRadius: g(bl),
  };
}

function ground(op: Extract<Op, { t: "card" }>): ReactNode[] {
  const c = PALETTE[op.theme];
  const tint = op.tint.map(([at, colour]) => `${colour} ${at * 100}%`).join(", ");
  const [gx, gy] = op.glow;
  return [
    <div
      key="bg"
      style={{ position: "absolute", left: 0, top: 0, width: W, height: H, display: "flex", backgroundColor: c.bg }}
    />,
    <div
      key="tint"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: W,
        height: H,
        display: "flex",
        backgroundImage: `linear-gradient(115deg, ${tint})`,
      }}
    />,
    <div
      key="dots"
      style={{
        ...{ position: "absolute", left: 0, top: 0, width: W, height: H, display: "flex" },
        ...{
          backgroundImage: `radial-gradient(circle at 15px 15px, ${c.dot} 1.4px, transparent 1.6px)`,
          backgroundSize: "30px 30px",
        },
      }}
    />,
    <div
      key="glow"
      style={{
        ...{ position: "absolute", left: gx - 380, top: gy - 380, width: 760, height: 760, display: "flex" },
        backgroundImage: `radial-gradient(circle at 380px 380px, ${c.glow[0]} 0px, ${c.glow[1]} 152px, rgba(255, 255, 255, 0) 243px)`,
      }}
    />,
  ];
}

function paint(op: Op, k: string, fonts: CardFonts, pics: Pics): ReactNode {
  switch (op.t) {
    case "card":
      return ground(op);
    case "border":
      return null;
    case "rect": {
      const line = op.stroke ? (op.line ?? 2) : 0;
      return (
        <div
          key={k}
          style={{
            ...{ position: "absolute", display: "flex", left: op.x - line / 2, top: op.y - line / 2 },
            ...{ width: op.w + line, height: op.h + line, backgroundColor: op.fill ?? "transparent" },
            ...(op.stroke ? { border: `${line}px solid ${op.stroke}` } : {}),
            ...corners(op.r, line / 2),
          }}
        />
      );
    }
    case "text": {
      const { above, height } = fonts.box(op.font, op.weight, op.size);
      // Right and centred text keep their edge or centre by aligning in a wide box, as the canvas aligns at `x`.
      const [left, width] = op.align === "left" ? [op.x, W] : op.align === "right" ? [op.x - W, W] : [op.x - W / 2, W];
      const justify = op.align === "left" ? "flex-start" : op.align === "right" ? "flex-end" : "center";
      return (
        <div
          key={k}
          style={{
            ...{
              position: "absolute",
              display: "flex",
              left,
              top: op.y - above,
              width,
              height,
              justifyContent: justify,
            },
            ...{ fontFamily: FAMILY[op.font], fontSize: op.size, fontWeight: op.weight, lineHeight: `${height}px` },
            ...{ color: op.color, letterSpacing: op.spacing, whiteSpace: "nowrap" },
          }}
        >
          {op.text}
        </div>
      );
    }
    case "image":
      // eslint-disable-next-line @next/next/no-img-element -- next/og draws plain img elements, never next/image
      return (
        <img
          key={k}
          src={pics[op.src]}
          width={op.w}
          height={op.h}
          alt=""
          style={{ position: "absolute", left: op.x, top: op.y }}
        />
      );
    case "rotate":
      return (
        <div
          key={k}
          style={{
            ...{ position: "absolute", display: "flex", left: 0, top: 0, width: W, height: H },
            ...{ transform: `rotate(${op.deg}deg)`, transformOrigin: `${op.cx}px ${op.cy}px` },
          }}
        >
          {op.ops.map((inner, i) => paint(inner, `${k}.${i}`, fonts, pics))}
        </div>
      );
  }
}

/** The card as a PNG answer (1200 × 630), from `dir`'s fonts and pictures. */
export function renderWinCard(input: CardInput, show: Show, theme: Theme, dir = join(process.cwd(), "assets", "og")) {
  const fonts = cardFonts(dir);
  const pics: Pics = {
    loaf: picture(dir, "brot-loaf.png"),
    art: picture(dir, input.coin === "USDC" ? "win-usdc.png" : "win-sol.png"),
  };
  const ops = cardLayout(input, show, "wide", theme, fonts.measure);
  return new ImageResponse(
    <div style={{ position: "relative", display: "flex", width: W, height: H, overflow: "hidden" }}>
      {ops.map((op, i) => paint(op, String(i), fonts, pics))}
    </div>,
    { width: W, height: H, fonts: fonts.og },
  );
}
