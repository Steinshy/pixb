/** One file to add, wherever it comes from. */
export type ImportItem = {
  /** Where it was in the source; the same each time the same export is read. */
  key: string;
  name: string;
  size: number;
  crc32: number;
  /** Reads the file when its turn comes. */
  open: () => Promise<Blob>;
  /** When it was taken according to the service, as UTC ISO 8601. */
  captured?: string;
  /** When it last changed, as UTC ISO 8601: its place when nothing says when it was taken. */
  modified?: string;
  favorite: boolean;
  /** Names of the albums it belongs to. */
  albums: string[];
  /** In Google Drive too: the same contents were in both. */
  inDrive?: boolean;
};

export type ImportAlbum = { name: string; description?: string; count: number };
