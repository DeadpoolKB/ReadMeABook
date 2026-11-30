/**
 * Component: E-book Source Settings
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Reads the `ebook_*` configuration keys in one place. Every caller (search processor,
 * manual fetch routes, automatic grabbing) has to agree on:
 * - which sources are enabled (the legacy `ebook_sidecar_enabled` key counts as Anna's Archive),
 * - the mirrors each direct source uses, including a working default when the admin
 *   enabled the source but left its mirror field empty,
 * - whether automatic grabbing is on (default on).
 */

export interface EbookConfigReader {
  get(key: string): Promise<string | null>;
}

export const DEFAULT_ANNAS_ARCHIVE_BASE_URL = 'https://annas-archive.gl';

/**
 * Mirrors used when a source is enabled but no mirror was configured. They match the
 * placeholders in the settings UI. Without them, enabling a direct source registered
 * nothing and the search silently reported "no results".
 */
export const DEFAULT_MIRRORS = {
  welib: ['https://welib.org'],
  zlib: ['https://z-lib.fm', 'https://z-library.gs'],
  libgen: ['http://libgen.is', 'http://libgen.gs'],
  oceanofpdf: ['https://oceanofpdf.com'],
} as const;

export interface EbookSourceSettings {
  annasArchiveEnabled: boolean;
  indexerSearchEnabled: boolean;
  libgenEnabled: boolean;
  zlibEnabled: boolean;
  oceanofpdfEnabled: boolean;
  welibEnabled: boolean;
  /** True when at least one direct-download source (LibGen, Z-Library, OceanofPDF, Welib) is on */
  anyDirectSourceEnabled: boolean;
  /** True when any source at all is on, indexer search included */
  anySourceEnabled: boolean;
  /** Human-readable names of the enabled sources, in search-priority order */
  enabledSourceNames: string[];
  /** Automatic ebook requests after an audiobook request, default on */
  autoGrabEnabled: boolean;
  preferredFormat: string;
  annasArchiveBaseUrl: string;
  flaresolverrUrl?: string;
  annasArchiveMirrors: string[];
  libgenMirrors: string[];
  zlibMirrors: string[];
  oceanofpdfMirrors: string[];
  welibMirrors: string[];
}

/** Split a comma-separated setting, dropping blanks */
export function parseMirrorList(value: string | null | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function mirrorsOrDefault(
  value: string | null | undefined,
  defaults: readonly string[]
): string[] {
  const mirrors = parseMirrorList(value);
  return mirrors.length > 0 ? mirrors : [...defaults];
}

/**
 * Read the whole ebook source configuration.
 */
export async function getEbookSourceSettings(config: EbookConfigReader): Promise<EbookSourceSettings> {
  const [
    annasArchive,
    indexerSearch,
    libgen,
    zlib,
    oceanofpdf,
    welib,
    legacy,
    autoGrab,
    format,
    baseUrl,
    flaresolverr,
    annasMirrors,
    libgenMirrors,
    zlibMirrors,
    oceanofpdfMirrors,
    welibMirrors,
  ] = await Promise.all([
    config.get('ebook_annas_archive_enabled'),
    config.get('ebook_indexer_search_enabled'),
    config.get('ebook_libgen_enabled'),
    config.get('ebook_zlib_enabled'),
    config.get('ebook_oceanofpdf_enabled'),
    config.get('ebook_welib_enabled'),
    config.get('ebook_sidecar_enabled'),
    config.get('ebook_auto_grab_enabled'),
    config.get('ebook_sidecar_preferred_format'),
    config.get('ebook_sidecar_base_url'),
    config.get('ebook_sidecar_flaresolverr_url'),
    config.get('ebook_annas_archive_mirrors'),
    config.get('ebook_libgen_mirrors'),
    config.get('ebook_zlib_mirrors'),
    config.get('ebook_oceanofpdf_mirrors'),
    config.get('ebook_welib_mirrors'),
  ]);

  // Before 1.2 the feature had one switch; a missing new key still honours it
  const annasArchiveEnabled = annasArchive === 'true' || (annasArchive == null && legacy === 'true');
  const indexerSearchEnabled = indexerSearch === 'true';
  const libgenEnabled = libgen === 'true';
  const zlibEnabled = zlib === 'true';
  const oceanofpdfEnabled = oceanofpdf === 'true';
  const welibEnabled = welib === 'true';

  const anyDirectSourceEnabled = libgenEnabled || zlibEnabled || oceanofpdfEnabled || welibEnabled;
  const anySourceEnabled = annasArchiveEnabled || indexerSearchEnabled || anyDirectSourceEnabled;

  const enabledSourceNames: string[] = [];
  if (annasArchiveEnabled) enabledSourceNames.push("Anna's Archive");
  if (welibEnabled) enabledSourceNames.push('Welib');
  if (zlibEnabled) enabledSourceNames.push('Z-Library');
  if (libgenEnabled) enabledSourceNames.push('LibGen');
  if (oceanofpdfEnabled) enabledSourceNames.push('OceanofPDF');
  if (indexerSearchEnabled) enabledSourceNames.push('Indexer Search');

  const flaresolverrUrl = flaresolverr?.trim() || undefined;

  return {
    annasArchiveEnabled,
    indexerSearchEnabled,
    libgenEnabled,
    zlibEnabled,
    oceanofpdfEnabled,
    welibEnabled,
    anyDirectSourceEnabled,
    anySourceEnabled,
    enabledSourceNames,
    autoGrabEnabled: autoGrab !== 'false',
    preferredFormat: format?.trim() || 'epub',
    annasArchiveBaseUrl: baseUrl?.trim() || DEFAULT_ANNAS_ARCHIVE_BASE_URL,
    flaresolverrUrl,
    annasArchiveMirrors: parseMirrorList(annasMirrors),
    libgenMirrors: mirrorsOrDefault(libgenMirrors, DEFAULT_MIRRORS.libgen),
    zlibMirrors: mirrorsOrDefault(zlibMirrors, DEFAULT_MIRRORS.zlib),
    oceanofpdfMirrors: mirrorsOrDefault(oceanofpdfMirrors, DEFAULT_MIRRORS.oceanofpdf),
    welibMirrors: mirrorsOrDefault(welibMirrors, DEFAULT_MIRRORS.welib),
  };
}
