/**
 * Purpose: rule 3 at the Fornada's ticket (Sprint 57; `fornada_buy_ticket`, SOL only, compiled into every build): each of the six key
 *          classes is refused with its own error, its SOL and the Fornada's books untouched; a plain wallet buys (the control). The
 *          rule runs after the FORNADA switch and the pause and before the Fornada is read, so a role key meets it ahead of the
 *          legs, the picks and the stake. Runs after the SBF build, on the devnet binary and on the mainnet one when it is built.
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
 */
import { describe, expect, test } from "bun:test";
import { lamports } from "@solana/kit";

import { rolesWorld, setRoles } from "./free-openings";
import { created, fornadaSwitchIx, newFornadaId, openLegs, readFornada, tryBuy } from "./fornada-kit";
import * as I from "./instructions";
import * as P from "./program";
import { CLUSTERS, inWorld } from "./role-keys-kit";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";

for (const [cluster, built] of CLUSTERS) {
  describe.skipIf(!built)(`rule 3 at the Fornada's ticket, ${cluster} binary`, () => {
    test(`on the ${cluster} binary every key class is refused at the ticket with its own error and nothing moved; a plain wallet buys`, async () => {
      const w = await inWorld(cluster, rolesWorld);
      const voucherAuthority = await fundedWallet(w, 1_000n);
      await setRoles(w, w.admin, {
        opener: w.opener.address,
        authority: w.authority.address,
        voucher: voucherAuthority.address,
      });
      expectOk(await send(w, [await fornadaSwitchIx(w.admin)]));
      const pending = await fundedWallet(w, 1_000n);
      expectOk(await send(w, [await I.transferAdminIx(w.admin, pending.address)]));
      const classes = [
        { name: "admin", key: w.admin, error: "AdminCannotJoin" },
        { name: "pending admin", key: pending, error: "PendingAdminCannotJoin" },
        { name: "team key", key: w.team, error: "TeamKeyCannotJoin" },
        { name: "credits authority", key: w.authority, error: "CreditsAuthorityCannotJoin" },
        { name: "house opener", key: w.opener, error: "HouseOpenerCannotJoin" },
        { name: "voucher authority", key: voucherAuthority, error: "VoucherAuthorityCannotJoin" },
      ] as const;
      const legs = await openLegs({ ...w, bakers: [] }, 3);
      const { fornada, vault } = await created({ ...w, bakers: [] }, legs, { id: newFornadaId() });
      const min = readFornada(w, fornada).min_stake as bigint;
      const picks = [P.Side.No, P.Side.Yes, P.Side.No];
      for (const { name, key, error } of classes) {
        w.client.svm.airdrop(key.address, lamports(1_000n * P.SOL));
        const before = [balance(w, key.address), balance(w, vault), readFornada(w, fornada).stakes_total];
        expectError((await tryBuy(w, key, fornada, legs, { picks, stake: min })).sent, error);
        const after = [balance(w, key.address), balance(w, vault), readFornada(w, fornada).stakes_total];
        expect(after, `${name} moved lamports`).toEqual(before);
      }
      expect(readFornada(w, fornada).tickets).toBe(0);
      const plain = await fundedWallet(w, 1_000n);
      expectOk((await tryBuy(w, plain, fornada, legs, { picks, stake: min })).sent);
      expect(readFornada(w, fornada)).toMatchObject({ tickets: 1, stakes_total: min });
    }, 300_000);
  });
}
