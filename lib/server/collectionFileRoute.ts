import { serveFile, type FileVariant } from '@/lib/server/fileProxy';
import {
  canAccessCollectionMedia,
  collectionUnlockTokenFromRequest,
} from '@/lib/server/collectionShares';
import { logger } from '@/lib/server/logger';
import { fileKind } from '@/lib/server/serializers/library';
import { bareMimeType } from '@/lib/utils/mimeTypes';

export const collectionFileRoute =
  (variant: FileVariant, download = false) =>
  async (
    request: Request,
    context: { params: Promise<{ uid: string; id: string }> },
  ): Promise<Response> => {
    try {
      const { uid, id } = await context.params;
      return await serveFile({
        virtualPath: id,
        variant,
        download,
        request,
        authorize: (media) => {
          const requiresDownloadPermission =
            download ||
            (variant === 'original' &&
              !['image', 'video', 'audio'].includes(fileKind(bareMimeType(media.mime_type))));
          return canAccessCollectionMedia(
            uid,
            media,
            requiresDownloadPermission,
            collectionUnlockTokenFromRequest(request, uid),
          );
        },
      });
    } catch (error) {
      logger.warn({ error }, 'Shared collection file response failed');
      return new Response(null, { status: 404 });
    }
  };
