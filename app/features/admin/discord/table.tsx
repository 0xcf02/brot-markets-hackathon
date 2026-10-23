/**
 * Purpose: the Bot-Discord tab's tables, in the dashboard's look (rankings.tsx): a card with its heading and a hint, a
 *          table a screen reader can walk, text columns left and number columns right in tabular figures, and a table
 *          wider than the screen scrolling inside its card, never the page. And the row that says a list is empty.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

export const TH = "border-b border-line py-2 pr-3 text-left text-xs font-medium whitespace-nowrap text-dim";
export const TD = "border-t border-line py-2.5 pr-3 align-top";
export const NUM = `${TD} text-right tabular-nums`;

/** `left`: how many leading columns hold text (left-aligned); the rest are numbers, right-aligned. */
export function DataTable(props: {
  id: string;
  title: string;
  hint?: string;
  head: readonly string[];
  left: number;
  children: ReactNode;
}) {
  return (
    <Card as="section" aria-labelledby={props.id} className="min-w-0 p-4">
      <h2 id={props.id} className="panel-head">
        {props.title}
        {props.hint ? <span className="hint">{props.hint}</span> : null}
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {props.head.map((h, i) => (
                <th key={`${h}${i}`} scope="col" className={i >= props.left ? `${TH} text-right` : TH}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{props.children}</tbody>
        </table>
      </div>
    </Card>
  );
}

export const EmptyRow = ({ span, text }: { span: number; text: string }) => (
  <tr>
    <td colSpan={span} className={`${TD} text-dim`}>
      {text}
    </td>
  </tr>
);
