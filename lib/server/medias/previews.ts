// Previews are CPU-heavy: background jobs and on-demand requests share these slots, so at most
// two run at once.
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
