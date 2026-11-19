/**
 * Purpose: `admin_set_formats` (78) through the program in LiteSVM (QUESTION-FORMATS-SPEC 1.0.2 sections 9 and 12):
 *          a fresh config's formats section is unset; the admin stores it in the reserve, raises `params_version` and
 *          emits one ConfigChanged (Formats) that carries it after the 735 bytes, as every config event does on the
 *          devnet build; a stranger and each bound past its limit are refused, writing nothing; kinds 9 to 19 are
 *          known to both kind masks, and those without a reader (11 to 19 since Sprint 46) stay closed at opening.
 *          Needs the SBF build (the devnet one).
 *          Filter: `bun test tests/ -t "the formats section"`.
 * Version: 0.1.1 (Sprint 46: kinds 9 and 10 have their readers; the section set before the openings)
 * Sprint:  44 (the question expansion's scaffold); 46
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { expectRefused, expectSnapshot, onlyEvent } from "./admin-helpers";
import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { initConfig, newId, readConfig } from "./flows";
import { defaultFormats, storedFormats } from "./formats-kit";
import * as I from "./instructions";
import * as I25 from "./instructions-25";
import { openingWorld, otherKind } from "./opening";
import * as P from "./program";
import { setFixture } from "./readers";
import { accountData, createWorld, expectError, expectOk, now, send } from "./setup";

const formatsWorld = async () => {
  const w = await createWorld();
  const { admin } = await initConfig(w);
  return { w, admin };
};
const config = async (w: Awaited<ReturnType<typeof formatsWorld>>["w"]) => accountData(w, await P.configPda());

describe("the formats section", () => {
  test("a fresh config holds it unset; the admin sets it, raises the version and emits it in ConfigChanged", async () => {
    const { w, admin } = await formatsWorld();
    expect(storedFormats(await config(w)).section_set).toBe(false);
    const section = { ...defaultFormats(), formats_enabled: 0b1_0000_0100, fee_cap_bps: 300 };
    const sent = await send(w, [await I.setFormatsIx(admin, section)]);
    expectOk(sent);
    expect(storedFormats(await config(w))).toMatchObject({ section_set: true, formats_enabled: 260, fee_cap_bps: 300 });
    expect((await readConfig(w)).params_version).toBe(1);
    const event = await expectSnapshot(w, sent as never, P.ConfigChange.Formats, admin.address);
    expect(event.formats).toMatchObject({ section_set: true, fee_cap_bps: 300 });
  });

  test("every ConfigChanged of the devnet build carries the section, unset until it is set", async () => {
    const { w, admin } = await formatsWorld();
    const sent = await send(w, [await I.setSwitchesIx(admin, DEFAULT_SWITCHES)]);
    expectOk(sent);
    const event = onlyEvent(sent as never, "ConfigChanged");
    expect(event.formats).toMatchObject({ section_set: false, fee_cap_bps: 0 });
  });

  test("the formats section refuses a stranger and each bound past its limit, writing nothing", async () => {
    const { w, admin } = await formatsWorld();
    const stranger = await generateKeyPairSigner();
    const before = await config(w);
    const ix = (values: Record<string, unknown>) => I.setFormatsIx(admin, { ...defaultFormats(), ...values });
    await expectRefused(w, "a stranger", await I.setFormatsIx(stranger, defaultFormats()), "NotAdmin");
    await expectRefused(w, "an unset section", await ix({ section_set: false }), "LimitOutOfRange");
    await expectRefused(w, "a fee cap of 5.01%", await ix({ fee_cap_bps: 501 }), "LimitOutOfRange");
    await expectRefused(w, "a tenth format", await ix({ formats_enabled: 1 << 9 }), "LimitOutOfRange");
    await expectRefused(w, "today's kind made public", await ix({ public_kinds: 1 << 8 }), "LimitOutOfRange");
    await expectRefused(w, "a counter grace of 0", await ix({ counter_grace_secs: 0 }), "LimitOutOfRange");
    await expectRefused(w, "eleven subjects", await ix({ max_subjects: 11 }), "LimitOutOfRange");
    expect(await config(w)).toEqual(before);
  });

  test("kinds 9 to 19 are known to both masks, and none opens before its reader", async () => {
    const w = await openingWorld();
    const bits = (1 << 11) | (1 << 18) | (1 << 19);
    const kinds = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | bits };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, kinds)]));
    const house = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | bits };
    expectOk(await send(w, [await I.setLimitsIx(w.admin, house)]));
    const read = await readConfig(w);
    expect([read.switches.kinds_enabled & bits, read.limits.house_kinds & bits]).toEqual([bits, bits]);
    // With the formats section set, so the refusal is the reader's own (unset, kinds 9 to 19 stop there first).
    expectOk(await send(w, [await I.setFormatsIx(w.admin, defaultFormats())]));
    const expectedParamsVersion = Number((await readConfig(w)).params_version);
    const metric = setFixture(w.client, "checkin-mirror-record-devnet").address;
    // Sprint 46 built kinds 9 and 10 (./questions-clock.test.ts); 11 to 19 still wait for their readers.
    for (const kind of [P.ReaderKind.DammV2FeesAtLeast, P.ReaderKind.HubBurnedAtLeast, P.ReaderKind.CakeAnswer]) {
      const deadlineAt = now(w.client) + 7n * P.DAY;
      const asked = { id: newId(), feedId: new Uint8Array(32), deadlineAt, maxLamports: 0n, expectedParamsVersion };
      const args = { ...asked, ...otherKind(kind, 55n) };
      const sent = await send(w, [await I25.houseOpenIx(w.team, args as I.OpenArgs, { metric })]);
      expectError(sent, "ReaderKindNotOpen");
    }
  });
});
