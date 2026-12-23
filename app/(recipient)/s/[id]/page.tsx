import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { demoEntry, shareLinksOpen } from '@/lib/server/demo';
import { fileUnlockCookieName, sharedFileAccess } from '@/lib/server/fileShares';
import { libraryFile } from '@/lib/server/library';
import { getAppUrlFromHeaders } from '@/lib/server/appUrl';
import { mediaUidFromPath } from '@/lib/server/medias/urls';
import { Recipient } from '@/components/shelf/Recipient';
import { RecipientGate } from '@/components/shelf/RecipientGate';
import { mediaEmbed } from '@/lib/server/mediaEmbed';
export const dynamic = 'force-dynamic';

type SharedFileProps = { params: Promise<{ id: string }> };

// Metadata and the viewer must use the same public-only access check, even for owners.
const sharedFile = cache(async (id: string) => {
  // A demo's links open inside the demo: a signed-out visitor enters it, then comes back here.
  if (!(await shareLinksOpen())) redirect(demoEntry(`/s/${id}`));
  const uid = mediaUidFromPath(id);
  if (!uid) notFound();
  const token = (await cookies()).get(fileUnlockCookieName(uid))?.value;
  const access = await sharedFileAccess(uid, token);
  if (!access) notFound();
  return { uid, ...access };
});

export async function generateMetadata({ params }: SharedFileProps): Promise<Metadata> {
  const access = await sharedFile((await params).id);
  if (access.state !== 'available') {
    const t = await getTranslations('shelf');
    const title = t(access.state === 'expired' ? 'fileExpiredTitle' : 'fileProtectedTitle');
    return {
      title,
      robots: { index: false, follow: false },
      openGraph: { title, type: 'website' },
      twitter: { card: 'summary', title },
    };
  }
  const base = await getAppUrlFromHeaders(await headers());
  const file = libraryFile(access.media, base);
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
  const access = await sharedFile((await params).id);
  if (access.state !== 'available')
    return <RecipientGate kind="file" state={access.state} uid={access.uid} />;
  // Nothing about the owner's library reaches a visitor.
  const file = {
    ...libraryFile(access.media),
    collections: [],
    favorite: false,
    passwordProtected: false,
    expiresAt: null,
  };
  return <Recipient file={file} />;
}
