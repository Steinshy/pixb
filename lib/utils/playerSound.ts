export type PlayerSound = { volume: number; muted: boolean };

const KEY = 'pixb-player-sound';

/** The volume last chosen on this device, so the next file starts where this one left off. */
export function readPlayerSound(): PlayerSound | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PlayerSound | null;
    if (!saved || typeof saved.volume !== 'number' || !(saved.volume >= 0 && saved.volume <= 1))
      return null;
    return { volume: saved.volume, muted: saved.muted === true };
  } catch {
    return null;
  }
}

export function savePlayerSound(sound: PlayerSound) {
  try {
    localStorage.setItem(KEY, JSON.stringify(sound));
  } catch {
    // Storage can be blocked: the choice then lasts for this file only.
  }
}
