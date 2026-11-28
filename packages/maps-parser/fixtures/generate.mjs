/**
 * Generates the SYNTHETIC fixtures of @gbp/maps-parser.
 *
 *   node fixtures/generate.mjs          writes the files next to this script
 *   node fixtures/generate.mjs --check  fails when a file is out of date
 *
 * Every business, address, phone, id, text and author below is INVENTED.
 * Only the LAYOUT (which position holds which field) follows the structure
 * measured on real Google Maps traffic on 2026-11-18, the one described by
 * DEFAULT_PARSER_MAP in src/parser-map.ts. Nothing here was captured.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const XSSI = ")]}'\n";

/** Array of `length` nulls with the given positions filled in. */
function sparse(length, entries) {
  const out = Array(length).fill(null);
  for (const [index, value] of Object.entries(entries)) out[Number(index)] = value;
  return out;
}

const micros = (iso) => Date.parse(iso) * 1000;
const seconds = (iso) => Date.parse(iso) / 1000;

// ---------------------------------------------------------------- places

/**
 * Place node (about 260 positions). Field positions, relative to the node:
 * rating [4,7] · reviewCount [4,8] · website [7,0] · lat [9,2] · lng [9,3] ·
 * featureId [10] · name [11] · categories [13] · "Name, address" [18] ·
 * address [39] · placeId [78] · kgId [89] · phone [178,0,0].
 */
function placeNode(p) {
  return sparse(260, {
    0: 'synthetic-place-node',
    ...(p.rating !== undefined ? { 4: sparse(9, { 7: p.rating, 8: p.reviewCount }) } : {}),
    ...(p.website ? { 7: [p.website, new URL(p.website).host] } : {}),
    ...(p.lat !== undefined ? { 9: [null, null, p.lat, p.lng] } : {}),
    ...(p.featureId ? { 10: p.featureId } : {}),
    ...(p.name ? { 11: p.name } : {}),
    ...(p.categories ? { 13: p.categories } : {}),
    ...(p.address ? { 18: `${p.name}, ${p.address}`, 39: p.address } : {}),
    ...(p.placeId ? { 78: p.placeId } : {}),
    ...(p.kgId ? { 89: p.kgId } : {}),
    ...(p.phone ? { 178: [[p.phone, [[p.phone.replace(/\D/g, ''), 1]]]] } : {}),
    ...(p.extra ?? {}),
  });
}

const PADARIA = {
  name: 'Padaria Lua Inventada',
  categories: ['Padaria', 'Cafeteria', 'Confeitaria'],
  placeId: 'ChIJSyntheticPadariaLua0001',
  featureId: '0x94ce59a1b2c3d4e5:0xe3b0c44298fc1c14',
  kgId: '/g/11synthetic01',
  lat: -23.5617,
  lng: -46.6559,
  address: 'Rua Ficticia, 123 - Vila Inventada, Cidade Exemplo - EX, 00000-000',
  phone: '+55 11 5555-0101',
  website: 'https://padaria-lua-inventada.example',
  rating: 4.6,
  reviewCount: 128,
};

const CAFE = {
  name: 'Cafe Cometa Imaginario',
  categories: ['Cafeteria', 'Padaria'],
  placeId: 'ChIJSyntheticCafeCometa0003',
  featureId: '0x94ce59ffff000001:0x0000000000000abc',
  lat: -23.5601,
  lng: -46.6581,
  rating: 4.2,
  reviewCount: 57,
};

const CONFEITARIA = {
  name: 'Confeitaria Nuvem Ficticia',
  categories: ['Confeitaria'],
  placeId: 'ChIJSyntheticConfeitaria004',
  lat: -23.5633,
  lng: -46.6522,
  rating: 3.9,
  reviewCount: 12,
};

/** Only ever appears as a sponsored entry. */
const DOCERIA = {
  name: 'Doceria Patrocinada Ficticia',
  categories: ['Doceria'],
  featureId: '0x94ce59ffff000002:0x0000000000000def',
  lat: -23.5644,
  lng: -46.6511,
  rating: 4.8,
  reviewCount: 9,
};

/** A place response: root with 32 positions, place node at root[6]. */
function placeResponse(node, extraRoot = {}) {
  return (
    XSSI + JSON.stringify(sparse(32, { 0: 'synthetic-place-response', 6: node, ...extraRoot }))
  );
}

