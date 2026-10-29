/**
 * Purpose: a batch's signing file on the payouts page (Sprint 33's fix round; the DoD's "the signing file"): the plan
 *          JSON the `prepare` command wrote, as the ledger stored it with the batch, its SHA-256 computed again in the
 *          browser and compared with the one the ledger recorded (`plan_sha256`), and a link to save it as
 *          `<program>-batch-<n>.json` for the payer's signer (scripts/payouts/sign.ts), only when the two agree. The
 *          ledger hands the file to a record signer only, and a voucher batch's only to the voucher authority.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */
"use client";

import { useEffect, useState } from "react";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";

/** The SHA-256 of `text`'s UTF-8 bytes, in hex. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function SigningFile(props: { program: string; batch: number; plan: string; sha256: string }) {
  const [computed, setComputed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    sha256Hex(props.plan).then((h) => live && setComputed(h));
    return () => {
      live = false;
    };
  }, [props.plan]);
  const agrees = computed === props.sha256;
  const href = `data:application/json;charset=utf-8,${encodeURIComponent(props.plan)}`;
  return (
    <Card as="section" className="space-y-2 p-4">
      <h3 className="m-0 text-sm font-semibold">The signing file of batch {props.batch}</h3>
      <p className="m-0 text-xs text-muted">
        SHA-256 recorded <code>{props.sha256}</code>
      </p>
      {computed === null ? null : agrees ? (
        <a
          className="text-sm text-accent-soft underline"
          href={href}
          download={`${props.program}-batch-${props.batch}.json`}
        >
          Save {props.program}-batch-{props.batch}.json for the signer
        </a>
      ) : (
        <Notice tone="danger">The file does not match the SHA-256 the ledger recorded: do not sign it.</Notice>
      )}
    </Card>
  );
}
