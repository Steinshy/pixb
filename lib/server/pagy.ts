export type PagyMeta = {
  limit: number;
  count: number;
  page: number;
  pages: number;
};

/** The page a request asks for; the first one when it asks for something that isn't a page. */
export function pageNumber(params: URLSearchParams): number {
  const value = Number(params.get('page') || 1);
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, 100000) : 1;
}

export function buildPagy(count: number, page: number, limit: number): PagyMeta {
  const safeLimit = Math.max(1, limit);
  const safePage = Math.max(1, page);
  const pages = Math.max(1, Math.ceil(count / safeLimit));

  return {
    limit: safeLimit,
    count,
    page: safePage,
    pages,
  };
}
