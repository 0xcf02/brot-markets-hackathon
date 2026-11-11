/**
 * Purpose: the console of the partner's kitchen in the panel: a terminal (xterm.js, loaded only when opened) joined to
 *          tmux in his sandbox. Opening it asks the panel's route for a one-use ticket (60 s, tied to the signed-in
 *          partner), then opens the WebSocket on the same host at the path Pretzel names, which the tunnel sends to
 *          Pretzel's console listener. Keystrokes go as binary frames, a resize as `{ "resize": [cols, rows] }`.
 *          Closing the console leaves the tmux session running in the sandbox. Links in the output are clickable, and
 *          the latest ones are listed under the terminal with "Open" and "Copy" (console-links.ts), since tmux takes
 *          the mouse; Shift and a drag still select text.
 * Version: 0.2.0
 * Sprint:  Pretzel F2 (2026-11-02); its follow-up (2026-11-02)
 */
"use client";

import "@xterm/xterm/css/xterm.css";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { BASE_PATH } from "@/lib/base-path";
import { linkProvider, recentUrls } from "./console-links";
import { NETWORK_FAILURE } from "./copy";

type Ticket = { ticket: string; path: string };
type State = { step: "closed" } | { step: "opening" } | { step: "open" } | { step: "failed"; message: string };

async function getTicket(): Promise<Ticket | string> {
  try {
    const answer = await fetch(`${BASE_PATH}/admin/pretzel-api/console-ticket`, { method: "POST", cache: "no-store" });
    const json = (await answer.json().catch(() => null)) as (Ticket & { error?: { message?: string } }) | null;
    if (!answer.ok || !json?.ticket) return json?.error?.message ?? NETWORK_FAILURE;
    return json;
  } catch {
    return NETWORK_FAILURE;
  }
}

export function KitchenConsole() {
  const box = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | null>(null);
  const [state, setState] = useState<State>({ step: "closed" });
  const [links, setLinks] = useState<string[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => () => stop.current?.(), []);

  async function open() {
    setState({ step: "opening" });
    const ticket = await getTicket();
    if (typeof ticket === "string") return setState({ step: "failed", message: ticket });
    const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
    if (!box.current) return;
    const term = new Terminal({ cursorBlink: true, fontSize: 13, scrollback: 5_000, convertEol: false });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current);
    fit.fit();
    const openLink = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
    const linked = term.registerLinkProvider(linkProvider(term, openLink));
    let scan: ReturnType<typeof setTimeout> | null = null;
    const written = term.onWriteParsed(() => {
      if (scan) clearTimeout(scan);
      scan = setTimeout(() => setLinks(recentUrls(term)), 300);
    });
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const query = new URLSearchParams({ t: ticket.ticket, cols: String(term.cols), rows: String(term.rows) });
    const ws = new WebSocket(`${scheme}://${location.host}${ticket.path}?${query}`);
    ws.binaryType = "arraybuffer";
    const encoder = new TextEncoder();
    const typed = term.onData((d) => ws.readyState === WebSocket.OPEN && ws.send(encoder.encode(d)));
    const sized = term.onResize(
      ({ cols, rows }) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ resize: [cols, rows] })),
    );
    const refit = () => fit.fit();
    window.addEventListener("resize", refit);
    ws.onopen = () => {
      setState({ step: "open" });
      term.focus();
    };
    ws.onmessage = (e) => term.write(new Uint8Array(e.data as ArrayBuffer));
    ws.onclose = (e) => {
      term.write(`\r\n\x1b[2m[${e.reason || "the console closed"}]\x1b[0m\r\n`);
      setState((s) => (s.step === "opening" ? { step: "failed", message: "The console did not open." } : s));
    };
    stop.current = () => {
      typed.dispose();
      sized.dispose();
      linked.dispose();
      written.dispose();
      if (scan) clearTimeout(scan);
      window.removeEventListener("resize", refit);
      ws.close();
      term.dispose();
      stop.current = null;
    };
  }

  function close() {
    stop.current?.();
    setState({ step: "closed" });
    setLinks([]);
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      setCopied(null);
    }
  }

  const shown = state.step === "open" || state.step === "opening";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {state.step === "open" || state.step === "opening" ? (
          <Button variant="secondary" small onClick={close}>
            Close the console
          </Button>
        ) : (
          <Button small onClick={open}>
            Open the console
          </Button>
        )}
      </div>
      {state.step === "failed" ? <Notice tone="danger">{state.message}</Notice> : null}
      <div
        ref={box}
        className={
          state.step === "closed" || state.step === "failed"
            ? "hidden"
            : "h-[60vh] min-h-80 w-full overflow-hidden rounded-sm border border-line bg-black p-1"
        }
        data-testid="pretzel-console"
      />
      {shown ? <p className="m-0 text-xs text-dim">Shift and a drag select text; links open with a click.</p> : null}
      {shown && links.length ? (
        <div className="space-y-1" data-testid="pretzel-console-links">
          <p className="m-0 text-sm text-muted">Links in the console</p>
          {links.map((url) => (
            <div key={url} className="flex items-center gap-2">
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate font-mono text-xs text-text underline"
              >
                {url}
              </a>
              <Button variant="secondary" small onClick={() => copy(url)}>
                {copied === url ? "Copied" : "Copy"}
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
