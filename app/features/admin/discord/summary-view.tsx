/**
 * Purpose: a meeting's summary as the bot wrote it in Markdown, drawn from the blocks markdown.ts parses: headings,
 *          paragraphs, lists, bold and code, each as React text (no dangerouslySetInnerHTML, so nothing in a summary can
 *          become markup). The headings start one level under the page's own.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { Fragment } from "react";

import { parseSummary, spans } from "./markdown";

function Inline({ text }: { text: string }) {
  return (
    <>
      {spans(text).map((s, i) =>
        s.kind === "bold" ? (
          <strong key={i} className="font-semibold text-text">
            {s.text}
          </strong>
        ) : s.kind === "code" ? (
          <code key={i} className="rounded-sm bg-raised px-1 text-[13px]">
            {s.text}
          </code>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  );
}

const HEADING = { 1: "h4", 2: "h5", 3: "h6" } as const;

export function SummaryView({ markdown }: { markdown: string }) {
  return (
    <div className="max-w-prose space-y-3 text-sm text-muted" data-testid="meeting-summary">
      {parseSummary(markdown).map((block, i) => {
        if (block.kind === "heading") {
          const Tag = HEADING[block.level];
          return (
            <Tag key={i} className="m-0 pt-1 font-display text-lg font-bold text-text">
              <Inline text={block.text} />
            </Tag>
          );
        }
        if (block.kind === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List key={i} className={`m-0 space-y-1 pl-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>
              {block.items.map((item, j) => (
                <li key={j}>
                  <Inline text={item} />
                </li>
              ))}
            </List>
          );
        }
        return (
          <p key={i} className="m-0">
            <Inline text={block.text} />
          </p>
        );
      })}
    </div>
  );
}
