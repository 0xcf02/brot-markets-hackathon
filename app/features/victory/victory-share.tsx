/**
 * Purpose: "Share your win", inside the Victory Screen: the format (for X, 1200 × 630, or square), a live preview of
 *          the card drawn in the browser, the switches for what goes on it (the multiple always, the wallet never),
 *          the post text, and the actions: Post on X (the phone's share sheet with the picture, or X's composer with
 *          the picture on the clipboard to paste, as the build log does), Save image and Copy link. The switches
 *          decide the picture and the text alike. Nothing is sent to Brot.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { canShareFile, copyImage, copyText, download, xIntentUrl } from "@/features/admin/build-log/share";
import { DEFAULT_SHOW, type Format, type Show } from "./card-layout";
import { canvasFile, drawCard } from "./card-draw";
import { postText, SHARE } from "./copy";
import type { WinView } from "./present";

const onPhone = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

export function VictoryShare({ view, url }: { view: WinView; url: string }) {
  const [format, setFormat] = useState<Format>("wide");
  const [show, setShow] = useState<Show>(DEFAULT_SHOW);
  const [made, setMade] = useState<{ key: string; file: File | null } | null>(null);
  const [status, setStatus] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown: Show = { ...show, usd: show.usd && view.usd !== null };
  const text = postText(view.card, shown, url);
  const drawn = `${format}:${shown.question}:${shown.amount}:${shown.usd}:${shown.entry}:${JSON.stringify(view.card)}`;
  // The file of the picture now on screen; while it is redrawn, none.
  const file = made?.key === drawn ? made.file : null;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let live = true;
    const [fmt, q, a, u, e] = drawn.split(":");
    const want = { question: q === "true", amount: a === "true", usd: u === "true", entry: e === "true" };
    drawCard(el, view.card, want, fmt as Format, view.money)
      .then(() => canvasFile(el, fmt as Format))
      .then((png) => live && setMade({ key: drawn, file: png }))
      .catch(() => live && setStatus(SHARE.noImage));
    return () => {
      live = false;
    };
  }, [drawn, view.card, view.money]);

  const onX = async () => {
    if (!file) return setStatus(SHARE.drawing);
    if (onPhone() && canShareFile(file)) {
      try {
        await navigator.share({ files: [file], text });
        return setStatus(SHARE.shared);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    const copied = await copyImage(file);
    if (!copied) download(file);
    setStatus(copied ? SHARE.xHint : SHARE.xSaved);
    window.open(xIntentUrl(text), "_blank", "noopener,noreferrer");
  };
  const onCopy = async () => setStatus((await copyText(url)) ? SHARE.linkCopied : SHARE.linkNotCopied);

  return (
    <section className="vs-share" aria-labelledby="vs-share-title">
      <div className="vs-share-head">
        <h3 id="vs-share-title">{SHARE.title}</h3>
        <Segmented
          items={SHARE.formats}
          value={format}
          onChange={(id) => setFormat(id as Format)}
          label={SHARE.format}
        />
      </div>
      <canvas ref={canvas} className="vs-canvas" role="img" aria-label={SHARE.preview} />
      <fieldset className="vs-switches">
        <legend>{SHARE.legend}</legend>
        <p className="vs-fixed">{SHARE.fixed(view.multiple)}</p>
        <div className="vs-sw-grid">
          {SHARE.switches(view.money)
            .filter((s) => !s.solOnly || view.usd !== null)
            .map((s) => (
              <label key={s.key} className="vs-sw">
                <input
                  type="checkbox"
                  role="switch"
                  checked={show[s.key]}
                  onChange={(event) => setShow({ ...show, [s.key]: event.target.checked })}
                />
                <span className="vs-sw-ui" aria-hidden="true" />
                <span>
                  <b>{s.title}</b>
                  <small>{s.hint}</small>
                </span>
              </label>
            ))}
        </div>
      </fieldset>
      <details className="vs-post-box">
        <summary>{SHARE.postText}</summary>
        <pre className="vs-post">{text}</pre>
      </details>
      <div className="vs-actions">
        <Button onClick={() => void onX()} disabled={!file}>
          {SHARE.postX}
        </Button>
        <Button variant="secondary" onClick={() => file && download(file)} disabled={!file}>
          {SHARE.save}
        </Button>
        <Button variant="quiet" onClick={() => void onCopy()}>
          {SHARE.copyLink}
        </Button>
      </div>
      {status ? (
        <p className="vs-status" role="status">
          {status}
        </p>
      ) : null}
    </section>
  );
}
