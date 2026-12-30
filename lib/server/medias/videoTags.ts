import { runFfprobe } from '@/lib/server/medias/storage';

const TAGS = [
  'com.apple.quicktime.creationdate',
  'com.apple.quicktime.content.identifier',
  'creation_time',
];

/** The container's own tags PixB uses, as ffprobe prints them. */
export async function readVideoTags(
  sourcePath: string,
): Promise<Record<string, string | undefined>> {
  const output = await runFfprobe(sourcePath, [
    '-show_entries',
    `format_tags=${TAGS.join(',')}`,
    '-of',
    'json',
  ]);
  if (!output) return {};
  return (JSON.parse(output) as { format?: { tags?: Record<string, string> } }).format?.tags ?? {};
}
