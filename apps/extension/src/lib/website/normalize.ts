/**
 * Normalization for the NAP comparison of the Website Audit (pure): names,
 * phone numbers and street addresses written in different ways should still
 * be recognized as the same.
 */

/** Lowercase, no accents, punctuation as spaces. */
export function plain(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokens(text: string): string[] {
  const p = plain(text);
  return p ? p.split(' ') : [];
}

/** Abbreviations and their long forms, mapped to one canonical word. */
const ADDRESS_WORDS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['street', ['st', 'str', 'street']],
  ['avenue', ['av', 'ave', 'avenue', 'avenida', 'avda']],
  ['road', ['rd', 'road']],
  ['boulevard', ['blvd', 'boulevard', 'bulevar']],
  ['drive', ['dr', 'drive']],
  ['lane', ['ln', 'lane']],
  ['court', ['ct', 'court']],
  ['place', ['pl', 'place']],
  ['square', ['sq', 'square']],
  ['highway', ['hwy', 'highway']],
  ['parkway', ['pkwy', 'parkway']],
  ['terrace', ['ter', 'terrace']],
  ['suite', ['ste', 'suite', 'sala', 'sl']],
  ['apartment', ['apt', 'apartment', 'apto', 'apartamento', 'ap']],
  ['floor', ['fl', 'floor', 'andar', 'piso']],
  ['building', ['bldg', 'building', 'edificio', 'ed', 'edif']],
  ['north', ['n', 'north', 'norte']],
  ['south', ['s', 'south', 'sul', 'sur']],
  ['east', ['e', 'east', 'leste', 'este']],
  ['west', ['w', 'west', 'oeste']],
  ['rua', ['r', 'rua']],
  ['rodovia', ['rod', 'rodovia']],
  ['alameda', ['al', 'alameda']],
  ['travessa', ['tv', 'trav', 'travessa']],
  ['praca', ['pc', 'pca', 'praca', 'plaza', 'pza']],
  ['estrada', ['estr', 'estrada']],
  ['conjunto', ['cj', 'conj', 'conjunto']],
  ['loja', ['lj', 'loja']],
  ['calle', ['c', 'cl', 'calle']],
  ['carretera', ['ctra', 'carretera']],
  ['saint', ['saint', 'sao', 'santo', 'santa']],
];

const ADDRESS_CANON = new Map<string, string>(
  ADDRESS_WORDS.flatMap(([canon, forms]) => forms.map((form) => [form, canon] as const)),
);

/** Words that carry no information in an address. */
const ADDRESS_NOISE = new Set([
  'no',
  'num',
  'numero',
  'number',
  'nr',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'of',
  'the',
  'la',
  'el',
  'y',
  'and',
]);

const COUNTRIES = new Set([
  'usa',
  'us',
  'united states',
  'united states of america',
  'estados unidos',
  'eua',
  'brazil',
  'brasil',
  'portugal',
  'uk',
  'united kingdom',
  'england',
  'canada',
  'australia',
  'ireland',
  'spain',
  'espana',
  'mexico',
  'france',
  'germany',
  'deutschland',
  'italy',
  'italia',
  'argentina',
  'chile',
  'colombia',
  'new zealand',
  'india',
]);

/** Address words in canonical form, without noise words. */
export function addressTokens(text: string): string[] {
  return tokens(text)
    .filter((t) => !ADDRESS_NOISE.has(t))
    .map((t) => ADDRESS_CANON.get(t) ?? t);
}

/** Address tokens of the profile, without the country at the end. */
export function profileAddressTokens(address: string): string[] {
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1 && COUNTRIES.has(plain(parts.at(-1) as string))) parts.pop();
  return [...new Set(addressTokens(parts.join(' ')))];
}

const hasDigit = (token: string) => /\d/.test(token);

/**
 * How much of the profile address shows up together on the site, from 0 to 1.
 * The street number (or, without one, the longest word) is looked for in the
 * site text and the words around each occurrence are compared, so the order
 * of the parts and the abbreviations do not matter.
 */
