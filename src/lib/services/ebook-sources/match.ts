/**
 * Component: E-book Source Result Matching
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Direct sources (Welib, Z-Library, LibGen, OceanofPDF) return their search page in
 * site order, which often leads with the wrong edition, another book in the series, or
 * a study guide. Picking `results[0]` downloaded the wrong book, so each candidate is
 * scored against the requested title/author/format and only a plausible match is used;
 * otherwise the next source in the priority order is tried.
 */

import type { EbookSearchResult } from './base';

export interface WantedEbook {
  title: string;
  author: string;
  format: string;
}

export interface ScoredSourceResult {
  result: EbookSearchResult;
  score: number;
  titleScore: number;
  authorScore: number;
  formatScore: number;
}

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'to', 'in', 'for', 'on', 'with', 'by',
  'book', 'ebook', 'edition', 'unabridged', 'novel', 'vol', 'volume',
]);

/** Lowercase, strip accents and punctuation so "Anna's" matches "annas" */
export function normalizeMatchText(value: string): string {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // Apostrophes join the word ("Assassin's" → "assassins"), other punctuation splits it
    .replace(/['\u2018\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function meaningfulTokens(value: string): string[] {
  return normalizeMatchText(value)
    .split(' ')
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token) && !/^\d+$/.test(token));
}

/**
 * How much of the wanted title appears in the candidate title (0..1).
 * A candidate that contains the whole wanted title scores 1 even when it adds a
 * subtitle, series name or year.
 */
export function titleSimilarity(candidateTitle: string, wantedTitle: string): number {
  const wanted = meaningfulTokens(wantedTitle);
  if (wanted.length === 0) return 0;

  const normalizedCandidate = normalizeMatchText(candidateTitle);
  const normalizedWanted = normalizeMatchText(wantedTitle);
  if (normalizedCandidate && normalizedWanted && normalizedCandidate.includes(normalizedWanted)) {
    return 1;
  }

  const candidateTokens = new Set(meaningfulTokens(candidateTitle));
  const hits = wanted.filter((token) => candidateTokens.has(token)).length;
  return hits / wanted.length;
}

/**
 * 1 when the author's surname is in the candidate's author or title, 0.5 when the
 * source gives no author at all (Welib's result links carry only a title), else 0.
 */
export function authorSimilarity(
  candidate: Pick<EbookSearchResult, 'title' | 'author'>,
  wantedAuthor: string
): number {
  const surname = meaningfulTokens(wantedAuthor).pop();
  if (!surname) return 0.5;

  const haystack = `${normalizeMatchText(candidate.author)} ${normalizeMatchText(candidate.title)}`;
  if (haystack.split(' ').includes(surname)) return 1;

  return (candidate.author ?? '').trim() ? 0 : 0.5;
}

/**
 * Score a candidate on title (60), author (25) and format (15).
 */
export function scoreSourceResult(
  candidate: EbookSearchResult,
  wanted: WantedEbook
): ScoredSourceResult {
  const titleScore = titleSimilarity(candidate.title, wanted.title);
  const authorScore = authorSimilarity(candidate, wanted.author);
  const formatScore =
    wanted.format === 'any' || !wanted.format || candidate.format === wanted.format ? 1 : 0;

  return {
    result: candidate,
    score: Math.round(titleScore * 60 + authorScore * 25 + formatScore * 15),
    titleScore,
    authorScore,
    formatScore,
  };
}

/**
 * Best plausible candidate for the wanted book, or null when the source only returned
 * other books. `minScore` 50 keeps a half-title match with a known author or an
 * unknown-author source (Welib) while rejecting unrelated books entirely.
 */
export function pickBestSourceResult(
  results: EbookSearchResult[],
  wanted: WantedEbook,
  minScore = 50
): { picked: EbookSearchResult | null; scored: ScoredSourceResult[] } {
  const seen = new Set<string>();
  const scored = results
    .filter((result) => {
      const key = result.downloadUrl || `${result.sourceId}:${result.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((result) => scoreSourceResult(result, wanted))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  return { picked: best && best.score >= minScore ? best.result : null, scored };
}
