/**
 * Purpose: how something leaves the site by the visitor's own hand, in one place for every feature that shares: the
 *          build log's card, the Victory Screen's win and the campaign page's Share (2026-11-17). X opens its own
 *          composer with the text (x.com/intent/post: a plain link, no X script or widget, K-10); the clipboard takes a
 *          text or an image; a file is saved; and the device's share sheet takes a file or a link where the browser
 *          offers it. Nothing here sends anything to Brot. Browser only, but for `xIntentUrl` and `sheetOffered`, pure.
 *          Moved from features/admin/build-log/share.ts, whose Instagram path stays there.
 * Version: 0.2.0 (one shared place, with the share sheet for a link; 0.1.0, the build log's)
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06); the campaign page's Share (2026-11-17)
 */
export const xIntentUrl = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`;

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

export type SheetData = { title: string; text: string; url: string };
type SheetNavigator = { share?: unknown; canShare?: (data: SheetData) => boolean };

/**
 * Whether the device's share sheet is offered for a link: the browser has one (`navigator.share`), takes this link
 * (`canShare`, where it exists), and the screen is a touch screen (`coarse`: a phone or a tablet, the TWA included).
 * A computer keeps Post on X and Copy link only. Pure: the caller hands it the navigator and the pointer query.
 */
export const sheetOffered = (nav: SheetNavigator | undefined, coarse: boolean, data: SheetData): boolean =>
  coarse && typeof nav?.share === "function" && (typeof nav.canShare !== "function" || nav.canShare(data));

/** `sheetOffered` for this browser, now. */
export const sheetOfferedHere = (data: SheetData): boolean =>
  typeof navigator !== "undefined" &&
  typeof matchMedia === "function" &&
  sheetOffered(navigator, matchMedia("(pointer: coarse)").matches, data);

export type SheetOutcome = "shared" | "cancelled" | "failed";

/** Opens the device's share sheet with the link; "cancelled" when the visitor closes it, "failed" when it never opened. */
export async function shareLink(data: SheetData): Promise<SheetOutcome> {
  try {
    await navigator.share(data);
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
  }
}
