import { logger } from '@/lib/server/logger';

const MAX_CONCURRENT_PREVIEW_JOBS = 2;
let activePreviewJobs = 0;
const previewQueue: Array<() => void> = [];

export function acquirePreviewSlot(): Promise<void> {
  if (activePreviewJobs < MAX_CONCURRENT_PREVIEW_JOBS) {
    activePreviewJobs++;
    return Promise.resolve();
  }
  return new Promise((resolve) => previewQueue.push(resolve));
}

export function releasePreviewSlot(): void {
  const next = previewQueue.shift();
  if (next) {
    next();
  } else {
    activePreviewJobs--;
  }
}

export function enqueuePreviewJob(
  job: () => Promise<void>,
  context: Record<string, unknown>,
): void {
  setImmediate(async () => {
    await acquirePreviewSlot();
    try {
      await job();
    } catch (error) {
      logger.warn({ error, ...context }, 'Preview generation failed, continuing without preview');
    } finally {
      releasePreviewSlot();
    }
  });
}
