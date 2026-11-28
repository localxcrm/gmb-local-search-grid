/**
 * @gbp/maps-parser: pure parser for data Google Maps already loaded in the page.
 * No global DOM, no `chrome.*`, no network access.
 */
export const PACKAGE_NAME = '@gbp/maps-parser';

export { stripXssiPrefix, safeJsonParse } from './json.js';
export { getAtPath, findFirstString, DEFAULT_WALK_LIMITS, type WalkLimits } from './path.js';
export { isPlaceId, isFeatureId, isKgId, findPlaceId, findFeatureId, findKgId } from './ids.js';
export { cidFromFeatureId, reviewWriteUrl, reviewsUrl, mapsCidUrl, kgSearchUrl } from './derive.js';
export { extractAppInitializationState, scanArrayLiteral } from './app-state.js';
export {
  DEFAULT_PARSER_MAP,
  DEFAULT_PARSER_MAP_ID,
  PARSER_MAP_KEYS,
  validateParserMap,
  resolveParserMap,
  pathFor,
  type ParserMapValidation,
} from './parser-map.js';
export {
  PLACE_FIELDS,
  sanitizeField,
  deriveFields,
  missingFields,
  type PlaceField,
  type PartialPlace,
} from './fields.js';
export { parsePlaceFromArray, type ArrayParseOptions } from './array-parser.js';
export {
  parsePlaceFromDom,
  findProfilePanel,
  readRatingLabel,
  DOM_SELECTORS,
  type DomElementLike,
  type DomRootLike,
  type ProfilePanel,
} from './dom.js';
export {
  unwrapBatchExecute,
  isBatchExecuteBody,
  responseRoots,
  type BatchExecuteFrame,
  type BatchExecuteOptions,
} from './batchexecute.js';
export {
  parsePlace,
  placeNodeFromNetwork,
  placeNodeFromAppState,
  type PlaceInputs,
  type PlaceParseResult,
} from './place.js';
export { parseSearchResults, parseSearchResultsFromAppState } from './search.js';
export {
  parseRelativeDate,
  parseAnyDate,
  parseFormattedDate,
  epochToMs,
  formatIsoDate,
  type ParsedDate,
} from './dates.js';
export {
  normalizeCta,
  cleanText,
  type DomItemLike,
  type DomItemsRootLike,
  type ItemParseOptions,
} from './items.js';
export {
  parseReviews,
  parseReviewsPage,
  parseReviewsFromDom,
  mergeReviews,
  reviewRank,
  REVIEW_KEYS,
  DOM_REVIEW_SELECTORS,
  MAX_REVIEWS_PER_SOURCE,
  type ReviewsPage,
} from './reviews.js';
export {
  parsePosts,
  parsePostsPage,
  parsePostsFromDom,
  mergePosts,
  POST_KEYS,
  DOM_POST_SELECTORS,
  MAX_POSTS_PER_SOURCE,
  type PostsPage,
} from './posts.js';
