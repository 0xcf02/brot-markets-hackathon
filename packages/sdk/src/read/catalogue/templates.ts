/**
 * Purpose: the catalogue's sentence templates and search words (QUESTION-FORMATS-SPEC 1.0.2 sections 6.0 and 14:
 *          "the sentence comes from the catalogue's template for the format, in English and Portuguese, with the site's
 *          words of section 14"): one template per kind that opens today, the English being the site's template v1
 *          as it is public now (app/features/campaigns/sentence.ts), and one per format; and the words a search
 *          matches, per family. `{slot}` marks what a page fills in.
 * Version: 0.1.2 (Sprint 47: F3 measured from the opening; 0.1.1, Sprint 46: kinds 9 and 10's templates and words)
 * Sprint:  44 (lane qw); 46; 47
 *
 * `from` says where each text comes from: "site" (the English of today's public sentence) or "prop" (this lane's
 * proposal [PROP] for the founders). The format templates are proposals even where section 6 gives a Portuguese
 * example: they generalize it ("o preço" becomes "o valor", periods and counts become slots). The English search
 * words are the creation box's own (app/features/open-campaign/kinds.ts). Nothing here is shown on a page yet.
 */

export type Template = { readonly en: string; readonly pt: string; readonly from: "site" | "prop" };
export type WordList = { readonly en: readonly string[]; readonly pt: readonly string[] };

/** Today's kinds, template v1: the English is the sentence every campaign page shows now. */
export const KIND_TEMPLATES = {
  priceTouch: { en: "{asset} reaches {target}", pt: "{asset} chega a {target}", from: "site" },
  priceFalls: { en: "{asset} falls to {target}", pt: "{asset} cai para {target}", from: "site" },
  priceClose: { en: "{asset} closes at or above {target}", pt: "{asset} fecha em {target} ou acima", from: "site" },
  supply: {
    en: "{mint} supply falls to {target} raw units",
    pt: "o supply de {mint} cai para {target} unidades brutas",
    from: "site",
  },
  lock: {
    en: "Meteora pool {pool} reaches {target} liquidity units locked for good",
    pt: "a pool Meteora {pool} chega a {target} unidades de liquidez travadas para sempre",
    from: "site",
  },
  stakePool: {
    en: "Stake pool {pool} holds at least {target} SOL at the start of epoch {epoch}",
    pt: "a stake pool {pool} tem pelo menos {target} SOL no início da época {epoch}",
    from: "site",
  },
  stake: {
    en: "Validator {vote} has at least {target} SOL staked in epoch {epoch}",
    pt: "o validador {vote} tem pelo menos {target} SOL em stake na época {epoch}",
    from: "site",
  },
  curve: {
    en: "Meteora launch curve {curve} raises its full {target} SOL",
    pt: "a curva de lançamento Meteora {curve} levanta os seus {target} SOL inteiros",
    from: "site",
  },
  average: {
    en: "{token} averages at or above {target} per token in its Raydium pool",
    pt: "{token} fica em média em {target} por token ou mais na sua pool Raydium",
    from: "site",
  },
  // Sprint 46 [PROP]: kinds 9 and 10, the English the site writes for them (sentence-questions.ts), shown only on a
  // campaign of theirs, which the program opens only while the kind's switch is on. YES at the target itself ("at
  // least"), and by the deadline, which the page shows beside the sentence as for every kind.
  clockSlot: { en: "The network reaches slot {target}", pt: "a rede chega ao slot {target}", from: "prop" },
  clockEpoch: { en: "Epoch {target} starts", pt: "a época {target} começa", from: "prop" },
  stakeShare: {
    en: "Validator {vote} holds at least {target}% of the stake in epoch {epoch}",
    pt: "o validador {vote} tem pelo menos {target}% do stake na época {epoch}",
    from: "prop",
  },
} as const satisfies Record<string, Template>;

