import { afterEach, expect, it, vi } from 'vitest';
import {
  RESTING_PATH,
  createStir,
  kick,
  pointAt,
  splash,
  stepStir,
  wavePath,
} from '@/components/shelf/storage-usage/liquidSurface';

afterEach(() => vi.restoreAllMocks());

it('sloshes once per burst of level changes and pushes against the current tilt', () => {
  const stir = createStir();
  vi.spyOn(Math, 'random').mockReturnValue(0.9);
  kick(stir, 0.1);
  expect(stir.tiltVelocity).toBeGreaterThan(0);
  const first = stir.tiltVelocity;
  kick(stir, 0.5);
  expect(stir.tiltVelocity).toBe(first);
  for (let i = 0; i < 9; i++) stepStir(stir, 0.05);
  // Mid-swing, the next slosh pushes the water back against its tilt.
  expect(stir.tilt).not.toBe(0);
  const before = stir.tiltVelocity;
  kick(stir, 0.5);
  expect(Math.sign(stir.tiltVelocity - before)).toBe(-Math.sign(stir.tilt));
  // No change, no slosh.
  const settled = createStir();
  kick(settled, 0);
  expect(settled.tiltVelocity).toBe(0);
});

it('scales the slosh with the size of the change, within limits', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const small = createStir();
  const large = createStir();
  const huge = createStir();
  kick(small, 0.01);
  kick(large, 0.1);
  kick(huge, 1);
  expect(Math.abs(small.tiltVelocity)).toBeLessThan(Math.abs(large.tiltVelocity));
  expect(huge.tiltVelocity).toBe(-70);
});

it('keeps a bounded number of ripples and lets them fade', () => {
  const stir = createStir();
  for (let i = 0; i < 10; i++) splash(stir, i * 10);
  expect(stir.splashes.map(({ x }) => x)).toEqual([60, 70, 80, 90]);
  for (let i = 0; i < 60; i++) stepStir(stir, 0.05);
  expect(stir.splashes).toHaveLength(0);
});

it('slides toward the pointer unless told to jump there', () => {
  const stir = createStir();
  pointAt(stir, 140);
  stepStir(stir, 0.016);
  expect(stir.x).toBeGreaterThan(70);
  expect(stir.x).toBeLessThan(140);
  expect(stir.velocity).toBeGreaterThan(0);
  pointAt(stir, 0, true);
  expect(stir).toMatchObject({ x: 0, targetX: 0, velocity: 0 });
  stepStir(stir, 0);
  expect(stir.velocity).toBe(0);
});

it('draws a closed surface that starts from the resting path', () => {
  expect(RESTING_PATH).toBe(wavePath(0, 0, createStir()));
  expect(RESTING_PATH).toMatch(/^M-20 .*L160 [-\d.]+V60H-20Z$/);
});
