/**
 * Purpose: a classic SPL Token mint's 82 bytes for the v5 stack's burn questions (Sprint 36 lane s36b): no mint
 *          authority (the `SupplyAtMost` reader refuses a live one), the given supply, 6 decimals, initialized, no
 *          freeze authority. Written in place on the local surfnet only; a burn is the same write with a lower supply.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
export function mintBytes(supply: bigint, decimals = 6): Uint8Array {
  const bytes = new Uint8Array(82);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0, true); // COption<Pubkey> mint authority: None
  view.setBigUint64(36, supply, true);
  bytes[44] = decimals;
  bytes[45] = 1; // is_initialized
  view.setUint32(46, 0, true); // COption<Pubkey> freeze authority: None
  return bytes;
}
