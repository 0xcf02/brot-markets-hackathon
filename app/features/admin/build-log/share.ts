/**
 * Purpose: how the card leaves the panel. Neither X nor Instagram lets a web page attach an image to a new post, so:
 *          X opens its own composer (x.com/intent/post) with the caption, @brotmarkets and #buildinpublic already in
 *          it, after the card is put on the clipboard to paste (or downloaded when the browser refuses the copy);
 *          Instagram, which has no web composer, goes through the device's share sheet with the image and the caption
 *          where the browser can share files (phones), else the card is downloaded and the caption copied. Browser only.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
export const xIntentUrl = (caption: string) => `https://x.com/intent/post?text=${encodeURIComponent(caption)}`;

export function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The card on the clipboard as an image; false when the browser does not allow it. */
export async function copyImage(file: File): Promise<boolean> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": file })]);
    return true;
  } catch {
    return false;
  }
}

/** The browser can hand a file to the device's share sheet (phones, some desktops). */
export function canShareFile(file: File): boolean {
  return typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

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
