/**
 * Purpose: the console of the partner's kitchen in the panel: a terminal (xterm.js, loaded only when opened) joined to
 *          tmux in his sandbox. Opening it asks the panel's route for a one-use ticket (60 s, tied to the signed-in
 *          partner), then opens the WebSocket on the same host at the path Pretzel names, which the tunnel sends to
 *          Pretzel's console listener. Keystrokes go as binary frames, a resize as `{ "resize": [cols, rows] }`.
 *          Closing the console leaves the tmux session running in the sandbox.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
"use client";

import "@xterm/xterm/css/xterm.css";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { BASE_PATH } from "@/lib/base-path";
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
      window.removeEventListener("resize", refit);
      ws.close();
      term.dispose();
      stop.current = null;
    };
  }

  function close() {
    stop.current?.();
    setState({ step: "closed" });
  }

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
    </div>
  );
}
