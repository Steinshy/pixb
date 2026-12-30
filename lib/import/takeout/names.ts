// Google Takeout writes a photo's details in a JSON file beside it, whose name only resembles the
// photo's: a suffix that gets cut short, numbers that move, names cut at a fixed length.

const SUFFIX = 'supplemental-metadata';
const NAME_MAX = 46;
// Edited copies end in a word in the account's language, sometimes cut short too.
const EDITED = [
  'edited',
  'effects',
  'smile',
  'mix',
  'edytowane',
  'bearbeitet',
  'bewerkt',
  '編集済み',
  'modificato',
  'modifié',
  'ha editado',
  'editat',
  'editado',
].map((word) => word.normalize('NFC'));
const VIDEO = /\.(mp4|mov|m4v|mp)$/;

const bytes = (text: string) => new TextEncoder().encode(text).length;
const plain = (name: string) => name.normalize('NFC').toLowerCase();
const numbered = (name: string, number = '') => `${name}\0${number}`;

/** `IMG_1(2).jpg` → `IMG_1`, `(2)`, `.jpg` */
function parts(name: string) {
  const [, stem, number = '', extension = ''] = /^(.*?)(\(\d+\))?(\.[^.]*)?$/s.exec(name)!;
  return { stem, number, extension };
}

/** Finds the details of each media file of one folder. */
export class SidecarNames<T> {
  private readonly details = new Map<string, T>();
  private readonly media = new Map<string, string[]>();

  /** `mediaNames`: every other file of the folder, to find the photo a clip belongs to. */
  constructor(sidecars: Iterable<[name: string, details: T]>, mediaNames: Iterable<string>) {
    for (const [name, details] of sidecars) {
      const json = plain(name).replace(/\.json$/, '');
      const [, base, number] = /^(.*?)(\(\d+\))?$/s.exec(json)!;
      const dot = base.lastIndexOf('.');
      const photo = dot > 0 && SUFFIX.startsWith(base.slice(dot + 1)) ? base.slice(0, dot) : base;
      // An exact name wins over one that was only taken apart to fit.
      this.details.set(numbered(json), details);
      if (!this.details.has(numbered(photo, number)))
        this.details.set(numbered(photo, number), details);
    }
    for (const name of mediaNames) {
      const key = plain(name).replace(/\.[^.]*$/, '');
      this.media.set(key, [...(this.media.get(key) ?? []), name]);
    }
  }

  /** The details written for exactly this file. */
  own(name: string): T | undefined {
    const file = plain(name);
    const { stem, number, extension } = parts(file);
    const unnumbered = stem + extension;
    const found =
      this.details.get(numbered(file)) ??
      (number ? this.details.get(numbered(unnumbered, number)) : undefined);
    if (found) return found;
    // The JSON name was cut inside the photo's own name, at 46 characters or bytes.
    for (
      let cut = unnumbered.slice(0, NAME_MAX);
      bytes(cut) > NAME_MAX - 4;
      cut = cut.slice(0, -1)
    ) {
      const details = this.details.get(numbered(cut, number));
      if (details) return details;
    }
    return undefined;
  }

  /** The details of the photo this file was made from: its edited copy, or its moving part. */
  borrowed(name: string): T | undefined {
    const file = plain(name);
    const { stem, number, extension } = parts(file);
    const dash = stem.lastIndexOf('-');
    const word = stem.slice(dash + 1);
    const sources: string[] = [];
    if (dash > 0 && word && EDITED.some((edited) => edited.startsWith(word))) {
      const original = stem.slice(0, dash) + number;
      const details = this.own(original + extension);
      if (details) return details;
      // The edited copy of a HEIC photo can be a JPEG.
      sources.push(original);
    }
    // `IMG_1.mp4` goes with `IMG_1.heic`, and `PXL_1.mp` with `PXL_1.mp.jpg`.
    if (VIDEO.test(file)) sources.push(file.replace(VIDEO, ''), file);
    for (const source of sources)
      for (const photo of this.media.get(source) ?? []) {
        const details = this.own(photo);
        if (details) return details;
      }
    return undefined;
  }
}
