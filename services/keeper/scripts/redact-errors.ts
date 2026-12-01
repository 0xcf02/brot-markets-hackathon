/**
 * Purpose: what a keeper script prints when it fails (Sprint 53's fix round, red team M5): an uncaught error of a script run by a person must NEVER carry the
 *          RPC URL, its host or its key. Bun prints a rejected `fetch` with its fields (`path: "http://...?api-key=..."`), and a person pastes that output into
 *          a chat to ask for help. `installRedactingHandler()`, called first by every script that takes an RPC URL, handles an uncaught error and an unhandled
 *          rejection: one line, the error's name and its MESSAGE only (never its fields, its cause or its stack), every URL in it replaced by `<url>` and every
 *          `key=value` that names a key, a token or a secret cut to `<redacted>`, exit code 1. Nothing here reads a URL: it only cleans what an error says.
 *          Since 0.2.0 the services' own boot uses it too (Sprint 53's carried lows: the keeper's and the indexer's `main.ts` printed the fetch error's
 *          `path` when the RPC failed at start, a bare run with no launcher to cut it): a service names itself and keeps its stack (`describeWithStack`),
 *          redacted the same way, so a crash in the journal still says where. A Bearer token is cut too (0.1.0 cut the word "Bearer" and kept the token).
 * Version: 0.2.0 (the services' boot, the stack, the Bearer token; 0.1.0)
 * Sprint:  53 (lane qs: the fix round); 53's carried lows, worked ahead of Sprint 54
 */

/** `text` with every URL, every Bearer token and every key-shaped value removed. */
export function redact(text: string): string {
  return text
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]*/gi, "<url>")
    .replace(/\b(bearer)(\s+)[^\s&"',;]+/gi, "$1$2<redacted>")
    .replace(/\b(api[-_]?key|key|token|secret|auth|authorization|bearer)(\s*[=:]\s*)[^\s&"',;]+/gi, "$1$2<redacted>");
}

/** The one line an error is told as: its name and message, redacted. */
export function describeError(error: unknown): string {
  const name = error instanceof Error ? error.name : "Error";
  const message = error instanceof Error ? error.message : String(error);
  return `${name}: ${redact(message)}`;
}

/** A service's crash: the error's stack (its name, message and frames), redacted; never its fields or its cause. No stack: the one line. */
export function describeWithStack(error: unknown): string {
  return error instanceof Error && error.stack ? redact(error.stack) : describeError(error);
}

/**
 * Installs the handler: `who` names what stopped ("the script", "the keeper"), `tell` how the error is told. Called by a script's own entry
 * (`import.meta.main`, or the top of a script that runs on import) or a service's `main.ts`, never on import: a test that imports a script must not
 * have its process's uncaught errors turned into an exit. Bun already exits 1 on either, so the handler changes what is printed, not whether it stops.
 */
export function installRedactingHandler(who = "the script", tell: (error: unknown) => string = describeError) {
  const fail = (error: unknown) => {
    console.error(`${who} stopped: ${tell(error)}`);
    process.exit(1);
  };
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
}
