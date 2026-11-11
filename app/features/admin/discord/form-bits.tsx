/**
 * Purpose: the small form pieces the Bot-Discord tab's forms share, in the look of components/ui/field.tsx: a text
 *          area with the inputs' frame, a labelled switch (a native checkbox, so the keyboard and a screen reader know
 *          it), and the line under a form that says it saved or, in the danger tone, why it did not.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import type { TextareaHTMLAttributes } from "react";

import { cx } from "@/components/ui/cx";
import { Notice } from "@/components/ui/notice";
import { DISCORD } from "./copy";
import type { WriteState } from "./use-bot-write";

const CONTROL =
  "w-full min-h-11 rounded-sm border border-field-line bg-bg px-3 py-2.5 text-base text-text " +
  "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 aria-[invalid=true]:border-error";

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(CONTROL, "min-h-40 resize-y leading-relaxed", props.className)} />;
}

export function Toggle(props: {
  id: string;
  label: string;
  help?: string;
  checked: boolean;
  /** Sprint 37 (lane s37c): a switch the page may not change, shown but not toggled. */
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <input
        id={props.id}
        type="checkbox"
        role="switch"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
        aria-describedby={props.help ? `${props.id}-help` : undefined}
        className="mt-0.5 size-5 shrink-0 accent-accent"
      />
      <div className="min-w-0">
        <label htmlFor={props.id} className="text-sm font-medium text-text">
          {props.label}
        </label>
        {props.help ? (
          <p id={`${props.id}-help`} className="m-0 text-xs text-muted">
            {props.help}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** "Saved." after a write the bot took, or why it did not; nothing while idle or busy. */
export function WriteResult({ state, done = DISCORD.saved }: { state: WriteState; done?: string }) {
  return (
    <div aria-live="polite" className="min-h-0">
      {state.step === "failed" ? <Notice tone="danger">{state.message}</Notice> : null}
      {state.step === "done" ? <p className="m-0 text-sm text-st-paid-fg">{done}</p> : null}
    </div>
  );
}
