/**
 * Component: E-book Source Registry Tests
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * The backup sources are fallbacks for each other, so the registry must search them one
 * at a time in priority order and stop at the first usable result.
 */

import { describe, expect, it, vi } from 'vitest';
import { EbookSourceRegistry, DEFAULT_SOURCE_SEARCH_TIMEOUT_MS } from '@/lib/services/ebook-sources/registry';
import type { EbookSource, EbookSearchResult } from '@/lib/services/ebook-sources/base';

function source(
  id: string,
  priority: number,
  search: EbookSource['search'],
  enabled = true
): EbookSource {
  return {
    id,
    name: id,
    enabled,
    priority,
    search,
    download: vi.fn(),
  } as unknown as EbookSource;
}

function hit(sourceId: string, title = 'The Way of Kings'): EbookSearchResult {
  return {
    sourceId,
    sourceName: sourceId,
    title,
    author: 'Brandon Sanderson',
    format: 'epub',
    downloadUrl: `https://example.test/${sourceId}`,
  };
}

const PARAMS = { title: 'The Way of Kings', author: 'Brandon Sanderson', format: 'epub', language: 'en' };

describe('EbookSourceRegistry.searchInPriorityOrder', () => {
  it('searches sources by ascending priority and stops at the first usable result', async () => {
    const registry = new EbookSourceRegistry();
    const calls: string[] = [];
    registry.register(source('third', 30, async () => { calls.push('third'); return [hit('third')]; }));
    registry.register(source('first', 10, async () => { calls.push('first'); return [hit('first')]; }));
    registry.register(source('second', 20, async () => { calls.push('second'); return [hit('second')]; }));

    const picked = await registry.searchInPriorityOrder(PARAMS, (_source, results) => results[0] ?? null);

    expect(calls).toEqual(['first']);
    expect(picked?.source.id).toBe('first');
  });

  it('falls through a source whose results the selector rejects', async () => {
    const registry = new EbookSourceRegistry();
    const calls: string[] = [];
    registry.register(source('first', 10, async () => { calls.push('first'); return [hit('first', 'Dune')]; }));
    registry.register(source('second', 20, async () => { calls.push('second'); return [hit('second')]; }));

    const picked = await registry.searchInPriorityOrder(PARAMS, (_source, results) =>
      results.find((result) => result.title === 'The Way of Kings') ?? null
    );

    expect(calls).toEqual(['first', 'second']);
    expect(picked?.source.id).toBe('second');
  });

  it('skips disabled sources', async () => {
    const registry = new EbookSourceRegistry();
    const disabledSearch = vi.fn();
    registry.register(source('disabled', 10, disabledSearch, false));
    registry.register(source('enabled', 20, async () => [hit('enabled')]));

    await registry.searchInPriorityOrder(PARAMS, (_source, results) => results[0] ?? null);

    expect(disabledSearch).not.toHaveBeenCalled();
  });

  it('continues to the next source when a source throws', async () => {
    const registry = new EbookSourceRegistry();
    registry.register(source('broken', 10, async () => { throw new Error('mirror down'); }));
    registry.register(source('working', 20, async () => [hit('working')]));

    const picked = await registry.searchInPriorityOrder(PARAMS, (_source, results) => results[0] ?? null);

    expect(picked?.source.id).toBe('working');
  });

  it('times out a hanging source and tries the next one', async () => {
    const registry = new EbookSourceRegistry();
    registry.register(source('hanging', 10, () => new Promise(() => {})));
    registry.register(source('working', 20, async () => [hit('working')]));

    const picked = await registry.searchInPriorityOrder(
      PARAMS,
      (_source, results) => results[0] ?? null,
      undefined,
      10
    );

    expect(picked?.source.id).toBe('working');
  });

  it('returns null when no source is enabled', async () => {
    const registry = new EbookSourceRegistry();
    expect(await registry.searchInPriorityOrder(PARAMS, () => null)).toBeNull();
  });

  it('returns null when every source fails', async () => {
    const registry = new EbookSourceRegistry();
    registry.register(source('one', 10, async () => { throw new Error('down'); }));
    registry.register(source('two', 20, async () => []));

    expect(await registry.searchInPriorityOrder(PARAMS, (_source, results) => results[0] ?? null)).toBeNull();
  });

  it('exposes a bounded per-source timeout', () => {
    expect(DEFAULT_SOURCE_SEARCH_TIMEOUT_MS).toBeGreaterThan(0);
    expect(DEFAULT_SOURCE_SEARCH_TIMEOUT_MS).toBeLessThanOrEqual(120_000);
  });
});
