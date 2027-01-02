// The largest ID a database column holds; anything beyond it would fail in the query.
const MAX_ID = 9223372036854775807n;

export function parseBigInt(value: string | null | undefined): bigint | null {
  if (!value) return null;
  try {
    const id = BigInt(value);
    return id > MAX_ID || id < -MAX_ID ? null : id;
  } catch {
    return null;
  }
}
