/**
 * Physics for the "Add files" liquid. Everything is in the SVG's 140×44 viewBox space and
 * integrated in real seconds, so it runs the same at any frame rate.
 */

export const WAVE_WIDTH = 140;
const CENTER = WAVE_WIDTH / 2;
const AMPLITUDE = 2.65;
const CHAOS = 0.7;
const SPLASH_LIFETIME = 2.5;
const MAX_SPLASHES = 4;
/** Level changes closer together than this slosh once, not on every tick. */
const KICK_COOLDOWN = 0.4;

type Splash = { x: number; age: number };

export type Stir = {
  targetX: number;
  x: number;
  velocity: number;
  hover: boolean;
  focus: boolean;
  dragging: boolean;
  strength: number;
  boost: number;
  drag: number;
  /** Surface tilt at the edges, driven by a damped spring so it overshoots softly. */
  tilt: number;
  tiltVelocity: number;
  sinceKick: number;
  splashes: Splash[];
};

export function createStir(): Stir {
  return {
    targetX: CENTER,
    x: CENTER,
    velocity: 0,
    hover: false,
    focus: false,
    dragging: false,
    strength: 0,
    boost: 0,
    drag: 0,
    tilt: 0,
    tiltVelocity: 0,
    sinceKick: KICK_COOLDOWN,
    splashes: [],
  };
}

/** Frame-rate independent approach toward a target. */
const approach = (value: number, target: number, rate: number, dt: number) =>
  value + (target - value) * (1 - Math.exp(-rate * dt));

/** Advances the interaction state by dt seconds. */
export function stepStir(s: Stir, dt: number) {
  const previousX = s.x;
  s.x = approach(s.x, s.targetX, 9, dt);
  s.velocity = approach(s.velocity, dt ? (s.x - previousX) / dt : 0, 6, dt);
  s.strength = approach(s.strength, s.hover ? 1 : 0, s.hover ? 4 : 2, dt);
  s.boost = approach(s.boost, s.focus ? 1 : 0, s.focus ? 4 : 2, dt);
  s.drag = approach(s.drag, s.dragging ? 1 : 0, s.dragging ? 5 : 2.5, dt);
  // Water rises on the cursor's side, like a glass tipped toward it.
  const tiltTarget = s.hover ? ((s.x - CENTER) / CENTER) * 3.5 * s.strength : 0;
  s.tiltVelocity += (tiltTarget - s.tilt) * 60 * dt;
  s.tiltVelocity *= Math.exp(-3.2 * dt);
  s.tilt += s.tiltVelocity * dt;
  s.sinceKick += dt;
  s.splashes = s.splashes
    .map((splash) => ({ ...splash, age: splash.age + dt }))
    .filter((splash) => splash.age < SPLASH_LIFETIME);
}

/** Moves the hover center; `jump` starts there instead of sliding in from the last spot. */
export function pointAt(s: Stir, x: number, jump = false) {
  s.targetX = x;
  if (jump) {
    s.x = x;
    s.velocity = 0;
  }
}

export function splash(s: Stir, x = CENTER) {
  s.splashes = [...s.splashes.slice(1 - MAX_SPLASHES), { x, age: 0 }];
}

/** Sloshes the water after the level changes by `delta` (a fraction of the button's height). */
export function kick(s: Stir, delta: number) {
  if (!delta || s.sinceKick < KICK_COOLDOWN) return;
  s.sinceKick = 0;
  const direction = s.tilt === 0 ? (Math.random() < 0.5 ? -1 : 1) : -Math.sign(s.tilt);
  s.tiltVelocity += direction * 70 * Math.min(Math.max(Math.abs(delta) * 6, 0.35), 1);
}

/** Quasi-periodic surface: incommensurate sines never line up into a visible loop. */
function surface(x: number, t: number, seed: number, amplitude: number, chaos: number) {
  // A slow swell so the wave height breathes instead of staying constant.
  const swell = 1 + chaos * 0.45 * Math.sin(t * 0.37 + seed) * Math.sin(t * 0.23 + seed * 2.1);
  const base =
    Math.sin(x * 0.045 + t * 1.1 + seed) +
    Math.sin(x * 0.083 - t * 0.71 + seed * 1.7) * 0.55 * chaos +
    Math.sin(x * 0.161 + t * 1.93 + seed * 0.4) * 0.25 * chaos;
  return base * amplitude * swell;
}

/** Pointer displacement: a local chop, a wake ahead of motion, and press ripples. */
function disturbance(px: number, t: number, s: Stir) {
  const dx = px - s.x;
  const near = Math.exp(-((dx / 24) ** 2));
  const chop = s.strength * near * AMPLITUDE * 0.9 * Math.sin(px * 0.14 - t * 3.4);
  // Water piles up ahead of a moving cursor and dips behind it.
  const wake = -s.velocity * 0.012 * (dx / 24) * near;
  let ripple = 0;
  for (const { x, age } of s.splashes) {
    const front = Math.abs(px - x) - age * 75;
    ripple +=
      AMPLITUDE *
      1.6 *
      Math.exp(-age * 1.6) *
      Math.exp(-((front / 22) ** 2)) *
      Math.cos(front * 0.16);
  }
  return chop + wake + ripple;
}

/** One closed liquid layer. `depth` scales the surface, `weight` how much the pointer moves it. */
export function wavePath(t: number, seed: number, s: Stir, depth = 1, weight = 1) {
  const amplitude = AMPLITUDE * depth * (1 + s.boost * 0.6 + s.drag * 0.7);
  const chaos = CHAOS + s.drag * 0.6;
  let d = '';
  for (let x = -20; x <= WAVE_WIDTH + 20; x += 5) {
    const y =
      2 +
      surface(x, t, seed, amplitude, chaos) +
      weight * disturbance(x, t, s) -
      s.tilt * ((x - CENTER) / CENTER) -
      s.drag * 3;
    d += `${x === -20 ? 'M' : 'L'}${x} ${y.toFixed(2)}`;
  }
  return `${d}V60H-20Z`;
}

/** The server-rendered surface, shown until the first frame is drawn. */
export const RESTING_PATH = wavePath(0, 0, createStir());
