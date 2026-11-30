/**
 * Component: Ebook Auto-Request Service Tests
 * Documentation: documentation/integrations/ebook-sidecar.md
 *
 * The automatic ebook request is created at audiobook-request time, so its gates decide
 * whether every request path (manual, shelf sync, watched lists, torrent pick) grabs an
 * ebook. These tests pin down those gates and the job that starts the search.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock } from '../helpers/prisma';

const prismaMock = createPrismaMock();
const jobQueueMock = vi.hoisted(() => ({ addSearchEbookJob: vi.fn() }));
const configState = vi.hoisted(() => ({ values: new Map<string, string>() }));
const relinkMock = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const onDiskMock = vi.hoisted(() => vi.fn().mockResolvedValue(null));

vi.mock('@/lib/db', () => ({ prisma: prismaMock }));

vi.mock('@/lib/utils/logger', () => ({
  RMABLogger: {
    create: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  },
}));

vi.mock('@/lib/services/config.service', () => ({
  getConfigService: () => ({ get: async (key: string) => configState.values.get(key) ?? null }),
}));

vi.mock('@/lib/services/job-queue.service', () => ({
  getJobQueueService: () => jobQueueMock,
}));

vi.mock('@/lib/services/request-delete-children', () => ({
  relinkParentlessEbookRequest: relinkMock,
}));

vi.mock('@/lib/utils/ebook-on-disk', () => ({
  findEbookOnDisk: onDiskMock,
}));

type CreateEbookRequestAutomatically =
  typeof import('@/lib/services/ebook-auto-request.service')['createEbookRequestAutomatically'];

let createEbookRequestAutomatically: CreateEbookRequestAutomatically;

const TARGET = {
  audiobookId: 'ab-1',
  userId: 'user-1',
  parentRequestId: 'req-1',
  title: 'The Way of Kings',
  author: 'Brandon Sanderson',
  asin: 'B00ASIN001',
};

describe('createEbookRequestAutomatically', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    // Dynamic import: the module must load after the mocks above are in place
    ({ createEbookRequestAutomatically } = await import('@/lib/services/ebook-auto-request.service'));
    configState.values.clear();
    configState.values.set('ebook_annas_archive_enabled', 'true');
    relinkMock.mockResolvedValue(null);
    onDiskMock.mockResolvedValue(null);
    jobQueueMock.addSearchEbookJob.mockResolvedValue(undefined);
    prismaMock.request.findFirst.mockResolvedValue(null);
    prismaMock.audiobook.findUnique.mockResolvedValue({ filePath: '/library/Author/Book' });
    prismaMock.request.create.mockResolvedValue({ id: 'ebook-req-1' });
  });

  it('creates a pending ebook request and queues the search', async () => {
    const result = await createEbookRequestAutomatically(TARGET);

    expect(result).toEqual({ status: 'created', requestId: 'ebook-req-1' });
    expect(prismaMock.request.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        audiobookId: 'ab-1',
        type: 'ebook',
        parentRequestId: 'req-1',
        status: 'pending',
        progress: 0,
      },
      select: { id: true },
    });
    expect(jobQueueMock.addSearchEbookJob).toHaveBeenCalledWith('ebook-req-1', {
      id: 'ab-1',
      title: 'The Way of Kings',
      author: 'Brandon Sanderson',
      asin: 'B00ASIN001',
    });
  });

  it('works when only a backup source is enabled', async () => {
    configState.values.clear();
    configState.values.set('ebook_libgen_enabled', 'true');

    expect((await createEbookRequestAutomatically(TARGET)).status).toBe('created');
  });

  it('skips when auto-grab is disabled', async () => {
    configState.values.set('ebook_auto_grab_enabled', 'false');

    expect(await createEbookRequestAutomatically(TARGET)).toEqual({
      status: 'skipped',
      reason: 'auto-grab disabled',
    });
    expect(prismaMock.request.create).not.toHaveBeenCalled();
    expect(jobQueueMock.addSearchEbookJob).not.toHaveBeenCalled();
  });

  it('skips when no source is enabled', async () => {
    configState.values.clear();

    expect(await createEbookRequestAutomatically(TARGET)).toEqual({
      status: 'skipped',
      reason: 'no ebook sources enabled',
    });
    expect(prismaMock.request.create).not.toHaveBeenCalled();
  });

  it('skips when the book already has an ebook request, linked or not', async () => {
    prismaMock.request.findFirst.mockResolvedValue({ id: 'ebook-req-old', status: 'downloading' });

    const result = await createEbookRequestAutomatically(TARGET);

    expect(result.status).toBe('skipped');
    expect(prismaMock.request.findFirst).toHaveBeenCalledWith({
      where: { audiobookId: 'ab-1', type: 'ebook', deletedAt: null },
      select: { id: true, status: true },
    });
    expect(prismaMock.request.create).not.toHaveBeenCalled();
  });

  it('relinks a parentless ebook request before looking for one', async () => {
    await createEbookRequestAutomatically(TARGET);

    expect(relinkMock).toHaveBeenCalledWith('req-1', 'ab-1');
    expect(relinkMock.mock.invocationCallOrder[0]).toBeLessThan(
      prismaMock.request.findFirst.mock.invocationCallOrder[0]
    );
  });

  it('skips when an ebook is already on disk', async () => {
    onDiskMock.mockResolvedValue('The Way of Kings.epub');

    const result = await createEbookRequestAutomatically(TARGET);

    expect(result.status).toBe('skipped');
    expect(prismaMock.request.create).not.toHaveBeenCalled();
    expect(onDiskMock).toHaveBeenCalledWith('/library/Author/Book', 'ab-1', expect.anything());
  });

  it('marks the request failed when the search job cannot be queued', async () => {
    jobQueueMock.addSearchEbookJob.mockRejectedValue(new Error('redis down'));

    const result = await createEbookRequestAutomatically(TARGET);

    expect(result).toEqual({ status: 'failed', error: 'redis down' });
    expect(prismaMock.request.update).toHaveBeenCalledWith({
      where: { id: 'ebook-req-1' },
      data: { status: 'failed', errorMessage: 'Could not queue the ebook search: redis down' },
    });
  });

  it('never throws, so the audiobook request is not failed by ebook setup', async () => {
    prismaMock.request.create.mockRejectedValue(new Error('db down'));

    const result = await createEbookRequestAutomatically(TARGET);

    expect(result).toEqual({ status: 'failed', error: 'db down' });
  });
});
