/**
 * Synthetic stand-ins for the Google pages the extension runs on. Written for
 * these tests (nothing copied from Google): they only carry what the content
 * scripts look at, laid out like the real page was measured on 2026-11-18:
 * a result list (`h1` "Results", sponsored items) beside the profile panel
 * (`[role="main"]` labelled with the business name), tabs, a scrollable
 * reviews pane and an updates viewer. The pages request their data the way
 * Maps does (XHR for the profile, the list and the updates; `fetch` POST to
 * batchexecute for reviews, one page per scroll to the bottom). Response
 * bodies come from the synthetic fixtures of packages/maps-parser.
 */
import { readParserFixture } from './paths';

export interface ExpectedPlace {
  name: string;
  primaryCategory: string;
  categories: string[];
  placeId: string;
  cid: string;
  featureId: string;
  kgId: string;
  lat: number;
  lng: number;
  reviewCount: number;
}

export const EXPECTED_PLACE = JSON.parse(
  readParserFixture('place-network.expected.json'),
) as ExpectedPlace;

/** Place response the page requests (bridge rule `/maps/preview/place`). */
export const PLACE_RESPONSE = readParserFixture('place-network.txt');
/** Result list response (bridge rule `/search?tbm=map` and `tbm=lcl`). */
export const SEARCH_RESPONSE = readParserFixture('search-results.txt');
/** Reviews pages (batchexecute `rpcids=qv9Egd`): 6 + 10 + 5 valid reviews, the last without a token. */
export const REVIEWS_PAGES = [
  readParserFixture('reviews-network.txt'),
  readParserFixture('reviews-network-page2.txt'),
  readParserFixture('reviews-network-page3.txt'),
];
export const REVIEWS_TOTAL = 21;
export const REVIEWS_FIRST_PAGE = 6;
/** Updates pages (`/maps/preview/localposts`): 3 + 4 valid updates. */
export const POSTS_PAGES = [
  readParserFixture('updates-network.txt'),
  readParserFixture('updates-network-page2.txt'),
];
export const POSTS_TOTAL = 7;
export const POSTS_FIRST_PAGE = 3;

/** Maps profile URL with the place's feature id in the `data=` segment. */
export const PLACE_URL =
  'https://www.google.com/maps/place/Padaria+Lua+Inventada/@-23.5617,-46.6559,17z/' +
  `data=!3m1!4b1!4m6!3m5!1s${EXPECTED_PLACE.featureId}!8m2!3d-23.5617!4d-46.6559`;
export const MAPS_SEARCH_URL = 'https://www.google.com/maps/search/padaria/@-23.5617,-46.6559,15z';
/** The map without a search or an open profile. */
export const MAPS_HOME_URL = 'https://www.google.com/maps/@-23.5617,-46.6559,15z';
export const LOCAL_FINDER_URL = 'https://www.google.com/search?q=padaria&tbm=lcl';

export const PLACE_DATA_PATH = '/maps/preview/place';
export const SEARCH_DATA_PATH = '/search';
export const POSTS_DATA_PATH = '/maps/preview/localposts';
export const BATCH_EXECUTE_PATH = '/maps/_/MapsWizUi/data/batchexecute';
export const REVIEWS_RPC = 'qv9Egd';
/** Another RPC on the same endpoint the page calls: the extension must never read it. */
export const OTHER_RPC = 'OtherRpc1';
export const OTHER_RPC_SECRET = 'synthetic-other-rpc-body-never-read';

/** Which page of a paginated fixture a request asks for (the page echoes the token it got). */
export function pageIndexOf(text: string, pages: number): number {
  for (let i = pages - 1; i >= 1; i--) if (text.includes(`token-${i}`)) return i;
  return 0;
}

