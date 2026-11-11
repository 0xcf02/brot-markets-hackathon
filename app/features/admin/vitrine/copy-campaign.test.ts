/**
 * Purpose: the campaign's words (copy-campaign.ts) and Baked's line about the campaign (copy-baked.ts): a stopped,
 *          draft or paused campaign speaks before the oven, a running one lets the oven speak; dates as dd/mm in
 *          Brasília; and the ramp in Portuguese, with the days that have a cap of their own. Split from copy.test.ts
 *          to keep both short.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { describe, expect, test } from "bun:test";

import { bakedSays } from "./copy-baked";
import { datesOf, ddmm, rampLines } from "./copy-campaign";
import type { Overview } from "./schemas";
import type { Campaign, Ramp } from "./schemas-campaign";

const RAMP: Ramp = {
  ...{ start: null, plan: {}, step: 100, maxTouch1: 3000, maxTotal: 3000 },
  ...{ batchesPerDay: 13, firstHour: 0, lastHour: 23, capDate: null, capToday: null },
};
const CAMPAIGN: Campaign = {
  ...{ id: 2, slug: "convite", name: "Convite", status: "running", categories: [16, 17], maxTouch: 3 },
  ...{ ramp: RAMP, reason: null, startedAt: null, stoppedAt: null },
};

/** bakedSays reads the campaign first; with the oven off, a running campaign lets the oven's line through. */
const said = (c: Partial<Campaign>) =>
  bakedSays({ campaign: { ...CAMPAIGN, ...c }, oven: { paused: true, reason: null } } as unknown as Overview);

describe("the campaign's state", () => {
  test("stopped, draft and paused speak before the oven, a running one lets it speak", () => {
    expect(said({ status: "stopped", stoppedAt: "2026-11-06T14:33:55.000Z" })).toEqual({
      pose: "deadpan",
      text: "Esta campanha acabou em 06/11. Aqui é só arquivo.",
    });
    expect(said({ status: "draft" }).pose).toBe("point");
    expect(said({ status: "paused", reason: "texto novo" }).text).toBe(
      "Esta campanha está pausada: texto novo. Nada dela sai.",
    );
    expect(said({ status: "running" }).pose).toBe("sulking");
  });

  test("dates in Brasília as dd/mm, and the ramp in words", () => {
    expect(ddmm("2026-11-06T14:33:55.000Z")).toBe("06/11");
    expect(ddmm("2026-11-01T01:00:00.000Z")).toBe("31/10");
    expect(datesOf({ startedAt: "2026-10-31T12:00:00Z", stoppedAt: "2026-11-06T14:33:55Z" })).toBe("31/10 a 06/11");
    expect(datesOf({ startedAt: null, stoppedAt: null })).toBe("ainda não começou");
    const lines = rampLines({ ...RAMP, plan: { "2026-11-09": 500 } });
    expect(lines[0]).toBe("A rampa começa no dia em que a campanha for iniciada.");
    expect(lines).toContain("No máximo 3.000 envios por dia, somando todos os toques.");
    expect(lines.at(-1)).toBe("Dias com teto marcado: 09/11 500.");
  });
});
