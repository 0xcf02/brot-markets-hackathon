/**
 * Purpose: the fee page's line on the void's outside causes under P-1 (QUESTION-FORMATS-SPEC 1.0.2 section 7.10; FD
 *          2026-11-24, "ok para a versão nova da página de taxas"): today's sentence until the config is read and while
 *          the Pyth-failure switch is off, the founder's sentence, exactly, while it is on, the switch read as the
 *          openings read it (the section set, its reserve zero, the byte exactly 1); the page drawn on the server says
 *          today's. Needs no binary. Filter: `bun test tests/ -t "the fee page under P-1"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * The components are imported by a computed path, as tests/site/states-render.test.ts does.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { pythFailureSwitchOn, type GlobalConfig } from "@brot/sdk/read";

import { FEES } from "../../app/features/fees/copy";
import { voidOutsideText } from "../../app/features/fees/void-outside";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props?: Record<string, unknown>) => string;
let render: Render;
let [VoidOutsideLineView, FeePage]: unknown[] = [];

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props = {}) => server.renderToStaticMarkup(react.createElement(component, props));
  VoidOutsideLineView = (await import(site("features/fees/void-outside-line.tsx"))).VoidOutsideLineView;
  FeePage = (await import(site("features/fees/fee-page.tsx"))).FeePage;
});

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");

/** A config whose formats section is set (byte 0), its P-1 byte at offset 145, and its reserve (146 to 159). */
function config(o: { set?: number; pyth?: number; reserve?: number } = {}): GlobalConfig {
  const reserved = new Uint8Array(309);
  reserved[0] = o.set ?? 1;
  reserved[145] = o.pyth ?? 0;
  reserved[150] = o.reserve ?? 0;
  return { reserved } as unknown as GlobalConfig;
}

const EN =
  "Brot keeps the opening fee when the cause was outside Brot: an account that can no longer be read, or a void the team records as an outside cause. If a price feed stops updating in a price campaign opened while this rule is on, everything comes back, the opening fee included.";
const PT =
  "A Brot fica com a taxa de abertura quando a causa foi externa: uma conta que não pode mais ser lida, ou uma anulação que a equipe registra como causa externa. Se um feed de preço parar de atualizar numa campanha de preço aberta com esta regra ligada, tudo volta, inclusive a taxa de abertura.";

describe("the fee page under P-1", () => {
  test("the founder's sentence, exactly, in both languages", () => {
    expect([FEES.voidOutsidePythFailure, FEES.voidOutsidePythFailurePt]).toEqual([EN, PT]);
    expect(EN).not.toContain("Brot's");
  });

  test("off, unread or unset: today's sentence; on, as the openings read the switch: the founder's", () => {
    expect(voidOutsideText(null)).toBe(FEES.voidOutside);
    expect(voidOutsideText(config())).toBe(FEES.voidOutside);
    expect(voidOutsideText(config({ pyth: 1 }))).toBe(EN);
    // The program's `switch_of`: the section set with a zero reserve, and the byte exactly 1.
    for (const off of [{ pyth: 1, set: 0 }, { pyth: 1, reserve: 7 }, { pyth: 2 }])
      expect([off, pythFailureSwitchOn(config(off)), voidOutsideText(config(off))]).toEqual([
        off,
        false,
        FEES.voidOutside,
      ]);
    expect(text(render(VoidOutsideLineView, { config: config({ pyth: 1 }) }))).toBe(EN);
    expect(text(render(VoidOutsideLineView, { config: config() }))).toBe(FEES.voidOutside);
  });

  test("the page drawn on the server says today's sentence, beside the rest of the void's box", () => {
    const page = text(render(FeePage));
    expect(page).toContain(FEES.voidOutside);
    expect(page).not.toContain(EN);
    for (const line of [FEES.voidHouse, FEES.voidEmpty]) expect(page).toContain(line);
  });
});
