/**
 * Purpose: the Orders page: a new order (a title and what to ask, sent to the chef in the partner's own kitchen, which
 *          opens the order's thread once Pretzel takes it) and the partner's last 50 orders, newest first, with their
 *          state and what the chef reported spending on each (Claude Code's own figure, not a bill).
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { TextArea, WriteResult } from "../discord/form-bits";
import { DataTable, EmptyRow, TD } from "../discord/table";
import { ORDERS, when } from "./chef-copy";
import type { Order } from "./chef-schemas";
import { usd } from "./copy";
import { usePretzelWrite } from "./use-write";

function NewOrder() {
  const router = useRouter();
  const { state, send } = usePretzelWrite();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const ok = title.trim().length >= 1 && title.length <= 120 && text.trim().length >= 1 && text.length <= 8_000;

  useEffect(() => {
    const made = state.step === "done" ? (state.data as { id?: string } | null) : null;
    if (made?.id) router.push(`/admin/pretzel/orders/${made.id}`);
  }, [state, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (ok) await send("POST", "/orders", { title: title.trim(), text: text.trim() });
  }

  return (
    <Card as="section" aria-labelledby="pretzel-new-order" className="min-w-0 p-4">
      <h2 id="pretzel-new-order" className="panel-head">
        {ORDERS.newTitle}
      </h2>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Field label="Title">
          {({ id }) => <TextInput id={id} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field label="What you need">
          {({ id }) => <TextArea id={id} value={text} maxLength={8_000} onChange={(e) => setText(e.target.value)} />}
        </Field>
        <Button type="submit" disabled={!ok || state.step === "busy"}>
          Send to the chef
        </Button>
        <WriteResult state={state} done="Sent. Opening the order…" />
      </form>
    </Card>
  );
}

export function OrdersView({ orders }: { orders: Order[] }) {
  return (
    <div className="space-y-5">
      <p className="m-0 text-sm text-muted">{ORDERS.intro}</p>
      <NewOrder />
      <DataTable
        id="pretzel-orders"
        title={ORDERS.title}
        hint="your last 50"
        head={["Order", "State", "Model", "Spent", "When"]}
        left={3}
      >
        {orders.length === 0 ? <EmptyRow span={5} text={ORDERS.none} /> : null}
        {orders.map((o) => (
          <tr key={o.id}>
            <td className={TD}>
              <Link href={`/admin/pretzel/orders/${o.id}`} className="font-medium underline-offset-2 hover:underline">
                {o.title}
              </Link>
            </td>
            <td className={TD}>{o.status === "closed" ? "Closed" : o.busy ? "Working" : "Open"}</td>
            <td className={TD}>{o.model ?? "—"}</td>
            <td className={`${TD} text-right tabular-nums`}>{usd(o.costUsd)}</td>
            <td className={`${TD} whitespace-nowrap`}>{when(o.createdAt)}</td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