/** One template per format (section 6), for the rows that do not open today. */
export const FORMAT_TEMPLATES = {
  F1: { en: "{subject} reaches {target} by {date}", pt: "{subject} chega a {target} até {date}", from: "prop" },
  F2: {
    en: "{subject}, from the opening to {date}: Above or Below {line}?",
    pt: "{subject}, da abertura até {date}: acima ou abaixo de {line}?",
    from: "prop",
  },
  // Sprint 47: the measured period of section 14, "from the opening to <date>".
  F3: {
    en: "Does {a} rise more than {b}, in %, from the opening to {date}?",
    pt: "{a} sobe mais que {b}, em %, da abertura até o dia {date}?",
    from: "prop",
  },
  F4: {
    en: "Which rises most by {date}: {a}, {b}, {c} or {d}?",
    pt: "Qual sobe mais até o dia {date}: {a}, {b}, {c} ou {d}?",
    from: "prop",
  },
  F5: {
    en: "Where does {subject} close on {date}: {ranges}?",
    pt: "Onde o {subject} fecha em {date}: {ranges}?",
    from: "prop",
  },
  F7: {
    en: "Guess {subject}'s closing value on {date}.",
    pt: "Adivinhe o valor de fechamento de {subject} em {date}.",
    from: "prop",
  },
  // Sprint 51's fix round: F8 to F10 say what the site's own sentence says (L3): the date, the none, the periods named whole, and
  // F10's minimum change only when it is above 0 ({minimum} is "" or " by more than 5%"; a price that ends equal never counts).
  F8: {
    en: "Which gets there first by {date}: {a} or {b}, or none?",
    pt: "Qual chega primeiro até {date}: {a} ou {b}, ou nenhum?",
    from: "prop",
  },
  F9: {
    en: "In which period does {event}: {periods}?",
    pt: "Em que período {event}: {periods}?",
    from: "prop",
  },
  F10: {
    en: "How many of {subjects} end {date} {condition} than at the opening{minimum}: {ranges}?",
    pt: "Quantos de {subjects} terminam {date} {condition} do que na abertura{minimum}: {ranges}?",
    from: "prop",
  },
  F11: {
    en: "The order of {a}, {b} and {c} by their change to {date}.",
    pt: "A ordem de {a}, {b} e {c} pela variação até o dia {date}.",
    from: "prop",
  },
  F12: { en: "{a}, and {b}: both", pt: "{a} e {b}: as duas", from: "prop" },
} as const satisfies Record<string, Template>;

/** The words a search matches, per family; the English of today's kinds is the creation box's own list. */
export const WORDS = {
  price: {
    en: ["price", "touch", "reach", "hit", "fall", "drop", "above", "below", "usd", "dollar", "pyth", "feed"],
    pt: ["preço", "toca", "chega", "atinge", "cai", "queda", "acima", "abaixo", "dólar", "pyth"],
  },
  close: {
    en: ["close", "closes", "closing", "up", "down", "settle", "settles", "end", "ends", "flash", "minutes", "hour"],
    pt: ["fecha", "fechamento", "sobe", "desce", "termina", "minutos", "hora"],
  },
  burn: {
    en: ["supply", "burn", "burned", "burning", "token", "mint", "circulating"],
    pt: ["supply", "queima", "queimado", "token", "mint", "circulante"],
  },
  lock: {
    en: ["lock", "locked", "liquidity", "lp", "meteora", "damm", "pool", "permanent"],
    pt: ["trava", "travada", "liquidez", "lp", "meteora", "damm", "pool", "permanente"],
  },
  pool: {
    en: ["stake", "pool", "staking", "lst", "tvl", "deposit", "epoch"],
    pt: ["stake", "pool", "staking", "lst", "tvl", "depósito", "época"],
  },
  stake: {
    en: ["validator", "vote", "stake", "staked", "delegate", "delegation", "epoch", "active"],
    pt: ["validador", "voto", "stake", "delegação", "época", "ativo"],
  },
  curve: {
    en: ["graduate", "graduation", "curve", "bonding", "dbc", "launch", "launchpad", "meteora", "migrate", "fill"],
    pt: ["gradua", "graduação", "curva", "bonding", "dbc", "lançamento", "launchpad", "meteora", "migra"],
  },
  average: {
    en: ["average", "raydium", "cpmm", "token", "memecoin", "meme", "sustained", "holds", "stays", "twap"],
    pt: ["média", "raydium", "cpmm", "token", "memecoin", "sustentado", "mantém"],
  },
  // Sprint 46 [PROP]: the Clock (kind 9) and a validator's share (kind 10).
  clock: {
    en: ["slot", "slots", "epoch", "clock", "network", "starts"],
    pt: ["slot", "slots", "época", "relógio", "rede", "começa"],
  },
  share: {
    en: ["validator", "share", "percent", "stake", "delegation", "epoch"],
    pt: ["validador", "fatia", "porcentagem", "stake", "delegação", "época"],
  },
  fees: { en: ["fees", "earn", "earns", "revenue", "pays"], pt: ["taxas", "rende", "ganha", "receita", "paga"] },
  tips: { en: ["jito", "tips", "mev", "validator", "epoch"], pt: ["jito", "gorjetas", "mev", "validador", "época"] },
  ledger: {
    en: ["network fees", "priority fees", "burned", "transactions", "volume", "program"],
    pt: ["taxas de rede", "taxas de prioridade", "queimadas", "transações", "volume", "programa"],
  },
  count: {
    en: ["how many", "launches", "mints", "badges", "count"],
    pt: ["quantos", "lançamentos", "mints", "badges"],
  },
  compare: {
    en: ["more than", "versus", "beats", "which", "most"],
    pt: ["mais que", "contra", "ganha de", "qual", "mais"],
  },
} as const satisfies Record<string, WordList>;
