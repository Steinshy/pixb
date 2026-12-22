import { setImmediate as nextTurn } from 'node:timers/promises';
import { beforeEach, expect, it } from 'vitest';
beforeEach(async () => {
  const { vi } = await import('vitest');
  vi.resetModules();
});

it('allows two previews at once and hands freed slots out in request order', async () => {
  const { acquirePreviewSlot, releasePreviewSlot } = await import('@/lib/server/medias/previews');
  const started: number[] = [];
  for (let id = 0; id < 5; id++) void acquirePreviewSlot().then(() => started.push(id));
  await nextTurn();
  expect(started).toEqual([0, 1]);
  releasePreviewSlot();
  await nextTurn();
  expect(started).toEqual([0, 1, 2]);
  releasePreviewSlot();
  releasePreviewSlot();
  await nextTurn();
  expect(started).toEqual([0, 1, 2, 3, 4]);
  for (let i = 0; i < 2; i++) releasePreviewSlot();
  // Both slots are free again: the next two requests start at once.
  const later: number[] = [];
  void acquirePreviewSlot().then(() => later.push(1));
  void acquirePreviewSlot().then(() => later.push(2));
  await nextTurn();
  expect(later).toEqual([1, 2]);
});
