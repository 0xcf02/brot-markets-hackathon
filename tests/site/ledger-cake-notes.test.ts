/**
 * Purpose: an R3 question's page lines (Sprint 55, Part B; QUESTION-FORMATS-SPEC 1.0.8 sections 3.2 and 14): a Cake with the ledger flag says what Brot
 *          counts, by a published rule anyone can run again, beside the manipulable sentence every R3 Cake carries by rule; a Cake without the flag says
 *          neither, and a ledger Cake of a rule slot the SDK has no sentence for says nothing of its own. Dormant: no R3 Cake exists on chain while R3 is
 *          switched off. Needs no binary.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { CAKE_FLAGS, CakeState, Format, LEDGER_SENTENCES, SubjectSource, VoidReason, type Cake } from "@brot/sdk/read";

import { cakeFlags } from "../../app/features/cake/view";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (component: unknown, props: Record<string, unknown>) => string;
let CakeNotes: unknown;
beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  CakeNotes = (await import(site("features/cake/cake-notes.tsx"))).CakeNotes;
});

const ledgerCake = (slot: number, flags: number): Cake =>
  ({
    format: slot === 1 ? Format.Duel : Format.OverUnder,
    subjectCount: 1,
    subjects: [{ source: SubjectSource.Ledger, group: 0, field: slot, account: "", feedId: new Array(32).fill(0) }],
    content: { opensAt: 1_000n, deadlineAt: 2_000_000n, epochStart: 0n, epochEnd: 0n, line: 5n, orderDesc: false },
    state: CakeState.Open,
    flags,
    recorded: 0,
    priceGraceSecs: 60,
    reserved: new Uint8Array(107),
    voidReason: VoidReason.None,
    winners: 0,
    infoAt: 0n,
  }) as unknown as Cake;

const page = (cake: Cake) =>
  render(CakeNotes, {
    cake,
    cakeAddress: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    open: false,
    chainNow: 1_500n,
  });
const R3 = CAKE_FLAGS.ledger | CAKE_FLAGS.manipulable;

describe("an R3 question's lines", () => {
  test("the flag says it is a count of the ledger; the manipulable sentence stays beside it", () => {
    expect(cakeFlags(ledgerCake(0, R3))).toMatchObject({ ledger: true, manipulable: true, demo: false });
    expect(cakeFlags(ledgerCake(0, 0)).ledger).toBe(false);
    for (const [slot, n] of [
      [0, 112],
      [1, 107],
      [2, 108],
      [3, 121],
    ] as const) {
      const html = page(ledgerCake(slot, R3));
      expect(html).toContain('data-testid="cake-ledger-count"');
      const markup = (text: string) => text.replaceAll("'", "&#x27;");
      expect(html).toContain(markup(LEDGER_SENTENCES[n].line.en));
      expect(html).toContain(markup(LEDGER_SENTENCES[n].tip.en));
      expect(html).toContain("by a published rule anyone can run again");
      expect(html).toContain("Anyone with money can move this number");
      expect(html).not.toMatch(/whole burn|devnet/i);
    }
  });

  test("a Cake without the ledger flag shows no count line; a slot with no sentence shows none either", () => {
    expect(page(ledgerCake(0, CAKE_FLAGS.manipulable))).not.toContain("cake-ledger-count");
    expect(page(ledgerCake(0, 0))).not.toContain("cake-ledger-count");
    expect(page(ledgerCake(9, R3))).not.toContain("published rule");
  });
});
