/**
 * Purpose: the sign-in POSTs' JSON body, read with a ceiling (a wallet or a signature is about a hundred bytes): a
 *          declared Content-Length above it, or one that is not a number, is refused before a byte is read; a body sent
 *          without one (chunked) is counted while it is read and dropped the moment it passes the ceiling, so an
 *          anonymous request never holds more than this in memory. A body that is not JSON reads as null, as before
 *          (respond.ts's jsonBody), and the sign-in refuses it in its own words.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */

/** The largest sign-in body read, in bytes. */
export const SIGN_IN_BODY_MAX = 4_096;

export type CappedBody = { ok: true; value: unknown } | { ok: false };

const parse = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
};

export async function cappedJson(request: Request, max: number = SIGN_IN_BODY_MAX): Promise<CappedBody> {
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d{1,15}$/.test(declared.trim()) || Number(declared.trim()) > max)) return { ok: false };
  if (!request.body) return { ok: true, value: null };
  const reader = request.body.getReader();
  const bytes = new Uint8Array(max);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > max) {
        await reader.cancel().catch(() => undefined);
        return { ok: false };
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } catch {
    return { ok: true, value: null };
  }
  return { ok: true, value: parse(bytes.subarray(0, size)) };
}
