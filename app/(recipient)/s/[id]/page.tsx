import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/db/prisma';
import { demoEntry, shareLinksOpen } from '@/lib/server/demo';
import { libraryFile } from '@/lib/server/library';
import { getAppUrlFromHeaders } from '@/lib/server/appUrl';
import { mediaUidFromPath } from '@/lib/server/medias/urls';
import { Recipient } from '@/components/shelf/Recipient';
import { mediaEmbed } from '@/lib/server/mediaEmbed';
export const dynamic = 'force-dynamic';

type SharedFileProps = { params: Promise<{ id: string }> };

// Metadata and the viewer must use the same public-only access check, even for owners.
const sharedMedia = cache(async (id: string) => {
  // A demo's links open inside the demo: a signed-out visitor enters it, then comes back here.
  if (!(await shareLinksOpen())) redirect(demoEntry(`/s/${id}`));
  const uid = mediaUidFromPath(id);
  if (!uid) notFound();
  const media = await prisma.media.findFirst({ where: { uid, is_shared: true } });
  if (!media) notFound();
  return media;
});

export async function generateMetadata({ params }: SharedFileProps): Promise<Metadata> {
  const media = await sharedMedia((await params).id);
  const base = await getAppUrlFromHeaders(await headers());
  const file = libraryFile(media, base);
  const embed = mediaEmbed(file);
  return {
    title: file.name,
    description: file.mime,
    openGraph: {
      ...embed.openGraph,
      title: file.name,
      description: file.mime,
      url: file.links.share,
    },
    twitter: { ...embed.twitter, title: file.name, description: file.mime },
  };
}

export default async function SharedFilePage({ params }: SharedFileProps) {
  const media = await sharedMedia((await params).id);
  const file = libraryFile(media);
  file.collections = [];
  file.favorite = false;
  return <Recipient file={file} />;
}
