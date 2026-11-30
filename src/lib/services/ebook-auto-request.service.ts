/**
 * Component: Ebook Auto-Request Service
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * Creates the ebook request as soon as the audiobook is requested, instead of waiting for
 * the audiobook download to be organized. The ebook then searches and downloads alongside
 * the audiobook, so it is usually already there when the audiobook lands.
 *
 * Every automatic path (request creation, torrent pick, post-import) goes through here so
 * they agree on: auto-grab on/off, at least one source enabled, one request per book,
 * an ebook already on disk, and the parent link. Never throws: a failure to create the
 * ebook request must not fail the audiobook request that triggered it.
 */

import { prisma } from '@/lib/db';
import { getConfigService } from '@/lib/services/config.service';
import { getJobQueueService } from '@/lib/services/job-queue.service';
import { getEbookSourceSettings } from '@/lib/services/ebook-sources/config';
import { relinkParentlessEbookRequest } from '@/lib/services/request-delete-children';
import { findEbookOnDisk } from '@/lib/utils/ebook-on-disk';
import { RMABLogger } from '@/lib/utils/logger';

const logger = RMABLogger.create('EbookAutoRequest');

export interface AutoEbookRequestTarget {
  audiobookId: string;
  userId: string;
  /** The audiobook request the ebook request becomes a child of */
  parentRequestId: string;
  title: string;
  author: string;
  asin?: string | null;
}

export type AutoEbookRequestResult =
  | { status: 'created'; requestId: string }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string };

/**
 * Create and queue an ebook request for an audiobook request, when the ebook settings
 * allow it. Safe to call from any request-creating path: it skips books that already have
 * an ebook request (linked or not) or an ebook file on disk.
 */
export async function createEbookRequestAutomatically(
  target: AutoEbookRequestTarget,
  log: RMABLogger = logger
): Promise<AutoEbookRequestResult> {
  const { audiobookId, userId, parentRequestId, title, author, asin } = target;

  try {
    const settings = await getEbookSourceSettings(getConfigService());

    if (!settings.autoGrabEnabled) {
      return { status: 'skipped', reason: 'auto-grab disabled' };
    }

    if (!settings.anySourceEnabled) {
      return { status: 'skipped', reason: 'no ebook sources enabled' };
    }

    // An ebook request that outlived an earlier audiobook request delete (#526) becomes
    // this request's child, whatever the ebook settings: the manual ebook routes find it
    // by parent
    await relinkParentlessEbookRequest(parentRequestId, audiobookId);

    // Any active ebook request on this book counts, linked or not: one that outlived a
    // deleted audiobook request must not get a second one beside it
    const existingEbookRequest = await prisma.request.findFirst({
      where: { audiobookId, type: 'ebook', deletedAt: null },
      select: { id: true, status: true },
    });

    if (existingEbookRequest) {
      return {
        status: 'skipped',
        reason: `ebook request ${existingEbookRequest.id} already exists (${existingEbookRequest.status})`,
      };
    }

    // An ebook the user already put in the book folder: nothing to fetch (#313)
    const audiobook = await prisma.audiobook.findUnique({
      where: { id: audiobookId },
      select: { filePath: true },
    });
    const ebookOnDisk = await findEbookOnDisk(audiobook?.filePath, audiobookId, log);
    if (ebookOnDisk) {
      return { status: 'skipped', reason: `ebook already on disk (${ebookOnDisk})` };
    }

    const ebookRequest = await prisma.request.create({
      data: {
        userId,
        audiobookId,
        type: 'ebook',
        parentRequestId,
        status: 'pending', // Will trigger the search_ebook job
        progress: 0,
      },
      select: { id: true },
    });

    try {
      await getJobQueueService().addSearchEbookJob(ebookRequest.id, {
        id: audiobookId,
        title,
        author,
        asin: asin || undefined,
      });
    } catch (error) {
      // Do not leave a pending request that will never be searched; `failed` shows up in
      // the UI and the daily find_missing_ebooks sweep retries it
      const message = error instanceof Error ? error.message : 'Unknown error';
      await prisma.request.update({
        where: { id: ebookRequest.id },
        data: {
          status: 'failed',
          errorMessage: `Could not queue the ebook search: ${message}`,
        },
      }).catch(() => {});
      throw error;
    }

    log.info(`Created ebook request ${ebookRequest.id} for "${title}" (parent: ${parentRequestId})`);

    return { status: 'created', requestId: ebookRequest.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    log.error(`Failed to create the ebook request automatically: ${message}`);
    return { status: 'failed', error: message };
  }
}
