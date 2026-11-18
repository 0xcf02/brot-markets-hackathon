/**
 * Purpose: what scripts/capture-fixtures-campaigns.ts reads with (Sprint 45, the regression proof): one JSON-RPC call,
 *          retried on a rate limit, whose errors never carry the URL; and the length of the ELF a ProgramData account
 *          holds after its header, so the capture can check that nothing but zero padding follows it.
 * Version: 0.1.0
 * Sprint:  45 (the regression proof)
 */

/** A JSON-RPC caller of `url`: each call retried five times on 429, then refused naming the method only. */
export function rpcCaller(url: string) {
  let id = 0;
  return async function call(method: string, params: unknown[]): Promise<any> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const body = JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params });
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
      if (response.status === 429) {
        await Bun.sleep(3_000 * 2 ** attempt);
        continue;
      }
      const json: any = await response.json();
      if (json.error) throw new Error(`${method}: ${json.error.code} ${json.error.message}`);
      return json.result;
    }
    throw new Error(`${method}: rate limited; the orchestrator runs this with CAPTURE_RPC_URL`);
  };
}

/** The ELF's own length: the end of its section headers or of its last segment, whichever is later. */
export function elfLength(elf: Buffer): number {
  if (elf.readUInt32BE(0) !== 0x7f454c46) throw new Error("the ProgramData does not hold an ELF after its header");
  let end = Number(elf.readBigUInt64LE(0x28)) + elf.readUInt16LE(0x3a) * elf.readUInt16LE(0x3c);
  const [phoff, phsize, phnum] = [Number(elf.readBigUInt64LE(0x20)), elf.readUInt16LE(0x36), elf.readUInt16LE(0x38)];
  for (let i = 0; i < phnum; i++) {
    const at = phoff + i * phsize;
    end = Math.max(end, Number(elf.readBigUInt64LE(at + 8) + elf.readBigUInt64LE(at + 32)));
  }
  return end;
}
