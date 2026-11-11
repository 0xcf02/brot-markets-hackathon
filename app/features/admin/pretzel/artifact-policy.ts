/**
 * Purpose: the policy an artifact's file is served under on the site (PRETZEL-F3.md §3, "Pages are closed"): the same
 *          closed policy Pretzel sends (no network, inline style and script, images, media and fonts only as data),
 *          `sandbox allow-scripts` so a pitch page runs in an origin of its own that cannot read the panel or its
 *          cookie, and framed by the panel's own pages only. next.config.ts sets it for the file's path (the site's
 *          own policy forbids every frame) and artifact-file.ts sends it too. No dependency: next.config.ts imports it.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */

/** The path of an artifact's file under the site's base path, as next.config.ts matches it. */
export const ARTIFACT_FILE_SOURCE = "/admin/pretzel-api/artifacts/:id/file";

export const ARTIFACT_FILE_CSP = [
  "default-src 'none'",
  "img-src data:",
  "media-src data:",
  "font-src data:",
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  "sandbox allow-scripts",
].join("; ");