export function addressCoverage(profileAddress: string, siteText: string, window = 16): number {
  const wanted = profileAddressTokens(profileAddress);
  if (wanted.length === 0) return 0;
  const site = addressTokens(siteText);
  if (site.length === 0) return 0;
  const numeric = wanted.filter(hasDigit);
  const anchors =
    numeric.length > 0
      ? new Set(numeric)
      : new Set([[...wanted].sort((a, b) => b.length - a.length)[0] as string]);
  let best = 0;
  for (let i = 0; i < site.length; i++) {
    if (!anchors.has(site[i] as string)) continue;
    const near = new Set(site.slice(Math.max(0, i - window), i + window + 1));
    const hit = wanted.filter((t) => near.has(t)).length / wanted.length;
    if (hit > best) best = hit;
    if (best === 1) break;
  }
  return best;
}

/** Digits of a phone number, without the international `00` prefix. */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D+/g, '').replace(/^00/, '');
}

/**
 * Same phone number when the last 10 digits agree (or all of them, for
 * shorter numbers of at least 7 digits). Country code, trunk zero and
 * punctuation do not matter.
 */
export function phonesMatch(a: string, b: string): boolean {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  const shortest = Math.min(da.length, db.length);
  if (shortest < 7) return false;
  const compare = Math.min(shortest, 10);
  return da.slice(-compare) === db.slice(-compare);
}

const PHONE_IN_TEXT = /(?:\+|\(|\b)\d[\d\s().\-/]{5,20}\d\b/g;

/** Phone-like sequences in page text (7 to 15 digits). */
export function phonesInText(text: string, limit = 200): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PHONE_IN_TEXT)) {
    const digits = phoneDigits(m[0]);
    if (digits.length >= 7 && digits.length <= 15) out.push(m[0].trim());
    if (out.length >= limit) break;
  }
  return out;
}

const LEGAL = new Set([
  'llc',
  'inc',
  'ltd',
  'ltda',
  'co',
  'corp',
  'company',
  'gmbh',
  'sa',
  'srl',
  'eireli',
  'me',
  'plc',
]);

/** Name words without trailing company forms. */
export function nameTokens(name: string): string[] {
  const words = tokens(name);
  while (words.length > 1 && LEGAL.has(words.at(-1) as string)) words.pop();
  return words;
}

/** True when `needle` appears in `haystack` as consecutive whole words. */
export function containsSequence(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0) return false;
  for (let i = 0; i + needle.length <= haystack.length; i++) {
    if (needle.every((w, j) => haystack[i + j] === w)) return true;
  }
  return false;
}

/** Share of the given words (3+ letters, or all when none is that long) found in the text. */
export function wordCoverage(words: readonly string[], text: string): number {
  const strong = words.filter((w) => w.length >= 3);
  const wanted = [...new Set(strong.length > 0 ? strong : words)];
  if (wanted.length === 0) return 0;
  const have = new Set(tokens(text).map(singular));
  return wanted.filter((w) => have.has(singular(w))).length / wanted.length;
}

/** "restaurants" and "restaurant" count as the same word. */
function singular(word: string): string {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

const ZIP = /\b\d{5}-\d{3,4}\b|\b\d{4}-\d{3}\b|\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b|\b\d{4,6}\b/g;
const STATE = /(?:^|[\s-])[A-Z]{2,3}$/;

/**
 * Best guess of the city (and, in the "number - neighborhood" style, the
 * neighborhood) from a formatted address. A guess only: the audit form lets
 * the user correct both.
 */
export function placeFromAddress(address: string): { city?: string; neighborhood?: string } {
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return {};
  let cityIndex = -1;
  let city: string | undefined;
  for (let i = parts.length - 1; i >= 1; i--) {
    const part = parts[i] as string;
    if (COUNTRIES.has(plain(part))) continue;
    const candidate = part
      .replace(ZIP, ' ')
      .replace(/\s+-\s*$/, '')
      .trim()
      .replace(STATE, '')
      .replace(/\s*-\s*$/, '')
      .trim();
    if (/\p{L}{2,}/u.test(candidate) && !/^\p{Lu}{2,3}$/u.test(candidate)) {
      city = candidate.slice(0, 120);
      cityIndex = i;
      break;
    }
  }
  if (!city) return {};
  // "1000 - Bela Vista": the part after the dash of the segment before the city.
  const before = cityIndex > 1 ? (parts[cityIndex - 1] as string) : '';
  const dash = before.lastIndexOf(' - ');
  const neighborhood = dash > 0 ? before.slice(dash + 3).trim() : '';
  return {
    city,
    ...(neighborhood && /\p{L}{2,}/u.test(neighborhood)
      ? { neighborhood: neighborhood.slice(0, 120) }
      : {}),
  };
}
