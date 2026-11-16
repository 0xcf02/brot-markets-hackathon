// Purpose: read any IDL the census meets into one shape: its name, its format, and each account type's fields as
//          flat paths with a type ("metrics.total_protocol_a_fee: u64"). Handles Anchor 0.30+ (fields in `types`),
//          Anchor before 0.30 and Shank (fields on the account), and Codama's `rootNode`. Nested structs are opened
//          three levels deep, arrays of structs as "name[]."; names are put in snake_case so one classifier fits all.
// Version: 0.0.1
// Sprint:  none (research, 2026-11-14: the founder's IDL census)

export type Field = { path: string; type: string };
export type AccountShape = { name: string; fields: Field[] };
export type Shape = {
  name: string | null;
  format: "anchor" | "anchor-legacy" | "shank" | "codama";
  accounts: AccountShape[];
  instructions: number;
  events: number;
};

// IDLs are third-party JSON in four dialects; they are walked defensively rather than typed.
type Json = any;
const MAX_DEPTH = 3;
export const snake = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
const list = (value: Json): Json[] => (Array.isArray(value) ? value : []);

export function shape(idl: Json): Shape {
  if (idl?.kind === "rootNode") return codama(idl);
  const types = new Map<string, Json>(list(idl?.types).map((entry: Json) => [entry?.name, entry?.type]));
  const accounts = list(idl?.accounts).map((account: Json) => ({
    name: String(account?.name ?? "?"),
    fields: anchorFields(account?.type ?? types.get(account?.name), types, "", 0),
  }));
  const origin = idl?.metadata?.origin;
  const format = origin === "shank" ? "shank" : idl?.metadata?.spec ? "anchor" : "anchor-legacy";
  const name = idl?.metadata?.name ?? idl?.name ?? null;
  return { name, format, accounts, instructions: list(idl?.instructions).length, events: list(idl?.events).length };
}

const definedName = (type: Json): string | undefined =>
  type?.defined === undefined ? undefined : typeof type.defined === "string" ? type.defined : type.defined?.name;

export function anchorType(type: Json): string {
  if (typeof type === "string") return type === "publicKey" ? "pubkey" : type;
  const defined = definedName(type);
  if (defined) return defined;
  if (type?.array) return `[${anchorType(type.array[0])}; ${typeof type.array[1] === "number" ? type.array[1] : "?"}]`;
  if (type?.option) return `Option<${anchorType(type.option)}>`;
  if (type?.coption) return `COption<${anchorType(type.coption)}>`;
  if (type?.vec) return `Vec<${anchorType(type.vec)}>`;
  return "?";
}

function anchorFields(struct: Json, types: Map<string, Json>, prefix: string, depth: number): Field[] {
  if (struct?.kind !== "struct") return [];
  const out: Field[] = [];
  for (const field of list(struct.fields)) {
    if (typeof field !== "object" || !field?.name) continue; // tuple structs carry bare types
    const path = prefix + snake(String(field.name));
    const element = field.type?.array ? field.type.array[0] : undefined;
    const inner = types.get(definedName(field.type) ?? definedName(element) ?? "");
    if (inner?.kind === "struct" && depth < MAX_DEPTH) {
      out.push(...anchorFields(inner, types, `${path}${element ? "[]" : ""}.`, depth + 1));
    } else out.push({ path, type: anchorType(field.type) });
  }
  return out;
}

function codama(root: Json): Shape {
  const program = root.program ?? {};
  const types = new Map<string, Json>(list(program.definedTypes).map((entry: Json) => [entry?.name, entry?.type]));
  const accounts = list(program.accounts).map((account: Json) => ({
    name: String(account?.name ?? "?"),
    fields: codamaFields(account?.data, types, "", 0),
  }));
  const events = list(program.events).length;
  return {
    name: program.name ?? null,
    format: "codama",
    accounts,
    instructions: list(program.instructions).length,
    events,
  };
}

/** Codama wraps a type in size, offset and prefix nodes; the field's meaning is in the innermost one. */
const WRAPPERS = new Set([
  "fixedSizeTypeNode",
  "sizePrefixTypeNode",
  "hiddenPrefixTypeNode",
  "hiddenSuffixTypeNode",
  "preOffsetTypeNode",
  "postOffsetTypeNode",
  "sentinelTypeNode",
]);
const unwrap = (type: Json): Json => (WRAPPERS.has(type?.kind) ? unwrap(type.type) : type);

export function codamaType(node: Json): string {
  const type = unwrap(node);
  switch (type?.kind) {
    case "numberTypeNode":
      return String(type.format);
    case "booleanTypeNode":
      return "bool";
    case "publicKeyTypeNode":
      return "pubkey";
    case "definedTypeLinkNode":
      return String(type.name);
    case "arrayTypeNode":
      return `[${codamaType(type.item)}; ${type.count?.value ?? "?"}]`;
    case "optionTypeNode":
    case "zeroableOptionTypeNode":
    case "remainderOptionTypeNode":
      return `Option<${codamaType(type.item)}>`;
    default:
      return String(type?.kind ?? "?").replace(/TypeNode$/, "");
  }
}

function codamaFields(node: Json, types: Map<string, Json>, prefix: string, depth: number): Field[] {
  const struct = unwrap(node);
  if (struct?.kind !== "structTypeNode") return [];
  const out: Field[] = [];
  for (const field of list(struct.fields)) {
    const path = prefix + snake(String(field?.name ?? "?"));
    const type = unwrap(field?.type);
    const element = type?.kind === "arrayTypeNode" ? unwrap(type.item) : undefined;
    const link = element ?? type;
    const inner = link?.kind === "definedTypeLinkNode" ? types.get(link.name) : link;
    if (unwrap(inner)?.kind === "structTypeNode" && depth < MAX_DEPTH) {
      out.push(...codamaFields(inner, types, `${path}${element ? "[]" : ""}.`, depth + 1));
    } else out.push({ path, type: codamaType(field?.type) });
  }
  return out;
}
