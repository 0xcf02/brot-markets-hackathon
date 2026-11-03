/**
 * Purpose: one order's thread: what the partner asked, what the chef answered, the tools it used (by name, with the
 *          input folded away) and Pretzel's own notes (a turn that failed, a sign-in the chef needs). While the chef
 *          works the page renders itself again every two seconds from the server (no read route in the browser); a new
 *          message is refused while a turn runs. Closing an order keeps its thread and archives it. What the page
 *          passes as children (F3: the order's artifacts) shows between the thread and the reply. From F5 the header
 *          names the order's chef; a Codex order shows only what the hub's checks cost, the plan pays the rest.
 * Version: 0.3.0
 * Sprint:  Pretzel F2 (2026-11-02), F3 (2026-11-03), F5 (2026-11-03)
 */
"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { TextArea, WriteResult } from "../discord/form-bits";
import { CHEF_NAMES, ORDERS, ROLE_NAMES, when } from "./chef-copy";
import type { Message, OrderDetail } from "./chef-schemas";
import { usd } from "./copy";
import { usePretzelWrite } from "./use-write";

const POLL_MS = 2_000;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function Bubble({ m }: { m: Message }) {
  const head = `${ROLE_NAMES[m.role] ?? m.role} · ${when(m.at)}${m.model && m.role === "assistant" ? ` · ${m.model}` : ""}`;
  if (m.role === "tool")
    return (
      <details className="rounded-sm border border-line px-3 py-1.5 text-xs text-muted">
        <summary>{`Tool: ${str(m.content.tool) || "unknown"}`}</summary>
        <pre className="m-0 mt-1 overflow-x-auto whitespace-pre-wrap break-words">
          {JSON.stringify(m.content.input ?? null, null, 2).slice(0, 4_000)}
        </pre>
      </details>
    );
  if (m.role === "system") return <Notice tone="warn">{str(m.content.error) || str(m.content.text)}</Notice>;
  return (
    <div
      className={m.role === "user" ? "rounded-sm bg-pressed-bg px-3 py-2" : "rounded-sm border border-line px-3 py-2"}
    >
      <p className="m-0 mb-1 text-xs text-dim">{head}</p>
      <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">{str(m.content.text)}</div>
    </div>
  );
}

export function OrderThread({ detail, children }: { detail: OrderDetail; children?: ReactNode }) {
  const { order, messages } = detail;
  const router = useRouter();
  const { state, send } = usePretzelWrite();
  const [text, setText] = useState("");
  const open = order.status === "open";

  useEffect(() => {
    // Pretzel takes the turn before it answers a message, so the refresh after a send already shows `busy`.
    if (!order.busy) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [order.busy, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (text.trim() && (await send("POST", `/orders/${order.id}/messages`, { text: text.trim() }))) setText("");
  }

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h2 className="m-0 text-xl font-semibold">{order.title}</h2>
        <p className="m-0 text-xs text-muted">
          {`${order.status === "closed" ? "Closed" : order.busy ? ORDERS.busy : "Open"} · ${CHEF_NAMES[order.chef]} · ${
            order.chef === "codex"
              ? `on your ChatGPT plan · ${usd(order.costUsd)} of hub checks`
              : `${order.model ?? "model not known yet"} · ${usd(order.costUsd)} reported by Claude Code`
          }`}
        </p>
      </header>
      <Card as="section" aria-label="Thread" className="space-y-2 p-4" data-testid="order-thread">
        {messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
        {order.busy ? (
          <p className="m-0 text-sm text-muted" aria-live="polite">
            {ORDERS.busy}
          </p>
        ) : null}
      </Card>
      {children}
      {open ? (
        <form onSubmit={submit} className="space-y-2">
          <label htmlFor="order-reply" className="text-sm font-medium">
            Reply to the chef
          </label>
          <TextArea id="order-reply" value={text} maxLength={8_000} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap gap-1.5">
            <Button type="submit" disabled={order.busy || !text.trim() || state.step === "busy"}>
              Send
            </Button>
            <Button
              type="button"
              variant="quiet"
              disabled={order.busy || state.step === "busy"}
              onClick={() => send("POST", `/orders/${order.id}/close`)}
            >
              Close the order
            </Button>
          </div>
          <WriteResult state={state} done="Sent." />
        </form>
      ) : (
        <p className="m-0 text-sm text-muted">{ORDERS.closed}</p>
      )}
    </div>
  );
}
