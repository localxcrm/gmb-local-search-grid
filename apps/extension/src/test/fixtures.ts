import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PlaceDetails } from '@gbp/shared';

/** Reads a synthetic fixture of @gbp/maps-parser (tests run from apps/extension). */
export function parserFixture(name: string): string {
  return readFileSync(resolve(process.cwd(), '../../packages/maps-parser/fixtures', name), 'utf8');
}

/** Synthetic PlaceDetails expected from the parser's place fixture. */
export function fixturePlace(): PlaceDetails {
  return JSON.parse(parserFixture('place-network.expected.json')) as PlaceDetails;
}
