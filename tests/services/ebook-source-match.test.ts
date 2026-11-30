/**
 * Component: E-book Source Result Matching Tests
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Direct sources return their search page in site order, which often leads with the
 * wrong edition or another book. These tests pin down the scoring that decides whether
 * a source's results contain the wanted book at all, and which row to use.
 */

import { describe, expect, it } from 'vitest';
import {
  authorSimilarity,
  pickBestSourceResult,
  scoreSourceResult,
  titleSimilarity,
} from '@/lib/services/ebook-sources/match';
import type { EbookSearchResult } from '@/lib/services/ebook-sources/base';

const WANTED = { title: 'The Way of Kings', author: 'Brandon Sanderson', format: 'epub' };

function result(overrides: Partial<EbookSearchResult> = {}): EbookSearchResult {
  return {
    sourceId: 'welib',
    sourceName: 'Welib',
    title: 'The Way of Kings',
    author: 'Brandon Sanderson',
    format: 'epub',
    downloadUrl: 'https://example.test/download/1',
    ...overrides,
  };
}

describe('titleSimilarity', () => {
  it('scores an exact title as a full match', () => {
    expect(titleSimilarity('The Way of Kings', 'The Way of Kings')).toBe(1);
  });

  it('accepts a subtitle, series name or year added to the wanted title', () => {
    expect(titleSimilarity('The Way of Kings (The Stormlight Archive, #1)', 'The Way of Kings')).toBe(1);
  });

  it('ignores accents, punctuation and case', () => {
    expect(titleSimilarity("Anna's Archive", 'annas archive')).toBe(1);
  });

  it('scores a partial title by the share of wanted words present', () => {
    expect(titleSimilarity('Way of Kings', 'The Way of Kings')).toBe(1); // stop words dropped
    expect(titleSimilarity('The Way', 'The Way of Kings')).toBe(0.5);
  });

  it('scores an unrelated title as zero', () => {
    expect(titleSimilarity('Dune', 'The Way of Kings')).toBe(0);
  });
});

describe('authorSimilarity', () => {
  it('matches on the surname', () => {
    expect(authorSimilarity(result(), 'Brandon Sanderson')).toBe(1);
  });

  it('accepts the surname in the title when the source gives no author', () => {
    expect(authorSimilarity({ title: 'The Way of Kings - Sanderson', author: '' }, 'Brandon Sanderson')).toBe(1);
  });

  it('gives a source without any author half credit instead of rejecting it', () => {
    expect(authorSimilarity({ title: 'The Way of Kings', author: '' }, 'Brandon Sanderson')).toBe(0.5);
  });

  it('rejects a different author', () => {
    expect(authorSimilarity(result({ author: 'Frank Herbert' }), 'Brandon Sanderson')).toBe(0);
  });
});

describe('scoreSourceResult', () => {
  it('scores title 60, author 25 and format 15', () => {
    expect(scoreSourceResult(result(), WANTED).score).toBe(100);
  });

  it('does not penalise the format when "any" is wanted', () => {
    expect(scoreSourceResult(result({ format: 'pdf' }), { ...WANTED, format: 'any' }).score).toBe(100);
  });

  it('penalises a different format', () => {
    expect(scoreSourceResult(result({ format: 'pdf' }), WANTED).score).toBe(85);
  });
});

describe('pickBestSourceResult', () => {
  it('picks the wanted book even when the source lists another book first', () => {
    const { picked } = pickBestSourceResult(
      [result({ title: 'Words of Radiance', downloadUrl: 'https://example.test/2' }), result()],
      WANTED
    );

    expect(picked?.downloadUrl).toBe('https://example.test/download/1');
  });

  it('accepts a source that gives no author when the title matches', () => {
    const { picked } = pickBestSourceResult([result({ author: '' })], WANTED);
    expect(picked).not.toBeNull();
  });

  it('rejects a source whose results are all other books', () => {
    const { picked, scored } = pickBestSourceResult(
      [result({ title: 'Dune', author: 'Frank Herbert', downloadUrl: 'https://example.test/dune' })],
      WANTED
    );

    expect(picked).toBeNull();
    expect(scored[0].score).toBeLessThan(50);
  });

  it('deduplicates rows that point at the same download', () => {
    const { scored } = pickBestSourceResult([result(), result()], WANTED);
    expect(scored).toHaveLength(1);
  });

  it('returns null for an empty result list', () => {
    expect(pickBestSourceResult([], WANTED).picked).toBeNull();
  });
});
