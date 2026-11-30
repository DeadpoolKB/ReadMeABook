/**
 * Component: Ebook sources enabled (one server rule)
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * At least one ebook source is on: Anna's Archive, a backup direct source (Welib, Z-Library,
 * LibGen, OceanofPDF) or indexer search. Legacy installs set only `ebook_sidecar_enabled`;
 * it counts as Anna's Archive while the new key is absent.
 *
 * The rule itself lives in `ebook-sources/config.ts` so every caller agrees on it.
 */

import { getConfigService } from './config.service';
import { getEbookSourceSettings } from './ebook-sources/config';

export async function ebookSourcesEnabled(): Promise<boolean> {
  return (await getEbookSourceSettings(getConfigService())).anySourceEnabled;
}
