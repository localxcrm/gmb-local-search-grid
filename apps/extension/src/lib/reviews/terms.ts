/**
 * Frequent terms of review texts: unigrams and bigrams, with English and
 * Portuguese stopwords removed. Accents are kept in the output but ignored
 * when matching stopwords and filters.
 */

const STOPWORDS_EN = `a about above after again against all also am an and any are as at be because been
before being below between both but by can could did do does doing down during each few for from
further had has have having he her here hers herself him himself his how i if in into is it its
itself just me more most my myself no nor not now of off on once only or other our ours ourselves
out over own same she should so some such than that the their theirs them themselves then there
these they this those through to too under until up very was we were what when where which while
who whom why will with would you your yours yourself yourselves im ive its dont didnt doesnt isnt
wasnt arent cant couldnt wont wouldnt get got go went one two us really even still much many well
every always never ever made make`;

const STOPWORDS_PT = `a ao aos aquela aquelas aquele aqueles aquilo as ate com como da das de dela delas dele
deles depois do dos e ela elas ele eles em entre era eram essa essas esse esses esta estas este
estes estou eu foi fomos for foram fui ha isso isto ja la lhe lhes mais mas me mesmo meu meus minha
minhas muito muita muitos muitas na nao nas nem no nos nossa nossas nosso nossos num numa o os ou
para pela pelas pelo pelos por qual quando que quem se sem ser seu seus so sua suas tambem te tem
tinha tive tu tua tuas um uma umas uns voce voces vou vai sao estava estavam esta foi ser sido
ter tenho temos tiver pra pro todo toda todos todas sempre nunca aqui ali vez
cada outro outra outros outras ainda ja entao porque pois agora`;

/** Normalized form used for stopwords, matching and grouping: lower case, no accents. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export const STOPWORDS: ReadonlySet<string> = new Set(
  `${STOPWORDS_EN} ${STOPWORDS_PT}`.split(/\s+/).filter(Boolean).map(foldText),
);

/** Words of a text (letters, digits, inner apostrophes and hyphens), lower case, accents kept. */
export function tokenize(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize('NFC')
      .replace(/['’]/g, '')
      .match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? []
  );
}

function isContentWord(token: string): boolean {
  const folded = foldText(token);
  return folded.length >= 2 && !/^\d+$/.test(folded) && !STOPWORDS.has(folded);
}

export interface TermCount {
  term: string;
  count: number;
  /** 1 = single word, 2 = two-word phrase. */
  n: 1 | 2;
}

/**
 * Most frequent unigrams and bigrams over `texts`. Bigrams are pairs of
 * adjacent content words within the same sentence. Counted once per text
 * (document frequency), so one long review cannot dominate. Ties are broken
 * alphabetically.
 */
export function topTerms(texts: readonly string[], limit = 20): TermCount[] {
  const counts = new Map<string, { term: string; count: number; n: 1 | 2 }>();
  const bump = (key: string, term: string, n: 1 | 2) => {
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { term, count: 1, n });
  };
  for (const text of texts) {
    const seen = new Set<string>();
    for (const sentence of text.split(/[.!?;:\n()]+/)) {
      const tokens = tokenize(sentence);
      for (let i = 0; i < tokens.length; i++) {
        const a = tokens[i] as string;
        if (!isContentWord(a)) continue;
        const ka = foldText(a);
        if (!seen.has(ka)) {
          seen.add(ka);
          bump(ka, a, 1);
        }
        const b = tokens[i + 1];
        if (b !== undefined && isContentWord(b)) {
          const kb = `${ka} ${foldText(b)}`;
          if (!seen.has(kb)) {
            seen.add(kb);
            bump(kb, `${a} ${b}`, 2);
          }
        }
      }
    }
  }
  return [...counts.entries()]
    .sort(([ka, a], [kb, b]) => b.count - a.count || ka.localeCompare(kb))
    .slice(0, Math.max(0, limit))
    .map(([, v]) => v);
}