/**
 * Place whose id positions ([10], [78], [89]) are empty: the ids only show up
 * deeper inside the node (in URLs), for the heuristics. root[7] is an
 * unrelated "nearby" sibling OUTSIDE the place node that must not be used.
 */
const FERRAGENS_NODE = placeNode({
  name: 'Ferragens Estrela Ficticia',
  categories: ['Loja de ferragens'],
  lat: -22.9,
  lng: -43.2,
  address: 'Avenida Imaginaria, 900 - Bairro Modelo, Cidade Exemplo - EX',
  extra: {
    6: [['https://maps.example/data=!4m2!3m1!1s0x94ce5aaaabbbbccc:0x00000000075bcd15!8m2']],
    12: [
      null,
      [
        [
          'review link',
          'https://search.example/local/writereview?placeid=ChIJSyntheticFerragens0002',
        ],
      ],
    ],
    17: [[null, '/g/11synthkgferr']],
  },
});

// ---------------------------------------------------------------- search

const organic = (place) => [null, placeNode(place)];
/** Sponsored entries have no entry[1]; the node sits at entry[5][15]. */
const sponsored = (place) => {
  const { placeId: _placeId, kgId: _kgId, ...rest } = place;
  const node = placeNode({ ...rest, categories: place.categories.slice(0, 1) });
  return sparse(6, { 0: 'synthetic-ad', 5: sparse(16, { 15: node }) });
};

const SEARCH_LIST = [
  sponsored(PADARIA), // ad first, same place as the next (organic) entry
  organic(PADARIA),
  organic(CAFE),
  organic(CONFEITARIA),
  organic({ categories: ['Padaria'], placeId: 'ChIJSyntheticSemNome000005' }),
  organic({ name: 'Lugar Sem Categoria Ficticio', placeId: 'ChIJSyntheticSemCategoria06' }),
  organic(PADARIA), // plain duplicate
  'not-a-result',
  sponsored(DOCERIA), // ad without an organic twin
  sponsored(CAFE), // ad after its organic twin
];

/** A search response: list at root[64]. */
function searchResponse(list) {
  return XSSI + JSON.stringify(sparse(65, { 0: 'synthetic-search-response', 64: list }));
}

// ---------------------------------------------------------------- reviews

/**
 * One review list entry E (the review is E[0]). Positions relative to E:
 * id [0,0] · time µs [0,1,2] · author block [0,1,4,5] (name [..,0] and photo
 * [..,1] exist on purpose and are NEVER read; review count [..,5]; photo
 * count [..,6]; label [..,10,0]) · relative date [0,1,6] · rating [0,2,0,0] ·
 * attached photos [0,2,2] · text [0,2,15,0,0] · owner reply: time µs [0,3,1],
 * relative [0,3,3], text [0,3,14,0,0].
 */
function reviewEntry(r) {
  const n = String(r.n).padStart(4, '0');
  const author = sparse(11, {
    0: r.author,
    1: `https://lh3.example.invalid/synthetic-photo-${r.n}.jpg`,
    2: [`https://www.google.com/maps/contrib/${String(r.n).padStart(18, '0')}`],
    ...(r.authorReviews !== undefined ? { 5: r.authorReviews } : {}),
    ...(r.authorPhotos !== undefined ? { 6: r.authorPhotos } : {}),
    ...(r.label ? { 10: [r.label] } : {}),
  });
  const meta = sparse(7, {
    ...(r.time !== undefined ? { 2: r.time } : {}),
    4: sparse(6, { 5: author }),
    ...(r.relative ? { 6: r.relative } : {}),
  });
  const content = sparse(16, {
    0: [r.rating],
    ...(r.photos !== undefined
      ? {
          2: Array.from({ length: r.photos }, (_, i) => [
            `synthetic-review-photo-${r.n}-${i + 1}`,
            `https://lh3.example.invalid/synthetic-review-photo-${r.n}-${i + 1}.jpg`,
          ]),
        }
      : {}),
    ...(r.text ? { 15: [[r.text]] } : {}),
  });
  const owner = r.owner
    ? sparse(15, {
        ...(r.owner.time !== undefined ? { 1: r.owner.time } : {}),
        ...(r.owner.relative ? { 3: r.owner.relative } : {}),
        ...(r.owner.text ? { 14: [[r.owner.text]] } : {}),
      })
    : null;
  return [[r.id === null ? null : (r.id ?? `SyntheticReview${n}`), meta, content, owner]];
}

