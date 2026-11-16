/**
 * Purpose: "Share your win", inside the Victory Screen, as the founder's redesign draws it (2026-11-13): the format
 *          (for X, 1200 × 630, or square), a live preview of the card drawn in the browser in the site's theme, chips
 *          for what goes on it (the multiple always, the wallet never), the post text behind a caret, and the actions
 *          in a bar fixed at the bottom: Post on X (the phone's share sheet with the picture; elsewhere the picture is
 *          copied, saved or shown, and a step in the bar says how to add it before X opens, x-step.tsx), Save image and
 *          Copy link. The chips decide the picture and the text alike. Nothing is sent to Brot. The design's referral
 *          QR waits for the site's referral link (the founder, 2026-11-13).
 * Version: 0.3.0 (the step before X, so the image goes in the post; 0.2.0, the redesign; 0.1.0, the first panel)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useRef, useState } from "react";

import { canShareFile, copyImage, copyText, download } from "@/features/admin/build-log/share";
import { DEFAULT_SHOW, type Format, type Show, type Theme } from "./card-layout";
import { canvasFile, drawCard, siteTheme } from "./card-draw";
import { postText, SHARE } from "./copy";
import type { WinView } from "./present";
import { XStep, type XStepState } from "./x-step";

const onPhone = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

export function VictoryShare({ view, url }: { view: WinView; url: string }) {
  const [format, setFormat] = useState<Format>("wide");
  const [show, setShow] = useState<Show>(DEFAULT_SHOW);
  const [made, setMade] = useState<{ key: string; file: File | null } | null>(null);
  const [status, setStatus] = useState("");
  const [postOpen, setPostOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [step, setStep] = useState<XStepState | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown: Show = { ...show, usd: show.usd && view.usd !== null };
  const text = postText(view.card, shown, url);
  const theme: Theme = typeof document === "undefined" ? "dark" : siteTheme();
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

  // The picture goes with the person (x-step.tsx): the phone's share sheet hands it to X's app; elsewhere it is copied
  // (or saved, or shown to save) and the step says how to add it before X opens.
  const onX = async () => {
    if (!file) return;
    const phone = onPhone();
    if (phone && canShareFile(file)) {
      try {
        await navigator.share({ files: [file], text });
        return setStatus(SHARE.shared);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    setStatus("");
    if (await copyImage(file)) return setStep({ way: "paste", phone, file });
    if (phone) return setStep({ way: "hold", phone, file });
    download(file);
    setStep({ way: "pick", phone, file });
  };
  // Another format or chip makes another picture: the step goes, and Post on X copies the new one.
  const pick = (change: () => void) => {
    change();
    setStep(null);
  };
  const onCopy = async () => {
    if (!(await copyText(url))) return setStatus(SHARE.linkNotCopied);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <section className="vs-share" aria-labelledby="vs-share-title">
      <div className="vs-share-head">
        <h3 id="vs-share-title">{SHARE.title}</h3>
        <div className="vs-seg" role="group" aria-label={SHARE.format}>
          {SHARE.formats.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={format === f.id}
              onClick={() => pick(() => setFormat(f.id as Format))}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <canvas ref={canvas} className={`vs-canvas vs-canvas-${format}`} role="img" aria-label={SHARE.preview} />
      <div className="vs-chips-box">
        <p className="vs-fixed">{SHARE.legend}</p>
        <div className="vs-chips">
          {SHARE.chips()
            .filter((chip) => !chip.solOnly || view.usd !== null)
            .map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="vs-chip"
                aria-pressed={show[chip.key]}
                onClick={() => pick(() => setShow({ ...show, [chip.key]: !show[chip.key] }))}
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
        {step ? (
          <XStep step={step} text={text} onClose={() => setStep(null)} />
        ) : (
          <>
            <button type="button" className="vs-x" onClick={() => void onX()} disabled={!file}>
              {SHARE.postX}
            </button>
            <button type="button" className="vs-save" onClick={() => file && download(file)} disabled={!file}>
              {SHARE.save}
            </button>
            <button type="button" className="vs-link" onClick={() => void onCopy()}>
              {copied ? SHARE.copied : SHARE.copyLink}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
