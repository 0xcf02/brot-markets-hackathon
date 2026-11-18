/**
 * Purpose: the card as it will be posted, drawn on a canvas a quarter of a second after the form stops changing, and
 *          the four ways out: Post on X (the card copied, X's composer opened with the caption), Instagram (the share
 *          sheet, or the card downloaded and the caption copied), Download PNG and Copy caption; plus the caption as
 *          text, so what goes out with the image is read before it goes.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { canShareFile, copyImage, copyText, download, xIntentUrl } from "@/lib/share";
import type { CardModel } from "./card-model";
import { SHARE } from "./copy";
import { cardFile, drawCard } from "./draw-card";
import { shareToInstagram } from "./share";

export function CardPreview({ model, week }: { model: CardModel; week: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // The PNG with the card it was drawn from: one drawn from an older card is not the card shown, so it is not offered.
  const [drawn, setDrawn] = useState<{ from: CardModel; file: File | null } | null>(null);
  const file = drawn?.from === model ? drawn.file : null;
  const [status, setStatus] = useState<string>("");

  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const el = canvas.current;
      if (!el) return;
      await drawCard(el, model);
      const made = await cardFile(el, week);
      if (live) setDrawn({ from: model, file: made });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [model, week]);

  const onX = async () => {
    if (!file) return setStatus(SHARE.notReady);
    const copied = await copyImage(file);
    if (!copied) download(file);
    setStatus(copied ? SHARE.xHint : SHARE.noClipboard);
    window.open(xIntentUrl(model.caption), "_blank", "noopener,noreferrer");
  };

  const onInstagram = async () => {
    if (!file) return setStatus(SHARE.notReady);
    const outcome = await shareToInstagram(file, model.caption);
    setStatus(outcome === "downloaded" ? SHARE.instagramDesktop : outcome === "shared" ? SHARE.instagramPhone : "");
  };

  const onCaption = async () => setStatus((await copyText(model.caption)) ? SHARE.copied : SHARE.captionNotCopied);

  return (
    <Card as="section" className="flex min-w-0 flex-col gap-3 p-4" data-testid="build-log-preview">
      <canvas
        ref={canvas}
        width={1080}
        height={1350}
        className="h-auto w-full max-w-[432px] self-center rounded-md border border-line"
        aria-label={`The week ${week} card`}
        role="img"
      />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void onX()} disabled={!file} data-testid="build-log-x">
          {SHARE.x}
        </Button>
        <Button variant="secondary" onClick={() => void onInstagram()} disabled={!file} data-testid="build-log-ig">
          {SHARE.instagram}
        </Button>
        <Button variant="secondary" onClick={() => file && download(file)} disabled={!file}>
          {SHARE.download}
        </Button>
        <Button variant="quiet" onClick={() => void onCaption()}>
          {SHARE.copyCaption}
        </Button>
      </div>
      <p className="m-0 min-h-4 text-xs text-muted" aria-live="polite">
        {status || (file && canShareFile(file) ? SHARE.instagramPhone : SHARE.xHint)}
      </p>
      <pre
        className="m-0 whitespace-pre-wrap rounded-sm border border-line bg-bg p-3 text-[12.5px] text-muted"
        data-testid="build-log-caption"
      >
        {model.caption}
      </pre>
    </Card>
  );
}
