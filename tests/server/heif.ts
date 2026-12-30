export type HeifShape = {
  iinfVersion?: 0 | 1;
  infeVersion?: 1 | 2 | 3;
  ilocVersion?: 0 | 1 | 2;
  /** Bytes of the offsets and lengths, and of the base offset (none when 0). */
  wide?: 4 | 8;
  base?: 0 | 4;
  /** 1 means the item is stored inside the meta box, not at a place in the file. */
  method?: 0 | 1;
  extents?: number;
  /** How the meta box says its size: plainly, in 64 bits, or "up to the end of the file". */
  metaSize?: 'plain' | '64-bit' | 'rest';
  without?: 'iinf' | 'iloc' | 'exif item' | 'exif place';
  itemLength?: number;
  tiffAt?: number;
};

// The smallest HEIF container with an Exif item: ftyp, meta (iinf + iloc), and the item bytes.
export function heifWithExif(tiff: Buffer, shape: HeifShape = {}): Buffer {
  const { iinfVersion = 0, infeVersion = 2, ilocVersion = 1, wide = 4, base = 0 } = shape;
  const { method = 0, extents = 1, metaSize = 'plain', without, tiffAt = 6 } = shape;
  const uint = (value: number, bytes: number) => {
    const b = Buffer.alloc(bytes);
    if (bytes) b.writeUIntBE(value, Math.max(0, bytes - 6), Math.min(bytes, 6));
    return b;
  };
  const u16 = (value: number) => uint(value, 2);
  const u32 = (value: number) => uint(value, 4);
  const box = (type: string, ...parts: Buffer[]) => {
    const body = Buffer.concat(parts);
    return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'latin1'), body]);
  };
  const full = (version: number) => Buffer.from([version, 0, 0, 0]);
  const infe = (id: number, type: string) =>
    box(
      'infe',
      full(infeVersion),
      uint(id, infeVersion === 3 ? 4 : 2),
      u16(0),
      Buffer.from(`${type}\0`, 'latin1'),
    );
  // The Exif item: offset to the TIFF header (6, past "Exif\0\0"), then the EXIF block.
  const item = Buffer.concat([u32(tiffAt), Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const build = (offset: number) => {
    const names = [infe(1, 'hvc1'), ...(without === 'exif item' ? [] : [infe(2, 'Exif')])];
    const iinf = box('iinf', full(iinfVersion), uint(names.length, iinfVersion ? 4 : 2), ...names);
    const idBytes = ilocVersion === 2 ? 4 : 2;
    const entry = (id: number, at: number, length: number) =>
      Buffer.concat([
        uint(id, idBytes),
        ...(ilocVersion ? [u16(method)] : []),
        u16(0),
        uint(base && 10, base),
        u16(extents),
        // Later extents hold the rest of an item; only the first one says where it starts.
        ...Array.from({ length: extents }, (_, i) => [
          uint(i ? 1 : at - (base && 10), wide),
          uint(i ? 1 : length, wide),
        ]).flat(),
      ]);
    const places = [
      entry(1, 10, 0),
      ...(without === 'exif place' ? [] : [entry(2, offset, shape.itemLength ?? item.length)]),
    ];
    const iloc = box(
      'iloc',
      full(ilocVersion),
      u16((wide << 12) | (wide << 8) | (base << 4)),
      uint(places.length, idBytes),
      ...places,
    );
    const children = [
      full(0),
      ...(without === 'iinf' ? [] : [iinf]),
      ...(without === 'iloc' ? [] : [iloc]),
    ];
    const meta = box('meta', ...children);
    if (metaSize === 'rest') meta.writeUInt32BE(0);
    return Buffer.concat([
      box('ftyp', Buffer.from('heicmif1', 'latin1')),
      metaSize === '64-bit'
        ? Buffer.concat([u32(1), Buffer.from('meta'), uint(meta.length + 8, 8), ...children])
        : meta,
    ]);
  };
  const head = build(10);
  return Buffer.concat([build(head.length), item]);
}
