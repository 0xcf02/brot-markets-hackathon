/**
 * Purpose: what a keeper script prints when it fails (Sprint 53's fix round, red team M5): an uncaught error of a script run by a person must NEVER carry the
 *          RPC URL, its host or its key. Bun prints a rejected `fetch` with its fields (`path: "http://...?api-key=..."`), and a person pastes that output into
 *          a chat to ask for help. `installRedactingHandler()`, called first by every script that takes an RPC URL, handles an uncaught error and an unhandled
 *          rejection: one line, the error's name and its MESSAGE only (never its fields, its cause or its stack), every URL in it replaced by `<url>` and every
 *          `key=value` that names a key, a token or a secret cut to `<redacted>`, exit code 1. Nothing here reads a URL: it only cleans what an error says.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */

/** `text` with every URL and every key-shaped query value removed. */
export function redact(text: string): string {
  return text
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]*/gi, "<url>")
    .replace(/\b(api[-_]?key|key|token|secret|auth|authorization|bearer)(\s*[=:]\s*)[^\s&"',;]+/gi, "$1$2<redacted>");
}

/** The one line an error is told as: its name and message, redacted. */
export function describeError(error: unknown): string {
  const name = error instanceof Error ? error.name : "Error";
  const message = error instanceof Error ? error.message : String(error);
  return `${name}: ${redact(message)}`;
}

const fail = (error: unknown) => {
  console.error(`the script stopped: ${describeError(error)}`);
  process.exit(1);
};

/**
 * Installs the handler. Called by a script's own entry (`import.meta.main`, or the top of a script that runs on import), never on import: a test
 * that imports a script must not have its process's uncaught errors turned into an exit.
 */
export function installRedactingHandler() {
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
}
