// Purpose: where the IDL census finds programs: every Program Metadata (PMP) account on mainnet, in one
//          getProgramAccounts; the programs with an OtterSec verified build; the DEXes Jupiter routes through; and the
//          few programs Brot reads or has studied (the only list typed by hand). Parses the PMP header (96 bytes,
//          `program/src/state/header.rs` of solana-program/program-metadata).
// Version: 0.0.1
// Sprint:  none (research, 2026-11-14: the founder's IDL census)

import { getBase58Decoder } from "@solana/kit";

import { getJson, rpc } from "./rpc";

export const PMP = "ProgM6JCCvbYkfKqJYHePx4xxSUSqJp7rh8Lyv7nk7S";
export const HEADER_LEN = 96;
const OSEC = "https://verify.osec.io/verified-programs";
const EXPLORER_VERIFIED =
  "https://raw.githubusercontent.com/solana-foundation/explorer/master/public/verified-programs.json";
const JUPITER_LABELS = "https://lite-api.jup.ag/swap/v1/program-id-to-label";

const base58 = (bytes: Uint8Array) => getBase58Decoder().decode(bytes);

/** A PMP `Metadata` header. Discriminator 2 is Metadata; 1 is a Buffer (an upload in progress), 0 is Empty. */
export type Header = {
  address: string;
  program: string;
  authority: string | null;
  mutable: boolean;
  /** Written by the program's upgrade authority; otherwise a third party's upload, derived with its own key. */
  canonical: boolean;
  seed: string;
  encoding: number;
  compression: number;
  format: number;
  dataSource: number;
  dataLength: number;
};

export function parseHeader(address: string, bytes: Buffer): Header | null {
  if (bytes.length < HEADER_LEN || bytes[0] !== 2) return null;
  const authority = bytes.subarray(33, 65);
  return {
    address,
    program: base58(bytes.subarray(1, 33)),
    authority: authority.every((byte) => byte === 0) ? null : base58(authority),
    mutable: bytes[65] !== 0,
    canonical: bytes[66] !== 0,
    seed: bytes.subarray(67, 83).toString("latin1").replace(/\0+$/, ""),
    encoding: bytes[83]!,
    compression: bytes[84]!,
    format: bytes[85]!,
    dataSource: bytes[86]!,
    dataLength: bytes.readUInt32LE(87),
  };
}

/** Every PMP account's header, in one call: the registry is small enough for the public RPC. */
export async function pmpHeaders(): Promise<{ headers: Header[]; buffers: number }> {
  type Row = { pubkey: string; account: { data: [string, string] } };
  const config = { encoding: "base64", dataSlice: { offset: 0, length: HEADER_LEN } };
  const rows = await rpc<Row[]>("getProgramAccounts", [PMP, config]);
  const headers = rows.map((row) => parseHeader(row.pubkey, Buffer.from(row.account.data[0], "base64")));
  const kept = headers.filter((header): header is Header => header !== null);
  return { headers: kept, buffers: rows.length - kept.length };
}

/** OtterSec's verified builds (the deployed binary matches a public commit), with the Explorer's names and repos. */
export async function verifiedPrograms(): Promise<Map<string, { name?: string; repoUrl?: string }>> {
  type Page = { meta: { page: number; total_pages: number }; verified_programs: string[] };
  const out = new Map<string, { name?: string; repoUrl?: string }>();
  // The page goes in the path: `?page=` is ignored and answers page 1 every time.
  for (let page = 1; page <= 500; page++) {
    const body = await getJson<Page>(`${OSEC}/${page}`);
    if (body.meta.page !== page) throw new Error(`OtterSec answered page ${body.meta.page} for page ${page}`);
    for (const program of body.verified_programs) out.set(program, {});
    if (page >= body.meta.total_pages) break;
  }
  type Named = { address: string; name?: string; repoUrl?: string };
  for (const row of await getJson<Named[]>(EXPLORER_VERIFIED)) {
    if (out.has(row.address)) out.set(row.address, { name: row.name, repoUrl: row.repoUrl });
  }
  return out;
}

/** The DEXes and AMMs Jupiter routes through, by program id. */
export const jupiterLabels = () => getJson<Record<string, string>>(JUPITER_LABELS);

/** Programs Brot reads (a reader exists) or has studied (a report in knowledge-base/ or docs/technical/). */
export const BROT_KNOWN: Record<string, { label: string; brot: "reader" | "studied" }> = {
  rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp: { label: "Pyth Solana Receiver", brot: "reader" },
  dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN: { label: "Meteora DBC", brot: "reader" },
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: { label: "Meteora DAMM v2", brot: "reader" },
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: { label: "Raydium CPMM", brot: "reader" },
  SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy: { label: "SPL Stake Pool", brot: "reader" },
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: { label: "Raydium CLMM", brot: "studied" },
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: { label: "Meteora DLMM", brot: "studied" },
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": { label: "pump.fun", brot: "studied" },
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: { label: "PumpSwap", brot: "studied" },
  HistoryJTGbKQD2mRgLZ3XhqHnN811Qpez8X9kCcGHoa: { label: "Jito Validator History", brot: "studied" },
};
