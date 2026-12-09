import { collectionFileRoute } from '@/lib/server/collectionFileRoute';
export const GET = collectionFileRoute('original', true);
export const HEAD = GET;
