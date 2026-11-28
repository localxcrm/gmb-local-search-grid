# Fixtures do @gbp/maps-parser

**Todas as fixtures aqui são SINTÉTICAS.** Os negócios, endereços, telefones, sites,
IDs (Place ID, feature ID, KG ID), coordenadas, textos de reviews e autores foram
inventados. Nenhuma fixture veio de uma captura do Google Maps, nem de outra extensão.

Só o **layout** (em que posição fica cada campo) é real: ele segue a estrutura medida no
tráfego do Google Maps em 2026-11-18 (`hl=en`), a mesma descrita pelo `DEFAULT_PARSER_MAP`
(id `1-2026-11`, `version: 1`) em `src/parser-map.ts`.

Os arquivos são gerados por `generate.mjs`, que é a fonte legível dos dados:

```sh
pnpm --filter @gbp/maps-parser fixtures         # reescreve os arquivos
pnpm --filter @gbp/maps-parser fixtures:check   # falha se algum estiver desatualizado
```

Não edite os `.txt`/`.html`/`.json` à mão: mude `generate.mjs` e gere de novo.

| Arquivo                       | Conteúdo                                                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `place-network.txt`           | Resposta de `/maps/preview/place`: prefixo `)]}'\n`, raiz com 32 posições, nó do lugar em `root[6]` (260 posições).                                                                                                             |
| `place-network.expected.json` | `PlaceDetails` esperado ao parsear `place-network.txt` (CID derivado do feature ID, acima de 2^53; sem `claimed`, que não tem path confirmado).                                                                                 |
| `place-network-partial.txt`   | Lugar com `[10]`, `[78]` e `[89]` vazios: os IDs só aparecem mais fundo (dentro de URLs), para as heurísticas. `root[7]` é um irmão "nearby" fora do nó do lugar que não pode ser usado.                                        |
| `app-state.html`              | Página com `window.APP_INITIALIZATION_STATE=[...]` no formato histórico (**não confirmado**): `state[3][6]` é uma string `)]}'\n[...]` com o lugar em `[6]`; `state[3][2]` é uma string com a lista em `[64]`.                  |
| `search-results.txt`          | Resposta de `/search?tbm=map`: lista em `root[64]`. Entrada orgânica: nó em `entry[1]`. Patrocinada: sem `entry[1]`, nó em `entry[5][15]`, só a categoria primária. Inclui anúncio + orgânico do mesmo lugar e itens inválidos. |
| `reviews-network.txt`         | Corpo batchexecute (`rpcids=qv9Egd`) da 1ª página de reviews: chunks com tamanho, frame `wrb.fr`, JSON interno `[null, token, [entradas]]`. Inclui entrada sem id, nota 0, id duplicado e entrada que não é array.              |
| `reviews-network-page2/3.txt` | Páginas seguintes (10 e 5 reviews válidos); a última vem sem token.                                                                                                                                                             |
| `updates-network.txt`         | Resposta de `/maps/preview/localposts`: lista em `root[0][1]`, token em `root[1]`. Inclui post sem texto nem data e id duplicado.                                                                                               |
| `updates-network-page2.txt`   | Segunda (última) página de posts, sem token.                                                                                                                                                                                    |

Campos, relativos ao nó do lugar: `name [11]`, `categories [13]`, `address [39]`
(`[18]` traz "Nome, endereço"), `lat [9,2]`, `lng [9,3]`, `featureId [10]`,
`placeId [78]`, `kgId [89]`, `website [7,0]`, `phone [178,0,0]`, `rating [4,7]`,
`reviewCount [4,8]`.

Review, relativo à entrada da lista: id `[0,0]`, nota `[0,2,0,0]`, texto
`[0,2,15,0,0]`, fotos anexadas `[0,2,2]`, data em microssegundos `[0,1,2]`, data
relativa `[0,1,6]`, resposta do dono (texto `[0,3,14,0,0]`, data `[0,3,1]`, relativa
`[0,3,3]`), nº de reviews do autor `[0,1,4,5,5]`, rótulo do autor `[0,1,4,5,10,0]`.
O nome `[0,1,4,5,0]` e a foto `[0,1,4,5,1]` do autor existem nas fixtures de propósito e
**nunca** são lidos.

Post, relativo à entrada: texto `[1,0,0,0]`, data em segundos `[2,0]`, data formatada
`[12]`, CTA (url `[4,1]`, rótulo `[4,2]`), mídia `[5]`, id `[6]`.

## Quando o layout do Maps mudar

1. Observe, no seu próprio navegador, as respostas que o Maps **já baixou**. Não faça
   requisições extras ao Google para gerar fixtures e não commite capturas.
2. Anote só as posições dos campos e ajuste `generate.mjs` (dados continuam inventados).
3. Publique um parser map novo pelo `/api/config` com `version` maior, ou atualize o
   `DEFAULT_PARSER_MAP` e o id.
4. Gere as fixtures de novo e atualize os testes em `src/*.test.ts`.
