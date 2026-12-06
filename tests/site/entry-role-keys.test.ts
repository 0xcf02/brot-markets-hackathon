/**
 * Purpose: a role key's entry is refused in the panel with the program's OWN message for its key class (Sprint 57's fix round, red team
 *          L3 of lane qp): the six refusals of rule 3 (6403 to 6408, the SDK's error table) are the `roleKey` failure, so the estimate
 *          panel under the amount, the failure view and the sheet's title say which role may not join or buy and what to do, never "The
 *          transaction failed. Your entry did not go in."; and the pot page (devnet) says the same message in its line and tip. One
 *          message per class, each read from the IDL through the SDK. Filter: `bun test tests/ -t "a role key's entry is refused"`.
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
 */
import { describe, expect, test } from "bun:test";

import { BROT_ERROR_CODES, errorMessage, type BrotErrorName } from "@brot/sdk/read";

import { failureCopy } from "../../app/features/entry/copy-failures";
import { fromChainError, fromRefusal, fromSimulation } from "../../app/features/entry/failures";
import { refusalSaid } from "../../app/features/pot/copy-open";
import * as P from "../brot/program";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
const NAMES: BrotErrorName[] = [
  "AdminCannotJoin",
  "PendingAdminCannotJoin",
  "TeamKeyCannotJoin",
  "CreditsAuthorityCannotJoin",
  "HouseOpenerCannotJoin",
  "VoucherAuthorityCannotJoin",
];
const messageOf = (name: BrotErrorName) => errorMessage(BROT_ERROR_CODES[name])!;

describe("a role key's entry is refused with its own program message", () => {
  test("each of rule 3's six refusals is the roleKey failure with its class's message, and the six messages differ", () => {
    for (const name of NAMES) {
      const failure = fromRefusal(name);
      expect(failure).toMatchObject({ key: "roleKey", code: BROT_ERROR_CODES[name], name });
      expect(failure.programMessage).toBe(messageOf(name));
      const copy = failureCopy(failure.key, { programMessage: failure.programMessage });
      expect(copy.text).toBe(messageOf(name));
      expect(copy.text).not.toContain("did not go in");
      expect(copy.way).toBe("close");
    }
    expect(new Set(NAMES.map(messageOf)).size).toBe(6);
    // The same failure through a landed error and a failed simulation, whichever way the refusal reaches the panel.
    expect(fromChainError({ InstructionError: [0, { Custom: 6405 }] }, false, P.PROGRAM_ID).key).toBe("roleKey");
    expect(fromSimulation({ errorName: "AdminCannotJoin" } as Parameters<typeof fromSimulation>[0]).key).toBe(
      "roleKey",
    );
  });

  test("the estimate panel under the amount shows the class's message, not the generic line", async () => {
    const react = await import(site("node_modules/react/index.js"));
    const server = await import(site("node_modules/react-dom/server.node.js"));
    const { EstimateBlock } = await import(site("features/entry/entry-estimate.tsx"));
    for (const name of NAMES) {
      const html: string = server.renderToStaticMarkup(
        react.createElement(EstimateBlock, {
          estimate: { ok: false, refusal: name },
          side: "yes",
          amount: 1_000_000_000n,
          oneSidedFeeBps: 1_000,
          context: {},
        }),
      );
      expect(html).toContain(messageOf(name));
      expect(html).not.toContain("The transaction failed");
      expect(html).not.toContain("did not go in");
    }
  });

  test("the pot page says the same message as its line and its tip", () => {
    for (const name of NAMES) {
      const [line, tip] = refusalSaid(name);
      expect(`${line} ${tip}`).toBe(messageOf(name));
      expect(tip).toBe("Use a wallet that holds no role.");
    }
    // Any refusal with no line of its own still says the preparation's short line.
    expect(refusalSaid("ReaderBadLayout")[0]).toBe(refusalSaid("NoSuchRefusal")[0]);
  });
});
