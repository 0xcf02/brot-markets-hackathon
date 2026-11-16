// Purpose: put each program the IDL census read into one category (DEX, launchpad, perpetuals, lending, vaults,
//          staking, prediction, games…), from the words in its name, its instructions and its account types
//          (category-rules.ts). The first rule that matches wins, and the words that matched are kept as the reason.
//          A guess from names: the category says where to look, never what the program does.
// Version: 0.0.1
// Sprint:  none (research, 2026-11-15: the founder's catalogue of programs and questions)

import { CORE, CORE_CATEGORY, OTHER, RULES, type Category } from "./category-rules";
import { snake } from "./shape";

export { OTHER, RULES };
export type Names = { instructions: string[]; accounts: string[] };
export type Verdict = Category & { reason: string };

// IDLs are third-party JSON in four dialects; they are walked defensively rather than typed.
type Json = any;
const list = (value: Json): Json[] => (Array.isArray(value) ? value : []);
const clean = (name: string) => snake(name).replace(/[^a-z0-9_]+/g, "_");
const named = (entries: Json[]) => entries.map((entry) => clean(String(entry?.name ?? ""))).filter(Boolean);

/** The instruction and account-type names of an Anchor, Shank or Codama IDL, in snake_case. */
export function names(idl: Json): Names {
  const program = idl?.kind === "rootNode" ? idl.program : idl;
  return { instructions: named(list(program?.instructions)), accounts: named(list(program?.accounts)) };
}

/** The core programs by exact name, then the first rule all of whose word lists match; the reason is the words. */
export function categorize(label: string, idlName: string | null, idlNames: Names): Verdict {
  const titles = [label, idlName ?? ""].map(clean);
  const core = titles.find((title) => CORE.test(title));
  if (core) return { ...CORE_CATEGORY, reason: `named ${core}` };
  const text = [...titles, ...idlNames.instructions, ...idlNames.accounts].join(" ");
  const name = titles.join(" ");
  for (const { key, title, all, none, nameOnly } of RULES) {
    if (none?.test(name)) continue;
    const hits = all.map((pattern) => (nameOnly ? name : text).match(pattern)?.[0].trim().replace(/^_/, ""));
    if (hits.every(Boolean)) return { key, title, reason: [...new Set(hits)].join(" + ") };
  }
  return { ...OTHER, reason: "" };
}
