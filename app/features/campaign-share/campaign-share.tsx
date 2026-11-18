/**
 * Purpose: the campaign page's Share (2026-11-17), where the approved design puts it (prototype-lab/campaigns,
 *          campaign-head.js: the icon at the end of the header's top line, `.cp-tools`, opening a menu): Post on X opens
 *          X's composer with the question and the link; Copy link copies the link; and on a touch screen whose browser
 *          offers it, "Share to an app" opens the device's share sheet (Telegram, WhatsApp and the rest) with the same
 *          two. The link and the sheet are read only once the menu opens, so the server renders the button alone.
 *          Nothing is sent to Brot: X's composer is a plain link, the copy and the sheet stay on the device, and the
 *          page loads no X script or widget (K-10). The pages decide where it shows (none on an unlisted campaign).
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the campaign page's Share, 2026-11-17)
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Share, Share2 } from "lucide-react";

import { useToast } from "@/components/toast";
import { BASE_PATH } from "@/lib/base-path";
import { copyText, shareLink, sheetOfferedHere } from "@/lib/share";
import { CAMPAIGN_SHARE as T } from "./copy";
import { campaignLink, sheetDataOf, xPostUrl } from "./share-text";

/** `opening`: a closed campaign's own, so its link keeps naming it once the id carries a new campaign. */
export function CampaignShare({
  id,
  question,
  opening = null,
}: {
  id: string;
  question: string;
  opening?: number | null;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLAnchorElement>(null);
  const toast = useToast();
  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const away = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  // Read in the browser only: the menu never renders on the server.
  const link = open ? campaignLink(window.location.origin, BASE_PATH, id, opening) : "";
  const data = sheetDataOf(question, link);
  const sheet = open && sheetOfferedHere(data);
  const close = () => setOpen(false);
  // Each runs inside the click, so the browser lets it copy or open the sheet.
  const onCopy = async () => {
    close();
    const ok = await copyText(link);
    toast(ok ? { kind: "success", title: T.copied } : { kind: "error", title: T.copyBlocked });
  };
  const onSheet = async () => {
    close();
    if ((await shareLink(data)) === "failed") toast({ kind: "error", title: T.sheetFailed });
  };

  return (
    <span ref={box} className="cp-tools">
      <button
        ref={button}
        type="button"
        className="cp-tool"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={T.label}
        title={T.label}
        data-testid="campaign-share"
        onClick={() => setOpen((was) => !was)}
      >
        <Share2 className="size-4" aria-hidden="true" />
      </button>
      {open ? (
        <div className="menu" role="menu" aria-label={T.label}>
          <a
            ref={first}
            role="menuitem"
            href={xPostUrl(question, link)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={close}
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            {T.postX}
          </a>
          <button role="menuitem" type="button" onClick={() => void onCopy()}>
            <Copy className="size-4" aria-hidden="true" />
            {T.copyLink}
          </button>
          {sheet ? (
            <button role="menuitem" type="button" onClick={() => void onSheet()}>
              <Share className="size-4" aria-hidden="true" />
              {T.sheet}
            </button>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
