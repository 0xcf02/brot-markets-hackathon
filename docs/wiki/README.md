# Brotpedia (docs.brot.markets)

Os verbetes da Brotpedia, a enciclopédia do Brot Markets, que mora em `docs.brot.markets`. Pedido do Lucas,
30/10/2026: uma página no estilo da Wikipédia, "simples, mas com o nosso humor, nosso jeitinho único de falar no
twitter", no lugar das sete páginas de 8/10, que descreviam o produto anterior (USDC, "markets", devnet).

**No ar desde 31/10/2026** (landing `0407b7e`), depois de ficar fora de 10/10 a 30/10 (`docsOffline: false` em
`services/landing/server.mjs`). Aberta aos buscadores desde 31/10/2026, com `robots.txt` e `sitemap.xml` gerados
pelo `build-docs.mjs`, por decisão do Lucas ("Pode liberar já").

**Como funciona.** Cada verbete é um arquivo aqui. `services/landing/scripts/build-docs.mjs` gera o HTML em
`services/landing/docs-site/` e guarda o menu. A página principal está em `scripts/docs-main-page.mjs`, e o visual em
`docs-site/brotpedia.css`. Um teste (`services/landing/tests/docs.test.mjs`) falha se um título, a linha "In one bite"
ou a descrição divergirem entre o arquivo e a página. Este README não vai ao ar.

**Verbete novo:** crie o arquivo com `title`, `description`, `image`, `caption` e `infobox` no topo
(`infobox: Chave=Valor; Chave=Valor`, links em Markdown valem), uma linha "In one bite" e o caminho no menu do script.
As imagens ficam em `docs-site/img/` (WebP de até 480 px, convertidos dos desenhos do kit dos BDs).

## Como os verbetes são escritos

- **Em inglês**, na voz do X: seco, curto, debochado. O formato imita a Wikipédia ("From Brotpedia, the free
  encyclopedia nobody can edit", caixa de informações, "Did you know...").
- **Cada número é um que a /welcome já mostra ao público:** faixas Loaf/Batch/Bakery (US$500, 2.500 e 10.000 em SOL),
  US$425 do Loaf no pote, criador com 1% a 1,5% das entradas, 10% do lado perdedor, Levain por 120 dias a partir do lançamento
  com 5 Loaf e 1 Batch, lançamento no mainnet com data anunciada depois da auditoria do código.
- **Nunca:** "bet" (só para dizer que não usamos), "devnet" (é "the preview"), "open source", token, airdrop,
  governança, nomes de sócios ou parceiros, números de uso.
- **Os papers** (Roll, Baguette, Pullman) aparecem como "in the oven". Entram quando forem atualizados pela spec do
  programa v5 e aprovados. O Quaso continua na /welcome, com liberação de um sócio.
