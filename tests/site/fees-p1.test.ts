/**
 * Purpose: the fee page's void lines (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1; FD 2026-11-24): one sentence on
 *          the outside causes, always, with P-1's exception in it, and the house-failure line without "Brot's fault",
 *          both exactly as the founder confirmed them, drawn by the page on the server with the rest of the void's box;
 *          no line of the page reads the config for them (the USDC note stays its only read). Needs no binary. Filter:
 *          `bun test tests/ -t "the fee page's void lines"`.
 * Version: 0.2.0 (Sprint 46's fix round: one sentence, no switch read; 0.1.0, Sprint 46: two sentences by the switch)
 * Sprint:  46 (lane qw)
 *
 * The components are imported by a computed path, as tests/site/states-render.test.ts does.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";

import { FEES } from "../../app/features/fees/copy";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (component: unknown) => string;
let FeePage: unknown;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component) => server.renderToStaticMarkup(react.createElement(component));
  FeePage = (await import(site("features/fees/fee-page.tsx"))).FeePage;
});

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");

const OUTSIDE =
  "Brot keeps the opening fee when the void was not a technical failure: an account that can no longer be read, or a void the team records as an outside cause. The exception is a price campaign opened while the Pyth-failure rule is on: if its price feed stops updating or can no longer be read, everything comes back, the opening fee included.";
const HOUSE =
  "The opening fee comes back too when a reading was missed through a technical failure, or when the team records a void as a technical failure.";

describe("the fee page's void lines", () => {
  test("the founder's two sentences, exactly, in English only", () => {
    expect([FEES.voidOutside, FEES.voidHouse]).toEqual([OUTSIDE, HOUSE]);
    expect(HOUSE).not.toContain("fault");
    expect(Object.keys(FEES).filter((k) => /Pt$|PythFailure/.test(k))).toEqual([]);
  });

  test("drawn on the server, with the rest of the void's box, whatever any switch says", () => {
    const page = text(render(FeePage));
    for (const line of [FEES.voidText, HOUSE, OUTSIDE, FEES.voidEmpty]) expect(page).toContain(line);
    expect(page.indexOf(HOUSE)).toBeLessThan(page.indexOf(OUTSIDE));
  });

  test("no line of the page reads the config for it: the USDC note stays its only read", () => {
    const dir = site("features/fees");
    for (const file of readdirSync(dir)) {
      const source = readFileSync(`${dir}/${file}`, "utf8");
      expect([file, /useConfig|"use client"|pythFailure/.test(source)]).toEqual([file, false]);
    }
    expect(readFileSync(`${dir}/fee-page.tsx`, "utf8")).toContain("<UsdcFeeNote />");
    for (const gone of ["void-outside.ts", "void-outside-line.tsx"]) expect(existsSync(`${dir}/${gone}`)).toBe(false);
  });
});
