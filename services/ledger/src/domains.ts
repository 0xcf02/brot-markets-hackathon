/**
 * Purpose: the ledger service's domains (V5-PROGRAM-SPEC 1.0 §9.1; Sprint 31), one SQLite file each, each with its own
 *          application id, so no file opens as another's: the price ledger (SOL/USD from Pyth at a fixed cadence, and
 *          the prices a person adds for a gap); one payout ledger per program (payouts/schema.ts: the BD, the
 *          sponsor's BD, the seeders' rebate and the voucher batches, each with its memo prefix); and the domains whose
 *          engines are Sprint 32's and whose pages are Sprint 33's (the BDs, their links and statements; the sponsor
 *          registry; the Crumbs redemptions; the Levain goals), which start with the team-signed record log of
 *          records.ts. `fileOf` names each file inside the service's data directory. Each is a registered K-05
 *          exception (K-05-REGISTER.md).
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 */
import { PAYOUT_SCHEMA, PAYOUT_VERSION } from "./payouts/schema";
import { PROGRAMS, type ProgramName } from "./payouts/programs";
import { RECORDS_SCHEMA } from "./records";
import type { DomainSpec } from "./store";

/** Four ASCII letters as a 32-bit `application_id`. */
const tag = (letters: string) => [...letters].reduce((id, c) => id * 256 + c.charCodeAt(0), 0);

export const PRICES: DomainSpec = {
  name: "prices",
  applicationId: tag("BRPX"),
  version: 1,
  schema: [
    `CREATE TABLE sol_usd (
      publish_time INTEGER PRIMARY KEY, price TEXT NOT NULL, conf TEXT NOT NULL, exponent INTEGER NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('chain', 'hermes')), posted_slot INTEGER, read_at INTEGER NOT NULL)`,
    `CREATE TABLE manual_prices (
      publish_time INTEGER PRIMARY KEY, price TEXT NOT NULL, exponent INTEGER NOT NULL, source TEXT NOT NULL,
      note TEXT NOT NULL, added_by TEXT NOT NULL, added_at INTEGER NOT NULL)`,
  ],
};

/** A domain whose content starts as a log of team-signed records (records.ts). */
const recordsDomain = (name: string, letters: string): DomainSpec => ({
  name,
  applicationId: tag(letters),
  version: 1,
  schema: RECORDS_SCHEMA,
});

export const BD = recordsDomain("bd", "BRML");
export const SPONSORS = recordsDomain("sponsors", "BRSP");
export const CRUMBS = recordsDomain("crumbs", "BRCR");
export const LEVAIN = recordsDomain("levain", "BRLV");

/** The application id every payout ledger carries; its `ledger_meta` names the program. */
export const PAYOUTS_APPLICATION_ID = tag("BRPO");

/** The payout ledger of one program. */
export const payoutDomain = (program: ProgramName): DomainSpec => ({
  name: "payouts",
  applicationId: PAYOUTS_APPLICATION_ID,
  version: PAYOUT_VERSION,
  schema: PAYOUT_SCHEMA,
  meta: { program, memo_prefix: PROGRAMS[program].memoPrefix, kind: PROGRAMS[program].kind },
});

/** Every domain the service keeps, with its file name in the data directory. */
export const DOMAIN_FILES: readonly { file: string; spec: DomainSpec }[] = [
  { file: "prices.sqlite", spec: PRICES },
  { file: "bd.sqlite", spec: BD },
  { file: "sponsors.sqlite", spec: SPONSORS },
  { file: "crumbs.sqlite", spec: CRUMBS },
  { file: "levain.sqlite", spec: LEVAIN },
  ...(Object.keys(PROGRAMS) as ProgramName[]).map((p) => ({ file: `payouts-${p}.sqlite`, spec: payoutDomain(p) })),
];

/** The file a domain lives in, by its file name in `DOMAIN_FILES`. */
export const fileOf = (dataDir: string, file: string) => `${dataDir.replace(/\/+$/, "")}/${file}`;
