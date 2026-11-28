import type { MessageKey } from '../i18n';
import { getLocale, type Locale } from '../i18n/locale';

/**
 * The few UI strings the content scripts draw in the page, in each locale. Kept
 * apart from `lib/i18n` so the content bundles (loaded on every Maps and Search
 * page) do not carry the whole string table. Each value must equal the one of
 * the same key and locale in `lib/i18n`; `strings.test.ts` checks it.
 */
const en = {
  'content.analyze': 'Analyze',
  'content.analyzeTitle': 'Analyze this page with {name}',
  'content.primary': 'Primary category',
  'content.secondary': 'Secondary categories',
  'content.noSecondary': 'No secondary categories',
  'content.moreCategories': 'Show {count} more categories',
  'content.openIn': 'Open {name} and show {section} in the side panel',
  'action.audit': 'Audit',
  'action.geogrid': 'Geogrid',
  'action.teleport': 'Teleport',
  'action.ai': 'AI',
  'action.reviews': 'Reviews',
  'action.posts': 'Posts',
} as const satisfies Partial<Record<MessageKey, string>>;

export type ContentMessageKey = keyof typeof en;

const ptBR: Readonly<Record<ContentMessageKey, string>> = {
  'content.analyze': 'Analisar',
  'content.analyzeTitle': 'Analisar esta página com o {name}',
  'content.primary': 'Categoria principal',
  'content.secondary': 'Categorias secundárias',
  'content.noSecondary': 'Sem categorias secundárias',
  'content.moreCategories': 'Mostrar mais {count} categorias',
  'content.openIn': 'Abrir {name} e mostrar {section} no painel lateral',
  'action.audit': 'Auditoria',
  'action.geogrid': 'Geogrid',
  'action.teleport': 'Teleport',
  'action.ai': 'IA',
  'action.reviews': 'Avaliações',
  'action.posts': 'Posts',
};

const es: Readonly<Record<ContentMessageKey, string>> = {
  'content.analyze': 'Analizar',
  'content.analyzeTitle': 'Analizar esta página con {name}',
  'content.primary': 'Categoría principal',
  'content.secondary': 'Categorías secundarias',
  'content.noSecondary': 'Sin categorías secundarias',
  'content.moreCategories': 'Ver {count} categorías más',
  'content.openIn': 'Abrir {name} y mostrar {section} en el panel lateral',
  'action.audit': 'Auditoría',
  'action.geogrid': 'Geogrid',
  'action.teleport': 'Teleport',
  'action.ai': 'IA',
  'action.reviews': 'Reseñas',
  'action.posts': 'Posts',
};

export const CONTENT_STRINGS: Readonly<
  Record<Locale, Readonly<Record<ContentMessageKey, string>>>
> = { en, 'pt-BR': ptBR, es };

/** Like `t` of `lib/i18n`, for the content scripts' own keys, in the current locale. */
export function ct(key: ContentMessageKey, params?: Record<string, string | number>): string {
  let text: string = CONTENT_STRINGS[getLocale()][key];
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}
