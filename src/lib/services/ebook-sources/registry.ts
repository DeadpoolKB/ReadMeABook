/**
 * Component: E-book Source Registry
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Registry for managing multiple ebook download sources
 * Handles source registration, priority ordering, and unified search
 */

import { RMABLogger } from '../../utils/logger';
import {
  EbookSource,
  EbookSearchParams,
  EbookSearchResult,
} from './base';

const logger = RMABLogger.create('EbookSourceRegistry');

/**
 * A single source search must not block the fallback chain: Welib/Z-Library go through
 * FlareSolverr, whose own timeout is 65s, so one unreachable mirror could otherwise
 * stall the whole search.
 */
export const DEFAULT_SOURCE_SEARCH_TIMEOUT_MS = 60_000;

/** Resolve with the promise, or reject once `ms` elapses */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Maps a source's raw results to the one result to use, or null to try the next source */
export type SourceResultSelector<T> = (
  source: EbookSource,
  results: EbookSearchResult[]
) => T | null;

/**
 * Registry for managing ebook sources
 */
class EbookSourceRegistry {
  private sources: Map<string, EbookSource> = new Map();

  /**
   * Register an ebook source
   */
  register(source: EbookSource): void {
    this.sources.set(source.id, source);
    logger.debug(`Registered ebook source: ${source.id} (${source.name})`);
  }

  /**
   * Unregister an ebook source
   */
  unregister(sourceId: string): void {
    this.sources.delete(sourceId);
    logger.debug(`Unregistered ebook source: ${sourceId}`);
  }

  /**
   * Get a specific source by ID
   */
  getSource(sourceId: string): EbookSource | undefined {
    return this.sources.get(sourceId);
  }

  /**
   * Get all registered sources
   */
  getAllSources(): EbookSource[] {
    return Array.from(this.sources.values());
  }

  /**
   * Get enabled sources sorted by priority (lower priority number is searched first)
   */
  getEnabledSources(): EbookSource[] {
    return this.getAllSources()
      .filter(source => source.enabled)
      .sort((a, b) => a.priority - b.priority);
  }

  /**
   * Search sources one at a time in priority order and stop at the first source whose
   * results `select` accepts. Sources are backups for each other, not a pool: searching
   * them in parallel made the choice depend on which site answered first.
   */
  async searchInPriorityOrder<T>(
    params: EbookSearchParams,
    select: SourceResultSelector<T>,
    logger?: RMABLogger,
    timeoutMs: number = DEFAULT_SOURCE_SEARCH_TIMEOUT_MS
  ): Promise<{ source: EbookSource; picked: T } | null> {
    const enabledSources = this.getEnabledSources();

    if (enabledSources.length === 0) {
      logger?.warn('No ebook sources enabled');
      return null;
    }

    logger?.info(`Searching ${enabledSources.length} source(s) in order: ${enabledSources.map(s => s.name).join(' → ')}`);

    for (const source of enabledSources) {
      const results = await this.searchSource(source, params, logger, timeoutMs);
      if (results.length === 0) continue;

      const picked = select(source, results);
      if (picked !== null) {
        logger?.info(`Using results from ${source.name}`);
        return { source, picked };
      }

      logger?.info(`${source.name} returned ${results.length} result(s) but none matched; trying the next source`);
    }

    logger?.info('No enabled source returned a usable result');
    return null;
  }

  /**
   * Search a single source with error handling and a timeout
   */
  async searchSource(
    source: EbookSource,
    params: EbookSearchParams,
    logger?: RMABLogger,
    timeoutMs: number = DEFAULT_SOURCE_SEARCH_TIMEOUT_MS
  ): Promise<EbookSearchResult[]> {
    try {
      logger?.info(`Searching ${source.name}...`);
      const results = await withTimeout(
        source.search(params, logger),
        timeoutMs,
        `${source.name} search timed out after ${Math.round(timeoutMs / 1000)}s`
      );
      logger?.info(`${source.name} returned ${results.length} result(s)`);
      return results;
    } catch (error) {
      logger?.error(
        `${source.name} search failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
      return [];
    }
  }

  /**
   * Update source configuration (enable/disable, priority)
   */
  updateSourceConfig(
    sourceId: string,
    config: { enabled?: boolean; priority?: number }
  ): boolean {
    const source = this.sources.get(sourceId);
    if (!source) {
      logger.warn(`Source not found: ${sourceId}`);
      return false;
    }

    if (config.enabled !== undefined) {
      source.enabled = config.enabled;
    }
    if (config.priority !== undefined) {
      source.priority = config.priority;
    }

    logger.debug(`Updated config for ${sourceId}: ${JSON.stringify(config)}`);
    return true;
  }
}

// Singleton instance
const registry = new EbookSourceRegistry();

export { registry as ebookSourceRegistry, EbookSourceRegistry };
