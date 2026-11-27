/**
 * Purpose: "Share your win", inside the Victory Screen, as the founder's redesign draws it (2026-11-13): the format
 *          (for X, 1200 × 630, or square), a live preview of the card drawn in the browser in the site's theme, chips
 *          for what goes on it (the multiple always, the wallet never), the post text behind a caret, and the actions
 *          in a bar fixed at the bottom: Post on X, Save image and Copy link. Since 2026-11-16 (the founder: the
 *          picture shows in the post with nothing to press) the link the post and Copy link carry is the campaign's
 *          link naming this win and the chips (share-link.ts): X shows, under the text, the card the server draws from
 *          the chain's record of the win (card-server.tsx) as the link's preview. Post on X opens X's composer with the
 *          text, on a computer and a phone alike; Save image saves the browser's own picture. Nothing is sent to Brot
 *          but the link X reads. The design's referral QR waits for the site's referral link (the founder, 2026-11-13).
 * Version: 0.4.0 (the shared link and its preview; 0.3.0, a paste step; 0.2.0, the redesign; 0.1.0, the first panel)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useRef, useState } from "react";

import { copyText, download, xIntentUrl } from "@/lib/share";
import { DEFAULT_SHOW, type Format, type Show, type Theme } from "./card-layout";
import { canvasFile, drawCard, siteTheme } from "./card-draw";
import { postText, SHARE } from "./copy";
import type { WinView } from "./present";
import { flagsOf, shareUrlOf } from "./share-link";

export function VictoryShare({ view, url }: { view: WinView; url: string }) {
  const [format, setFormat] = useState<Format>("wide");
  const [show, setShow] = useState<Show>(DEFAULT_SHOW);
  const [made, setMade] = useState<{ key: string; file: File | null } | null>(null);
  const [status, setStatus] = useState("");
  const [postOpen, setPostOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown: Show = { ...show, usd: show.usd && view.usd !== null };
  const theme: Theme = typeof document === "undefined" ? "dark" : siteTheme();
  // The campaign's link (`url`, https) naming this win and what shows on its picture: X draws the preview from it.
  const link = view.shareKey ? shareUrlOf(url, view.shareKey, flagsOf(shown, theme)) : url;
  const text = postText(view.card, shown, link);
  const drawn = `${format}:${theme}:${shown.question}:${shown.amount}:${shown.usd}:${shown.entry}:${JSON.stringify(view.card)}`;
  // The file of the picture now on screen; while it is redrawn, none.
  const file = made?.key === drawn ? made.file : null;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let live = true;
    const [fmt, th, q, a, u, e] = drawn.split(":");
    const want = { question: q === "true", amount: a === "true", usd: u === "true", entry: e === "true" };
    drawCard(el, view.card, want, fmt as Format, th as Theme)
      .then(() => canvasFile(el, fmt as Format))
      .then((png) => live && setMade({ key: drawn, file: png }))
      .catch(() => live && setStatus(SHARE.noImage));
    return () => {
      live = false;
    };
  }, [drawn, view.card]);

  const onCopy = async () => {
    if (!(await copyText(link))) return setStatus(SHARE.linkNotCopied);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <section className="vs-share" aria-labelledby="vs-share-title">
      <div className="vs-share-head">
        <h3 id="vs-share-title">{SHARE.title}</h3>
        <div className="vs-seg" role="group" aria-label={SHARE.format}>
          {SHARE.formats.map((f) => (
            <button key={f.id} type="button" aria-pressed={format === f.id} onClick={() => setFormat(f.id as Format)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <canvas ref={canvas} className={`vs-canvas vs-canvas-${format}`} role="img" aria-label={SHARE.preview} />
      <div className="vs-chips-box">
        <p className="vs-fixed">{SHARE.legend}</p>
        {view.shareNote ? <p className="vs-fixed">{view.shareNote}</p> : null}
        <div className="vs-chips">
          {SHARE.chips()
            .filter((chip) => !chip.solOnly || view.usd !== null)
            .map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="vs-chip"
                aria-pressed={show[chip.key]}
                onClick={() => setShow({ ...show, [chip.key]: !show[chip.key] })}
              >
                <span aria-hidden="true">{show[chip.key] ? "✓" : ""}</span>
                {chip.label}
              </button>
            ))}
        </div>
      </div>
      <div className="vs-post-box">
        <button type="button" aria-expanded={postOpen} onClick={() => setPostOpen(!postOpen)}>
          <span aria-hidden="true">▸</span>
          {SHARE.postText}
        </button>
        {postOpen ? <textarea readOnly value={text} className="vs-post" /> : null}
      </div>
      {status ? (
        <p className="vs-status" role="status">
          {status}
        </p>
      ) : null}
      <div className="vs-bar">
        <button
          type="button"
          className="vs-x"
          onClick={() => window.open(xIntentUrl(text), "_blank", "noopener,noreferrer")}
        >
          {SHARE.postX}
        </button>
        <button type="button" className="vs-save" onClick={() => file && download(file)} disabled={!file}>
          {SHARE.save}
        </button>
        <button type="button" className="vs-link" onClick={() => void onCopy()}>
          {copied ? SHARE.copied : SHARE.copyLink}
        </button>
      </div>
    </section>
  );
}
