import { BlobWriter, configure, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';

configure({ useWebWorkers: false });

/**
 * A ZIP made for a test. Nothing in it comes from a real person's export. `dates` are those of the
 * files in the ZIP, by path; the others have none. `rawDates` are the ones without a time zone.
 * `extraField` is added to every file, by its number.
 */
export async function makeZip(
  files: Record<string, string | object>,
  {
    name = 'takeout-001.zip',
    level = 0,
    dates = {},
    rawDates = {},
    extraField,
  }: {
    name?: string;
    level?: number;
    dates?: Record<string, string>;
    rawDates?: Record<string, number>;
    extraField?: Map<number, Uint8Array>;
  } = {},
): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level });
  for (const [path, content] of Object.entries(files)) {
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    await writer.add(path, new Uint8ArrayReader(new TextEncoder().encode(text)), {
      lastModDate: new Date(dates[path] ?? new Date(1980, 0, 1)),
      extraField,
      ...(path in rawDates && { rawLastModDate: rawDates[path], extendedTimestamp: false }),
    });
  }
  return new File([await writer.close()], name);
}