/**
 * A batchexecute body as the page receives it: XSSI prefix, then
 * length-prefixed chunks. The reviews RPC answers with
 * `[null, nextPageToken, [entries]]` as a JSON string inside a `wrb.fr` frame.
 */
function batchExecuteBody(rpcId, payload) {
  const chunks = [
    [['wrb.fr', rpcId, JSON.stringify(payload), null, null, null, 'generic']],
    [
      ['di', 38],
      ['af.httprm', 38, '-1234567890123456789', 7],
    ],
    [['e', 4, null, null, 1234]],
  ];
  return `${XSSI}\n${chunks
    .map((c) => JSON.stringify(c))
    .map((t) => `${t.length + 2}\n${t}\n`)
    .join('')}`;
}

const reviewsBody = (entries, nextToken) => batchExecuteBody('qv9Egd', [null, nextToken, entries]);

const REVIEWS_PAGE_1 = [
  reviewEntry({
    n: 1,
    author: 'Autora Inventada Um',
    authorReviews: 57,
    authorPhotos: 31,
    label: 'Local Guide · 57 reviews',
    rating: 5,
    photos: 2,
    text: 'Pão excelente e atendimento rápido. Recomendo o café da manhã!',
    time: micros('2026-10-01T10:00:00Z'),
    relative: 'a month ago',
    owner: {
      text: 'Obrigado pela visita! Volte sempre.',
      time: micros('2026-10-03T10:00:00Z'),
      relative: 'a month ago',
    },
  }),
  reviewEntry({
    n: 2,
    author: 'Fictional Writer Two',
    authorReviews: 3,
    label: '3 reviews',
    rating: 4,
    text: 'Great coffee, friendly staff. The coffee was great and the bread was fresh.',
    relative: '3 weeks ago', // no exact time: the date becomes approximate
  }),
  reviewEntry({
    n: 3,
    author: 'Pessoa Ficticia Tres',
    rating: 2,
    text: 'Demorou muito e o café veio frio.',
    relative: 'há 2 meses',
    owner: { text: 'Sentimos muito, vamos melhorar.', relative: 'há um mês' },
  }),
  reviewEntry({
    n: 4,
    id: null, // skipped: no id
    author: 'Sem Id Ficticio',
    rating: 5,
    text: 'Entry without an id must be skipped',
    time: micros('2026-09-01T10:00:00Z'),
  }),
  reviewEntry({
    n: 5,
    author: 'Nota Zero Ficticia',
    rating: 0, // skipped: not a 1-5 rating
    text: 'Rating zero must be skipped',
    time: micros('2026-09-02T10:00:00Z'),
  }),
  reviewEntry({
    n: 6,
    id: 'SyntheticReview0001', // dropped: duplicate id
    author: 'Duplicata Ficticia',
    rating: 1,
    text: 'Duplicate id must be dropped',
    time: micros('2026-09-03T10:00:00Z'),
  }),
  'not-an-entry',
  reviewEntry({
    n: 8,
    author: 'Only Stars Fictional',
    label: '12 reviews', // count only in the label
    rating: 3,
    photos: 0,
    time: seconds('2026-07-15T09:00:00Z'), // seconds on purpose: the unit is detected
  }),
  reviewEntry({
    n: 9,
    author: 'Guia Imaginaria Nove',
    authorReviews: 8,
    label: 'Local Guide · 8 reviews',
    rating: 5,
    photos: 1,
    text: 'Melhor pão de queijo da região, sempre quentinho.',
    time: micros('2026-11-10T15:30:00Z'),
    relative: 'a week ago',
    owner: { text: 'Que bom que gostou!', time: micros('2026-11-10T18:00:00Z') },
  }),
  reviewEntry({
    n: 10,
    author: 'Cliente Inventado Dez',
    authorReviews: 4,
    label: '4 reviews',
    rating: 1,
    text: 'Fila enorme no sábado e o pão acabou cedo.',
    time: micros('2026-06-02T08:00:00Z'),
    relative: '5 months ago',
  }),
];

