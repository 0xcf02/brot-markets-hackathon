// Purpose: turn the census's accounts into IDL text and program facts: a PMP account's data in the client's order
//          (uncompress, then decode; `unpackDirectData` in clients/js/src/packData.ts), its URL and external-account
//          sources; Anchor's `anchor:idl` account (discriminator, length, zlib); and whether a program can still be
//          upgraded, read from loader v3's ProgramData header or loader v4's own header, never from the binary.
// Version: 0.0.1
// Sprint:  none (research, 2026-11-14: the founder's IDL census)

import { gunzipSync, inflateSync } from "node:zlib";

import { address, createAddressWithSeed, getBase58Decoder, getProgramDerivedAddress } from "@solana/kit";

import { getAccounts, retry, type Account } from "./rpc";
import { HEADER_LEN, type Header } from "./sources";

export type Content = { text: string } | { error: string };
const base58 = (bytes: Uint8Array) => getBase58Decoder().decode(bytes);
const failure = (error: unknown): Content => ({ error: String(error).replace(/\s+/g, " ").slice(0, 120) });

export function decompress(bytes: Buffer, compression: number): Buffer {
  if (compression === 1) return gunzipSync(bytes);
  if (compression === 2) return inflateSync(bytes);
  return bytes;
}

/** Encoding 1 is UTF-8 (and 0, None, is read the same way); 2 and 3 are base58 and base64 text of the bytes. */
export function decode(bytes: Buffer, encoding: number): string {
  if (encoding === 2) return base58(bytes);
  if (encoding === 3) return bytes.toString("base64");
  return bytes.toString("utf8");
}

/** A URL source is fetched only over https, with a timeout and a size cap. */
async function fetchUrl(url: string): Promise<string> {
  if (!/^https:\/\/[^\s]+$/.test(url)) throw new Error("the URL source is not an https URL");
  return retry(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`${response.status} at the URL source`);
    const text = await response.text();
    if (text.length > 8_000_000) throw new Error("URL source over 8 MB");
    return text;
  });
}

/** The content a PMP header points at: inline (0), behind a URL (1) or in another account (2). */
export async function pmpContent(header: Header, data: Buffer): Promise<Content> {
  const body = data.subarray(HEADER_LEN, HEADER_LEN + header.dataLength);
  try {
    if (header.dataSource === 0) return { text: decode(decompress(body, header.compression), header.encoding) };
    if (header.dataSource === 1) {
      return { text: await fetchUrl(decode(decompress(body, header.compression), header.encoding)) };
    }
    if (header.dataSource === 2) {
      const external = base58(body.subarray(0, 32));
      const offset = body.readUInt32LE(32);
      const length = body.readUInt32LE(36);
      const account = (await getAccounts([external])).get(external);
      if (!account) return { error: "the external account does not exist" };
      const slice = account.data.subarray(offset, length ? offset + length : undefined);
      return { text: decode(decompress(slice, header.compression), header.encoding) };
    }
    return { error: `unknown data source ${header.dataSource}` };
  } catch (error) {
    return failure(error);
  }
}

/** Anchor hard-codes `IdlAccount`'s discriminator (anchor-lang `idl.rs`); it is not the hash of the struct's name.
 *  Seen on pump.fun's IDL account `AYgC53tU…` on 2026-11-14. */
const IDL_ACCOUNT = Buffer.from([24, 70, 98, 191, 58, 144, 123, 158]);

/** Anchor's IDL address: `create_with_seed(find_program_address(&[], program), "anchor:idl", program)`. */
export async function anchorIdlAddress(program: string): Promise<string> {
  const [base] = await getProgramDerivedAddress({ programAddress: address(program), seeds: [] });
  return createAddressWithSeed({ baseAddress: base, programAddress: address(program), seed: "anchor:idl" });
}

/** Null when the account does not exist; an error when it exists but is not this program's IdlAccount. */
export function anchorContent(program: string, account: Account | null | undefined): Content | null {
  if (!account) return null;
  if (account.owner !== program) return { error: "the anchor:idl address belongs to another program" };
  const data = account.data;
  if (data.length < 44 || !data.subarray(0, 8).equals(IDL_ACCOUNT)) return { error: "not an Anchor IdlAccount" };
  try {
    return { text: inflateSync(data.subarray(44, 44 + data.readUInt32LE(40))).toString("utf8") };
  } catch (error) {
    return failure(error);
  }
}

const LOADER_V3 = "BPFLoaderUpgradeab1e11111111111111111111111";
const LOADER_V4 = "LoaderV411111111111111111111111111111111111";
const IMMUTABLE_LOADERS = new Set([
  "BPFLoader1111111111111111111111111111111111",
  "BPFLoader2111111111111111111111111111111111",
]);
/** `closed`: a loader v3 program whose ProgramData account is gone (`solana program close`). Its program account
 *  stays executable and its IDL may stay published, but it runs nothing. */
export type ProgramFacts = {
  exists: boolean;
  closed: boolean;
  loader: string;
  upgradeable: boolean | null;
  deploySlot: number | null;
};

/** Two small reads per program: its account (48 bytes) and, under loader v3, its ProgramData header (45 bytes). */
export async function programFacts(programs: string[]): Promise<Map<string, ProgramFacts>> {
  const heads = await getAccounts(programs, 100, { offset: 0, length: 48 });
  const dataAddress = new Map<string, string>();
  for (const [program, account] of heads) {
    if (account?.owner === LOADER_V3 && account.data.readUInt32LE(0) === 2) {
      dataAddress.set(program, base58(account.data.subarray(4, 36)));
    }
  }
  const programData = await getAccounts([...dataAddress.values()], 100, { offset: 0, length: 45 });
  const out = new Map<string, ProgramFacts>();
  for (const program of programs) {
    const account = heads.get(program);
    const facts: ProgramFacts = { exists: false, closed: false, loader: "none", upgradeable: null, deploySlot: null };
    if (account?.executable) Object.assign(facts, { exists: true, loader: account.owner });
    if (account?.executable && account.owner === LOADER_V3) {
      const data = programData.get(dataAddress.get(program) ?? "")?.data;
      facts.loader = "v3";
      if (!data) facts.closed = true;
      else Object.assign(facts, { upgradeable: data[12] === 1, deploySlot: Number(data.readBigUInt64LE(4)) });
    } else if (account?.executable && account.owner === LOADER_V4) {
      const status = Number(account.data.readBigUInt64LE(40)); // 0 retracted, 1 deployed, 2 finalized
      Object.assign(facts, { loader: "v4", closed: status === 0, upgradeable: status !== 2 });
      facts.deploySlot = Number(account.data.readBigUInt64LE(0));
    } else if (account?.executable && IMMUTABLE_LOADERS.has(account.owner)) facts.upgradeable = false;
    out.set(program, facts);
  }
  return out;
}
