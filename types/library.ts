export type FileKind = 'image' | 'video' | 'audio' | 'document' | 'other';
export type MediaDisplayFile = {
  id: string;
  name: string;
  mime: string;
  size: string;
  createdAt: string;
  kind: FileKind;
  /** How big a photo or video looks, after rotation; null when unknown or not visual. */
  dimensions?: { width: number; height: number } | null;
  /** A text file's first lines, only in the files a page opens with; its tile reads the others. */
  textStart?: string;
  links: {
    original: string;
    download: string | null;
    thumbnail: string | null;
    poster: string | null;
    preview: string | null;
    /** The moving part of a Live Photo; null for every other file. */
    live: string | null;
  };
};
export type PublicCollectionFile = MediaDisplayFile;
/** Where a search found a document by its text: the words, and what stands around them. */
export type TextMatch = { before: string; match: string; after: string };
export type LibraryFile = Omit<MediaDisplayFile, 'links'> & {
  /** The date the library sorts by: when it was taken, else uploaded. */
  timelineAt: string;
  favorite: boolean;
  shared: boolean;
  /** Limits of its share link, which is what expires: the file itself stays. */
  passwordProtected: boolean;
  expiresAt: string | null;
  collections: string[];
  /** Only in search results found by their text, not their name. */
  textMatch?: TextMatch;
  links: {
    original: string;
    download: string;
    thumbnail: string | null;
    poster: string | null;
    preview: string | null;
    live: string | null;
    share: string;
  };
};
export type CollectionPreview = { id: string; kind: FileKind; thumbnail: string | null };
export type LibraryCollection = {
  id: string;
  name: string;
  description: string | null;
  count: number;
  cover: string | null;
  previews: CollectionPreview[];
  shared: boolean;
  shareUrl: string | null;
  allowDownload: boolean;
  passwordProtected: boolean;
  expiresAt: string | null;
  coverMediaId: string | null;
};
export type PublicCollection = {
  uid: string;
  name: string;
  description: string | null;
  count: number;
  files: PublicCollectionFile[];
  nextCursor: string | null;
  hasMore: boolean;
  allowDownload: boolean;
  // The chosen cover, shown as the page banner. Absent unless the owner set one.
  cover: string | null;
  // What a pasted link embeds: the chosen cover, else the first image, else the first video.
  preview: PublicCollectionFile | null;
};
/** How many files a month holds; the month is "2026-12". */
export type LibraryMonth = { month: string; count: number };
/**
 * `newest` and `oldest` go by the date taken, `added` by the upload, latest first. `custom` is a
 * collection's own order, as its owner arranged it.
 */
export type LibraryOrder = 'newest' | 'oldest' | 'added' | 'custom';
export type LibraryPage = {
  files: LibraryFile[];
  page: number;
  hasMore: boolean;
  total: number;
  /** Only when files are by date: the months on this page, each counted whole. */
  months?: LibraryMonth[];
  /** Only for a collection: whether its owner arranged it. */
  arranged?: boolean;
};
export type CollectionPage = {
  collections: LibraryCollection[];
  page: number;
  hasMore: boolean;
  total: number;
  /** How many files are waiting in Recently deleted. */
  deletedFiles: number;
};
// The active collection is present only on a collection's own page.
export type InitialLibraryData = {
  page: LibraryPage;
  /** The order this device remembered, which the page is in. */
  order?: LibraryOrder;
  collection?: LibraryCollection;
};