const REVIEW_TEXTS = [
  'Atendimento simpático e café sempre fresco.',
  'Bread was fresh, the place is clean and quiet.',
  'Preço justo e pão quentinho de manhã.',
  null, // rating only
  'Good pastries, a bit crowded on weekends.',
  'Voltarei mais vezes, a confeitaria é ótima.',
  null,
  'Coffee could be hotter, staff was friendly.',
];

/** Deterministic filler reviews for the following pages (all valid). */
function fillerReviews(from, count) {
  return Array.from({ length: count }, (_, i) => {
    const n = from + i;
    const guide = n % 3 === 0;
    const authorReviews = 2 + ((n * 7) % 40);
    const day = String(1 + ((n * 5) % 27)).padStart(2, '0');
    const month = String(1 + ((n * 3) % 10)).padStart(2, '0');
    const year = n % 4 === 0 ? 2025 : 2026;
    const text = REVIEW_TEXTS[n % REVIEW_TEXTS.length];
    return reviewEntry({
      n,
      author: `Autor Ficticio ${n}`,
      authorReviews,
      label: guide ? `Local Guide · ${authorReviews} reviews` : `${authorReviews} reviews`,
      rating: 1 + ((n * 3) % 5),
      photos: n % 4 === 1 ? 1 + (n % 3) : 0,
      ...(text ? { text } : {}),
      time: micros(`${year}-${month}-${day}T12:00:00Z`),
      ...(n % 2 === 0
        ? {
            owner: {
              text: 'Obrigado pelo comentário!',
              time: micros(`${year}-${month}-${day}T20:00:00Z`),
            },
          }
        : {}),
    });
  });
}

// ---------------------------------------------------------------- posts

/**
 * One update (post). Positions relative to the post: text [1,0,0,0] ·
 * time in SECONDS [2,0] · CTA url [4,1] and label [4,2] · media [5] ·
 * id [6] (decimal string) · formatted date [12].
 */
function postEntry(p) {
  return sparse(13, {
    0: 'synthetic-post',
    ...(p.text ? { 1: [[[p.text]]] } : {}),
    ...(p.time !== undefined ? { 2: [p.time] } : {}),
    ...(p.cta ? { 4: [null, p.cta.url ?? null, p.cta.label] } : {}),
    ...(p.media
      ? { 5: [[`https://lh3.example.invalid/synthetic-post-${p.media}.jpg`, 640, 480]] }
      : {}),
    6: p.id,
    ...(p.formatted ? { 12: p.formatted } : {}),
  });
}

const POSTS = [
  postEntry({
    id: '7000000000000000001',
    text: 'Novo cardápio de outono: pães de abóbora e café com canela. Venha provar!',
    time: seconds('2026-11-01T12:00:00Z'),
    formatted: 'Nov 1, 2026',
    cta: { url: 'https://padaria-lua-inventada.example/outono', label: 'Learn more' },
    media: 1,
  }),
  postEntry({
    id: '7000000000000000002',
    text: 'Book a table for our weekend brunch.',
    formatted: 'Nov 4, 2026', // no epoch: the formatted date is used
    cta: { url: 'https://padaria-lua-inventada.example/brunch', label: 'Book' },
  }),
  postEntry({
    id: '7000000000000000003',
    time: seconds('2026-08-20T12:00:00Z'),
    formatted: 'Aug 20, 2026',
    media: 3,
  }),
  postEntry({ id: '7000000000000000004', cta: { label: 'Call now' } }), // skipped: no text, no date
  postEntry({
    id: '7000000000000000001', // dropped: duplicate id
    text: 'Duplicate id must be dropped',
    time: seconds('2026-11-02T12:00:00Z'),
  }),
  'not-a-post',
];

/** A localposts response: list at root[0][1], next page token at root[1]. */
const postsResponse = (posts, nextToken) => XSSI + JSON.stringify([[null, posts], nextToken]);

function fillerPosts(from, count) {
  return Array.from({ length: count }, (_, i) => {
    const n = from + i;
    const day = String(1 + ((n * 3) % 27)).padStart(2, '0');
    const month = String(1 + (n % 10)).padStart(2, '0');
    return postEntry({
      id: `70000000000000000${String(n).padStart(2, '0')}`,
      text: `Novidade inventada número ${n} da padaria.`,
      time: seconds(`2026-${month}-${day}T12:00:00Z`),
      ...(n % 2 === 0 ? { media: n } : {}),
      ...(n % 3 === 0
        ? {
            cta: {
              url: `https://padaria-lua-inventada.example/novidade-${n}`,
              label: 'Learn more',
            },
          }
        : {}),
    });
  });
}

