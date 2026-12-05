/**
 * Purpose: what scripts/capture-fixtures-campaigns.ts reads with (Sprint 45, the regression proof): one JSON-RPC call,
 *          retried on a rate limit, whose every error names the method and never the URL, its path or its query (a
 *          keyed URL carries its key there); and the length of the ELF a ProgramData account holds after its header,
 *          so the capture can check that nothing but zero padding follows it.
 * Version: 0.1.1 (the fix round: a network or body error rethrown without the URL or the runtime's own error)
 * Sprint:  45 (the regression proof)
 */

/** A JSON-RPC caller of `url`: each call retried five times on 429, then refused naming the method only. A network
 * failure, an unreadable body and an RPC error are each rethrown as a new error with no `cause`, so neither the
 * runtime's message nor its `path` (which holds the URL) reaches a log. */
export function rpcCaller(url: string) {
  let id = 0;
  return async function call(method: string, params: unknown[]): Promise<any> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const body = JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params });
      let response: Response;
      try {
        response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
      } catch {
        throw new Error(`${method}: network error (RPC URL withheld)`);
      }
      if (response.status === 429) {
        await Bun.sleep(3_000 * 2 ** attempt);
        continue;
      }
      let json: any;
      try {
        json = await response.json();
      } catch {
        throw new Error(`${method}: HTTP ${response.status}, no JSON body (RPC URL withheld)`);
      }
      if (json?.error) throw new Error(`${method}: RPC error ${Number(json.error.code)} (RPC URL withheld)`);
      return json?.result;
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
