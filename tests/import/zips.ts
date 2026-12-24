import { BlobWriter, configure, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';

configure({ useWebWorkers: false });

/** A ZIP made for a test. Nothing in it comes from a real person's export. */
export async function makeZip(
  files: Record<string, string | object>,
  { name = 'takeout-001.zip', level = 0 } = {},
): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level });
  for (const [path, content] of Object.entries(files)) {
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    await writer.add(path, new Uint8ArrayReader(new TextEncoder().encode(text)));
  }
  return new File([await writer.close()], name);
}
