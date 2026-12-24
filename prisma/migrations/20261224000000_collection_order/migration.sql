-- Where a file stands in its collection once the owner has arranged it. NULL means it was never
-- placed: those come last, newest first, so a new file lands at the end and a collection nobody
-- arranged simply stays newest first.
ALTER TABLE "collection_medias" ADD COLUMN "position" INTEGER;