// ---------------------------------------------------------------- app state

/**
 * APP_INITIALIZATION_STATE as it historically looked (NOT confirmed on the
 * 2026-11-18 capture, where state[3] came null): state[3][6] is a string
 * holding an XSSI-prefixed place response, state[3][2] one holding a search
 * response. The embedded place has no website and no phone.
 */
function appStateHtml() {
  const { website: _website, phone: _phone, ...withoutContact } = PADARIA;
  const state = [
    [
      [PADARIA.lng, PADARIA.lat],
      'label with ] and [ and "quotes" and \\ backslash and \'apostrophes\'',
    ],
    null,
    null,
    sparse(7, {
      2: searchResponse([organic(CAFE), sponsored(DOCERIA)]),
      6: placeResponse(placeNode(withoutContact)),
    }),
  ];
  // `<` escaped so the JSON can never close the script element.
  const json = JSON.stringify(state).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Synthetic fixture - not a real page</title>
    <!-- prettier-ignore -->
    <script nonce="synthetic">
  // Decoy: APP_INITIALIZATION_STATE=[ unbalanced on purpose
  var decoy = "APP_INITIALIZATION_STATE == check";
  window.APP_OPTIONS=["a]b", "c[d"];
  window.APP_INITIALIZATION_STATE=${json};
  window.APP_FLAGS=[1,2,3];
</script>
  </head>
  <body>
    <div role="main" aria-label="${PADARIA.name}"><h1>${PADARIA.name}</h1></div>
  </body>
</html>
`;
}

// ---------------------------------------------------------------- output

const expectedPlace = {
  name: PADARIA.name,
  primaryCategory: PADARIA.categories[0],
  categories: PADARIA.categories,
  placeId: PADARIA.placeId,
  // Second half of the feature id as an unsigned 64-bit decimal (above 2^53).
  cid: BigInt(PADARIA.featureId.split(':')[1]).toString(),
  featureId: PADARIA.featureId,
  kgId: PADARIA.kgId,
  lat: PADARIA.lat,
  lng: PADARIA.lng,
  address: PADARIA.address,
  phone: PADARIA.phone,
  website: PADARIA.website,
  rating: PADARIA.rating,
  reviewCount: PADARIA.reviewCount,
};

const FILES = {
  'place-network.txt': placeResponse(placeNode(PADARIA)),
  'place-network.expected.json': `${JSON.stringify(expectedPlace, null, 2).replace(
    /\[\n\s+("[^\]]*?)\n\s+\]/gs,
    (_all, inner) => `[${inner.replace(/\n\s+/g, ' ')}]`,
  )}\n`,
  'place-network-partial.txt': placeResponse(FERRAGENS_NODE, {
    7: [['nearby', 'ChIJUnrelatedNearbyPlace00099', '0x1111:0x2222', '/g/unrelated']],
  }),
  'app-state.html': appStateHtml(),
  'search-results.txt': searchResponse(SEARCH_LIST),
  'reviews-network.txt': reviewsBody(REVIEWS_PAGE_1, 'synthetic-next-page-token-1'),
  'reviews-network-page2.txt': reviewsBody(fillerReviews(11, 10), 'synthetic-next-page-token-2'),
  'reviews-network-page3.txt': reviewsBody(fillerReviews(21, 5), null),
  'updates-network.txt': postsResponse(POSTS, 'synthetic-posts-token-1'),
  'updates-network-page2.txt': postsResponse(fillerPosts(10, 4), null),
};

const check = process.argv.includes('--check');
let stale = 0;
for (const [name, content] of Object.entries(FILES)) {
  const file = join(HERE, name);
  if (check) {
    let current = null;
    try {
      current = readFileSync(file, 'utf8');
    } catch {
      // Missing file counts as stale.
    }
    if (current !== content) {
      stale++;
      console.error(`out of date: ${name}`);
    }
  } else {
    writeFileSync(file, content);
    console.log(`wrote ${name} (${content.length} chars)`);
  }
}
if (stale > 0) {
  console.error('Run: node fixtures/generate.mjs');
  process.exit(1);
}
