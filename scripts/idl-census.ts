// Purpose: the IDL census (the founder's request of 2026-11-14): gather the programs that publish an IDL on mainnet,
//          read each IDL, and list the account fields that could become a Brot reader (counters that only grow, and
//          one-way milestones). Read-only: it signs nothing and writes only the report folder and target/.
// Version: 0.0.1
// Sprint:  none (research)
//
// Usage:   bun run scripts/idl-census.ts [out dir = knowledge-base/tecnologia/idl-census/<UTC date>]
// Programs come from four lists (scripts/idl-census/sources.ts): the Program Metadata registry (every account, one
// call), OtterSec's verified builds, Jupiter's DEX labels and Brot's own. For each, the IDL read is the one with the
// most account types among the registry's canonical one, Anchor's IDL account and a third party's registry upload
// (in that order on a tie). Raw IDLs land in target/idl-census/<date>/idls (ignored); the catalogue by category
// (catalogue.md) is written from them last. MAINNET_RPC_URL overrides the public endpoint and is never printed.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { writeCatalogue } from "./idl-census/catalogue";
import { classify } from "./idl-census/classify";
import { writeCensus, type ProgramRow } from "./idl-census/report";
import { assertMainnet, getAccounts, RPC_LABEL } from "./idl-census/rpc";
import { shape, type Shape } from "./idl-census/shape";
import { BROT_KNOWN, jupiterLabels, pmpHeaders, verifiedPrograms, type Header } from "./idl-census/sources";
import { anchorContent, anchorIdlAddress, pmpContent, programFacts, type Content } from "./idl-census/unpack";

const date = new Date().toISOString().slice(0, 10);
const outDir = process.argv[2] ?? join("knowledge-base", "tecnologia", "idl-census", date);
const rawDir = join("target", "idl-census", date, "idls");
const log = (message: string) => console.log(`[idl-census] ${message}`);
const BOM = /^﻿/; // a few registry uploads start with one, which JSON.parse refuses

const slot = await assertMainnet();
log(`mainnet slot ${slot}, through ${RPC_LABEL}`);
const { headers, buffers } = await pmpHeaders();
const [verified, jupiter] = await Promise.all([verifiedPrograms(), jupiterLabels()]);
log(
  `${headers.length} registry accounts, ${verified.size} verified builds, ${Object.keys(jupiter).length} Jupiter labels`,
);

const listedBy = new Map<string, Set<string>>();
const list = (program: string, by: string) => listedBy.set(program, (listedBy.get(program) ?? new Set()).add(by));
for (const header of headers) list(header.program, "pmp");
for (const program of verified.keys()) list(program, "osec");
for (const program of Object.keys(jupiter)) list(program, "jupiter");
for (const program of Object.keys(BROT_KNOWN)) list(program, "brot");
const programs = [...listedBy.keys()].sort();

// The registry's IDL accounts, canonical first; a large IDL makes a large account, so the batches are small.
const idlHeaders = headers.filter((header) => header.seed === "idl");
const idlAccounts = await getAccounts(
  idlHeaders.map((header) => header.address),
  20,
);
const registry = new Map<string, { canonical?: Content; thirdParty?: Content }>();
for (const header of idlHeaders) {
  const account = idlAccounts.get(header.address);
  const content: Content = account ? await pmpContent(header as Header, account.data) : { error: "account gone" };
  const entry = registry.get(header.program) ?? {};
  if (header.canonical) entry.canonical ??= content;
  else entry.thirdParty ??= content;
  registry.set(header.program, entry);
}
log(`registry IDLs read for ${registry.size} programs`);

const anchorAddress = new Map<string, string>();
for (const program of programs) anchorAddress.set(program, await anchorIdlAddress(program));
const anchorAccounts = await getAccounts([...anchorAddress.values()], 50);
const facts = await programFacts(programs);
log(`Anchor IDL accounts and program headers read for ${programs.length} programs`);

mkdirSync(rawDir, { recursive: true });
const rows: ProgramRow[] = [];
for (const program of programs) {
  const known = BROT_KNOWN[program];
  const fromRegistry = registry.get(program);
  const anchor = anchorContent(program, anchorAccounts.get(anchorAddress.get(program)!));
  const tried: [ProgramRow["idlSource"], Content | null | undefined][] = [
    ["pmp-canonical", fromRegistry?.canonical],
    ["anchor", anchor],
    ["pmp-third-party", fromRegistry?.thirdParty],
  ];
  const row: ProgramRow = {
    program,
    label: known?.label ?? jupiter[program] ?? verified.get(program)?.name ?? "?",
    brot: known?.brot ?? null,
    listedBy: [...listedBy.get(program)!].sort(),
    verifiedBuild: verified.has(program),
    repoUrl: verified.get(program)?.repoUrl ?? null,
    facts: facts.get(program) ?? null,
    idlSource: null,
    sourcesFound: tried.filter(([, content]) => content && "text" in content).map(([source]) => source!),
    idlName: null,
    idlFormat: null,
    accounts: 0,
    instructions: 0,
    errors: [],
    candidates: [],
  };
  // The richest IDL wins, in the order above on a tie: a registry IDL can be a stub (on 2026-11-14 Drift's canonical
  // one listed three withdrawals and no account type, while its Anchor account held the whole program).
  let best: { source: ProgramRow["idlSource"]; text: string; shaped: Shape } | null = null;
  for (const [source, content] of tried) {
    if (!content) continue;
    if ("error" in content) {
      row.errors.push(`${source}: ${content.error}`);
      continue;
    }
    try {
      const shaped = shape(JSON.parse(content.text.replace(BOM, "")));
      if (!best || shaped.accounts.length > best.shaped.accounts.length) best = { source, text: content.text, shaped };
    } catch (error) {
      row.errors.push(`${source}: not JSON (${String(error).slice(0, 60)})`);
    }
  }
  if (best) {
    const { source, text, shaped } = best;
    Object.assign(row, { idlSource: source, idlName: shaped.name, idlFormat: shaped.format });
    Object.assign(row, { accounts: shaped.accounts.length, instructions: shaped.instructions });
    row.candidates = classify(shaped);
    if (row.label === "?" && shaped.name) row.label = String(shaped.name);
    writeFileSync(join(rawDir, `${program}.json`), text);
  }
  rows.push(row);
}

const written = writeCensus(
  { date, slot, rpc: RPC_LABEL, pmpAccounts: headers.length, pmpBuffers: buffers, rows },
  outDir,
);
log(`wrote ${written.report}, ${written.json} and ${writeCatalogue(outDir, rawDir)}; raw IDLs in ${rawDir}`);
