const FEATURE_ID_PARTS = /^0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})$/i;

/**
 * Derives the CID (decimal string) from a feature id `0x<a>:0x<b>`: the CID is
 * the second half read as an unsigned 64-bit integer. Uses BigInt, so values
 * above 2^53 stay exact. Returns `null` for malformed input or a zero CID.
 */
export function cidFromFeatureId(featureId: string): string | null {
  if (typeof featureId !== 'string') return null;
  const match = FEATURE_ID_PARTS.exec(featureId.trim());
  const hex = match?.[2];
  if (!hex) return null;
  const cid = BigInt(`0x${hex}`);
  return cid === 0n ? null : cid.toString();
}

/** Link that opens the "write a review" dialog for a place. */
export function reviewWriteUrl(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}

/** Link that lists a place's reviews. */
export function reviewsUrl(placeId: string): string {
  return `https://search.google.com/local/reviews?placeid=${encodeURIComponent(placeId)}`;
}

/** Maps link by CID. */
export function mapsCidUrl(cid: string): string {
  return `https://maps.google.com/?cid=${encodeURIComponent(cid)}`;
}

/** Google Search link for a Knowledge Graph id (`/g/...` is encoded to `%2Fg%2F...`). */
export function kgSearchUrl(kgId: string): string {
  return `https://www.google.com/search?kgmid=${encodeURIComponent(kgId)}`;
}