function page(title: string, head: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="icon" href="data:,">
<title>${title} (synthetic e2e fixture)</title>
<style>
  body { margin: 0; font: 14px sans-serif; display: flex; gap: 16px; }
  [role="main"] { width: 380px; }
  .scroller { height: 420px; overflow-y: auto; border: 1px solid #ccc; }
  /* Result cards as on the live list: a link covering the card, content that lets clicks through. */
  [role="feed"] { width: 408px; }
  [role="article"] { position: relative; border-bottom: 1px solid #eee; }
  [role="article"] > a { position: absolute; inset: 0; color: transparent; }
  [role="article"] > .content { position: static; padding: 12px 24px; pointer-events: none; }
  .review, .post { min-height: 110px; border-bottom: 1px solid #eee; padding: 8px; }
  [hidden] { display: none !important; }
</style>
${head}
</head>
<body>
${body}
</body>
</html>`;
}

const LIST_PLACES = [
  {
    name: 'Doceria Patrocinada Ficticia',
    featureId: '0x94ce59ffff000002:0x0000000000000def',
    ad: true,
  },
  { name: 'Padaria Lua Inventada', featureId: EXPECTED_PLACE.featureId, visited: true },
  { name: 'Cafe Cometa Imaginario', featureId: '0x94ce59ffff000001:0x0000000000000abc' },
  { name: 'Confeitaria Nuvem Ficticia' },
];

/**
 * Categories each list item must get (from search-results.txt), primary
 * first. The sponsored entry only carries its primary category.
 */
export const EXPECTED_LIST_CATEGORIES: Record<string, string[]> = {
  'Doceria Patrocinada Ficticia': ['Doceria'],
  'Padaria Lua Inventada': ['Padaria', 'Cafeteria', 'Confeitaria'],
  'Cafe Cometa Imaginario': ['Cafeteria', 'Padaria'],
  'Confeitaria Nuvem Ficticia': ['Confeitaria'],
};

/** Shortcuts of a result, in order. */
export const LIST_SHORTCUTS = ['audit', 'geogrid', 'teleport', 'reviews', 'posts'];

/**
 * One result card, laid out as on the live list (measured 2026-11-18): an
 * unlabelled `[role="article"]` whose first child is the link that covers the
 * whole card (labelled with the business name), followed by the content.
 */
function resultCard(name: string, href: string, label = name): string {
  return `<div role="article" class="card"><a class="cover" href="${href}" aria-label="${label}">${name}</a><div class="content"><div>${name}</div><span role="img" aria-label="4.5 stars"></span><div>Synthetic street, 1</div></div></div>`;
}

/**
 * The page's own handling of a click on a result, like Maps' (no reload):
 * the opened result is recorded in `body[data-opened]`, and every click that
 * reached a card in `body[data-card-clicks]`.
 */
const LIST_CLICK_SCRIPT = `
  document.querySelector('[role="feed"]').addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a.cover');
    document.body.dataset.cardClicks = String(Number(document.body.dataset.cardClicks || 0) + 1);
    if (!link) return;
    event.preventDefault();
    document.body.dataset.opened = link.getAttribute('aria-label').split(' · ')[0];
    // A test may ask the page to really open the result (Maps does it without a reload;
    // this fixture loads the profile page).
    if (document.body.dataset.followLinks) location.assign(link.href);
  });`;

/** The result list pane: its own `h1` ("Results") and a sponsored block with another `h1`. */
function listPaneHtml(): string {
  const items = LIST_PLACES.map((p) => {
    const slug = encodeURIComponent(p.name).replace(/%20/g, '+');
    const data = p.featureId ? `/data=!4m7!3m6!1s${p.featureId}!8m2!3d-23.56!4d-46.65` : '';
    const label = p.visited ? `${p.name} · Visited link` : p.name;
    const card = resultCard(p.name, `/maps/place/${slug}${data}`, label);
    return p.ad ? `  <div class="result"><h1>Sponsored</h1>${card}</div>` : `  <div>${card}</div>`;
  }).join('\n');
  return `<div role="main" aria-label="Results for padaria">
<h1>Results</h1>
<div role="feed" aria-label="Results for padaria">
${items}
  <div>${resultCard('Lugar Sem Match', '/maps/place/Lugar+Sem+Match')}</div>
</div>
</div>`;
}

/** Requests the result list like Maps does (XHR hook). */
const LIST_REQUEST_SCRIPT = `${LIST_CLICK_SCRIPT}
  const listXhr = new XMLHttpRequest();
  listXhr.open('GET', ${JSON.stringify(`${SEARCH_DATA_PATH}?tbm=map&authuser=0&hl=en&q=padaria&pb=synthetic`)});
  listXhr.onload = () => { document.body.dataset.listLoaded = String(listXhr.responseText.length); };
  listXhr.send();`;

/**
 * Profile page with the result list beside it. Page script (plain DOM, no
 * framework): loads the profile, the list and the first updates page on
 * start; the Reviews tab loads reviews 10 by 10 as its pane is scrolled to
 * the bottom; the first update card opens a viewer that loads further pages
 * the same way. `body[data-*]` attributes tell the tests what the page did.
 */
export function placePageHtml(): string {
  const p = EXPECTED_PLACE;
  const script = `
  const $ = (id) => document.getElementById(id);
  const sourcePath = encodeURIComponent(location.pathname);
  const bump = (name) => { document.body.dataset[name] = String(Number(document.body.dataset[name] || 0) + 1); };
  const atBottom = (el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 40;

  // --- profile and list (XHR), like the real page -------------------------
  const placeXhr = new XMLHttpRequest();
  placeXhr.open('GET', ${JSON.stringify(`${PLACE_DATA_PATH}?authuser=0&hl=en&pb=synthetic`)});
  placeXhr.onload = () => { document.body.dataset.placeLoaded = String(placeXhr.responseText.length); };
  placeXhr.send();
${LIST_REQUEST_SCRIPT}

  // --- another RPC on the batchexecute endpoint (must stay unread) --------
  fetch(${JSON.stringify(`${BATCH_EXECUTE_PATH}?rpcids=${OTHER_RPC}&hl=en&rt=c`)}, { method: 'POST', body: 'f.req=other' })
    .then((r) => r.text())
    .then((t) => { document.body.dataset.otherRpc = String(t.length); });

  // --- updates (XHR GET /maps/preview/localposts) --------------------------
  const posts = { token: null, done: false, loading: false, items: [], labels: [] };
  function loadPosts() {
    if (posts.loading || posts.done) return;
    posts.loading = true;
    const xhr = new XMLHttpRequest();
    xhr.open('GET', ${JSON.stringify(`${POSTS_DATA_PATH}?authuser=0&hl=en&pb=synthetic`)} + (posts.token ? '&pt=' + posts.token : ''));
    xhr.onload = () => {
      const root = JSON.parse(xhr.responseText.slice(xhr.responseText.indexOf('[')));
      const list = (root[0] && root[0][1]) || [];
      for (const post of list) {
        if (!Array.isArray(post) || posts.items.includes(post[6])) continue;
        posts.items.push(post[6]);
        const text = post[1] && post[1][0][0][0];
        const label = text || 'Update ' + post[6];
        posts.labels.push(label);
        const card = document.createElement('button');
        card.className = 'post';
        card.setAttribute('jsaction', 'pane.wfvdle77.local-post.expand');
        card.textContent = label;
        card.addEventListener('click', openViewer);
        $('post-cards').append(card);
        if (!$('post-viewer').hidden) addViewerItem(label);
      }
      posts.token = root[1] || null;
      posts.done = !posts.token;
      posts.loading = false;
      bump('postsPages');
    };
    xhr.send();
  }
  // Real layout: the viewer's items exist only while it is open, and only the
  // buttons of each update carry a jsaction there.
  function addViewerItem(label) {
    const item = document.createElement('div');
    item.className = 'post';
    item.textContent = label;
    const share = document.createElement('button');
    share.setAttribute('jsaction', 'pane.wfvdle78.localPostExpanded.share');
    item.append(share);
    $('post-viewer-list').append(item);
  }
  function openViewer() {
    if (!$('post-viewer').hidden) return;
    $('post-viewer').hidden = false;
    posts.labels.forEach(addViewerItem);
    document.body.dataset.viewerOpen = '1';
  }
  $('post-viewer-scroller').addEventListener('scroll', () => {
    if (atBottom($('post-viewer-scroller'))) loadPosts();
  });
  loadPosts();

  // --- reviews (fetch POST batchexecute, rpc ${REVIEWS_RPC}) ------------------------
  const reviews = { token: null, done: false, loading: false, started: false, ids: [] };
  async function loadReviews() {
    if (reviews.loading || reviews.done) return;
    reviews.loading = true;
    const res = await fetch(${JSON.stringify(`${BATCH_EXECUTE_PATH}?rpcids=${REVIEWS_RPC}&source-path=`)} + sourcePath + '&hl=en&rt=c', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'f.req=' + encodeURIComponent(JSON.stringify([reviews.token])),
    });
    const text = await res.text();
    const line = text.split('\\n').find((l) => l.startsWith('[["wrb.fr"'));
    const payload = JSON.parse(JSON.parse(line)[0][2]);
    for (const entry of payload[2] || []) {
      const id = Array.isArray(entry) && entry[0] && entry[0][0];
      if (!id || reviews.ids.includes(id)) continue;
      reviews.ids.push(id);
      const item = document.createElement('div');
      item.className = 'review';
      item.setAttribute('data-review-id', id);
      const stars = document.createElement('span');
      stars.setAttribute('role', 'img');
      stars.setAttribute('aria-label', entry[0][2][0][0] + ' stars');
      item.append(stars, document.createTextNode('review ' + id));
      $('reviews-list').append(item);
    }
    reviews.token = payload[1] || null;
    reviews.done = !reviews.token;
    reviews.loading = false;
    bump('reviewsPages');
  }
  $('pane-scroller').addEventListener('scroll', () => {
    if (reviews.started && atBottom($('pane-scroller'))) void loadReviews();
  });
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    tab.addEventListener('click', () => {
      for (const other of document.querySelectorAll('[role="tab"]')) {
        other.setAttribute('aria-selected', String(other === tab));
      }
      const onReviews = tab.id === 'tab-reviews';
      $('overview').hidden = onReviews;
      $('reviews-pane').hidden = !onReviews;
      if (onReviews && !reviews.started) {
        reviews.started = true;
        void loadReviews();
      }
    });
  }`;
  return page(
    p.name,
    '',
    `${listPaneHtml()}
<div role="main" aria-label="${p.name}">
  <h1>${p.name}</h1>
  <button type="button" jsaction="pane.wfvdle12.category">${p.primaryCategory}</button>
  <span role="img" aria-label="4.6 stars"></span><span aria-label="${p.reviewCount} reviews">(${p.reviewCount})</span>
  <div role="tablist">
    <button type="button" role="tab" id="tab-overview" aria-selected="true" aria-label="Overview of ${p.name}">Overview</button>
    <button type="button" role="tab" id="tab-reviews" aria-selected="false" aria-label="Reviews for ${p.name}">Reviews</button>
    <button type="button" role="tab" id="tab-about" aria-selected="false" aria-label="About ${p.name}">About</button>
  </div>
  <div class="scroller" id="pane-scroller" tabindex="-1">
    <div id="overview">
      <div data-item-id="address">${p.name}, synthetic address</div>
      <div id="post-cards"></div>
    </div>
    <div id="reviews-pane" hidden><div id="reviews-list"></div></div>
  </div>
</div>
<div id="post-viewer" role="dialog" aria-label="Updates" hidden>
  <div class="scroller" id="post-viewer-scroller" tabindex="-1"><div id="post-viewer-list"></div></div>
</div>
<script>${script}
</script>`,
  );
}

/** Result list alone (no profile): the only \`h1\` on the page is "Results". */
export function mapsSearchPageHtml(): string {
  return page(
    'padaria',
    '',
    `${listPaneHtml()}
<script>${LIST_REQUEST_SCRIPT}
</script>`,
  );
}

/** The map alone: no search, no result list, no profile. */
export function mapsHomePageHtml(): string {
  return page('Maps', '', '<div id="map">synthetic map</div>');
}

export function localFinderPageHtml(): string {
  return page(
    'padaria - Local results',
    '',
    `<div id="local-results">
  <div data-cid="${EXPECTED_PLACE.cid}"><div role="heading">${EXPECTED_PLACE.name}</div><span>Rua Ficticia</span></div>
  <div data-cid="999"><div role="heading">Cafe Cometa Imaginario</div></div>
</div>
<script>
  fetch('/search?tbm=lcl&q=padaria&async=synthetic')
    .then((r) => r.text())
    .then((t) => { document.body.dataset.listLoaded = String(t.length); });
</script>`,
  );
}
