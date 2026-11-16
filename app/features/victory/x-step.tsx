/**
 * Purpose: the step between the Victory Screen and X's composer (the founder, 2026-11-16: the image, not only the text
 *          and the link). X's post link carries text only, and no web page can attach a picture to a post, so the
 *          picture travels with the person: on a computer it is put on the clipboard (saved to the downloads when the
 *          browser refuses) and this step says how to add it before X opens, since X opens in another tab where nothing
 *          of ours shows; on a phone whose browser cannot hand the picture to the share sheet (a wallet's own browser),
 *          the picture is shown here to press and hold. "Open X" then opens the composer with the post text, and the
 *          step stays in place of the bar's buttons until closed, to read again on the way back.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useRef, useState } from "react";

import { xIntentUrl } from "@/features/admin/build-log/share";
import { SHARE } from "./copy";

/** How the picture reaches the post: pasted from the clipboard, picked from the downloads, or saved by a long press. */
export type XWay = "paste" | "pick" | "hold";
export type XStepState = { way: XWay; phone: boolean; file: File };

const keys = () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘V" : "Ctrl+V");

export function XStep({ step, text, onClose }: { step: XStepState; text: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // The picture to press and hold, as a data URL (the CSP's `img-src` takes `data:`): nothing to revoke afterwards.
  const [read, setRead] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (step.way !== "hold") return;
    let live = true;
    const reader = new FileReader();
    reader.onload = () => live && setRead({ file: step.file, url: String(reader.result) });
    reader.readAsDataURL(step.file);
    return () => {
      live = false;
    };
  }, [step]);
  const picture = step.way === "hold" && read?.file === step.file ? read.url : null;
  // On a phone the sheet scrolls: the whole step comes into view, again once its picture is in.
  useEffect(() => {
    // Newer browsers return a promise from it: nothing to wait for, and an effect returns no promise.
    void box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [step, picture]);
  const words = SHARE.step[step.way];
  return (
    <div ref={box} className="vs-xstep" role="status">
      <p className="vs-xstep-head">{words.head}</p>
      <p>{words.body(step.phone ? null : keys())}</p>
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element -- the picture drawn in this page, a data URL: nothing to optimize
        <img src={picture} alt={SHARE.preview} className="vs-xstep-img" />
      ) : null}
      <div className="vs-xstep-go">
        <button
          type="button"
          className="vs-x"
          onClick={() => window.open(xIntentUrl(text), "_blank", "noopener,noreferrer")}
        >
          {SHARE.openX}
        </button>
        <button type="button" className="vs-save" onClick={onClose}>
          {SHARE.close}
        </button>
      </div>
    </div>
  );
}
