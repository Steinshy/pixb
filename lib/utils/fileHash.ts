const CHUNK_BYTES = 1024 * 1024;

/**
 * SHA-256 of a file on this device, read piece by piece so a large video never fills the memory.
 * The browser's own hashing can't do that, and is missing altogether on plain HTTP addresses.
 */
export async function fileHash(file: Blob, cancelled = () => false): Promise<string | null> {
  const [{ sha256 }, { bytesToHex }] = await Promise.all([
    import('@noble/hashes/sha2.js'),
    import('@noble/hashes/utils.js'),
  ]);
  const hash = sha256.create();
  for (let start = 0; start < file.size; start += CHUNK_BYTES) {
    if (cancelled()) return null;
    hash.update(new Uint8Array(await file.slice(start, start + CHUNK_BYTES).arrayBuffer()));
  }
  return bytesToHex(hash.digest());
}
