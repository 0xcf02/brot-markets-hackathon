/**
 * Purpose: how the card leaves the panel. Neither X nor Instagram lets a web page attach an image to a new post, so:
 *          X opens its own composer (x.com/intent/post) with the caption, @brotmarkets and #buildinpublic already in
 *          it, after the card is put on the clipboard to paste (or downloaded when the browser refuses the copy);
 *          Instagram, which has no web composer, goes through the device's share sheet with the image and the caption
 *          where the browser can share files (phones), else the card is downloaded and the caption copied. Browser only.
 *          The helpers every sharing feature uses (X's composer, the clipboard, a download) live in lib/share.ts since
 *          2026-11-17; the Instagram path, the build log's own, stays here.
 * Version: 0.2.0 (the shared helpers moved to lib/share.ts; 0.1.0, the first)
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { canShareFile, copyText, download } from "@/lib/share";

export type ShareOutcome = "shared" | "cancelled" | "downloaded";

/** The share sheet with the card and the caption, else the card downloaded and the caption copied. */
export async function shareToInstagram(file: File, caption: string): Promise<ShareOutcome> {
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file], text: caption });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  download(file);
  await copyText(caption);
  return "downloaded";
}
