/**
 * Purpose: the creation box's pointer to the campaign that already asks the question (V5-PROGRAM-SPEC 1.0.5 §5.9;
 *          Sprint 34): one question, one campaign, so the box links that campaign's page instead of only refusing.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import Link from "next/link";

import { Notice } from "@/components/ui/notice";
import type { Duplicate } from "./check-v5";
import { DUPLICATE } from "./copy-v5";

export function DuplicateNotice({ duplicate }: { duplicate: Duplicate }) {
  return (
    <Notice tone="warn">
      <span data-notice="duplicate">
        <b>{DUPLICATE.title}.</b> {DUPLICATE.text}{" "}
        {duplicate.id >= 0n ? (
          <Link href={`/c/${duplicate.id}`} className="underline">
            {DUPLICATE.link}
          </Link>
        ) : null}
      </span>
    </Notice>
  );
}
