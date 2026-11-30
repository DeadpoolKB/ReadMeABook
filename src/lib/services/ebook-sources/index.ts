/**
 * Component: E-book Sources Index
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Exports all ebook source implementations
 */

export type { EbookSource, EbookSearchParams, EbookSearchResult, EbookDownloadResult } from './base';
export { ebookSourceRegistry, EbookSourceRegistry } from './registry';
export {
  getEbookSourceSettings,
  parseMirrorList,
  DEFAULT_MIRRORS,
  DEFAULT_ANNAS_ARCHIVE_BASE_URL,
  type EbookSourceSettings,
  type EbookConfigReader,
} from './config';
export { pickBestSourceResult, scoreSourceResult, type WantedEbook } from './match';
export { LibGenSource } from './libgen';
export { ZLibrarySource } from './zlib';
export { OceanofPDFSource } from './oceanofpdf';
export { WelibSource } from './welib';
