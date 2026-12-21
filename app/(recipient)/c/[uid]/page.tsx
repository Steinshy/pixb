import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { RecipientCollection } from '@/components/shelf/RecipientCollection';
import { RecipientCollectionGate } from '@/components/shelf/RecipientCollectionGate';
import { getAppUrlFromHeaders } from '@/lib/server/appUrl';
import { mediaEmbed } from '@/lib/server/mediaEmbed';
import { demoEntry, shareLinksOpen } from '@/lib/server/demo';
import {
  collectionUnlockCookieName,
  getPublicCollectionAccess,
} from '@/lib/server/collectionShares';

export const dynamic = 'force-dynamic';

type SharedCollectionProps = { params: Promise<{ uid: string }> };

const sharedCollection = cache(async (uid: string) => {
  // A demo's links open inside the demo: a signed-out visitor enters it, then comes back here.
  if (!(await shareLinksOpen())) redirect(demoEntry(`/c/${uid}`));
  const token = (await cookies()).get(collectionUnlockCookieName(uid))?.value;
  const access = await getPublicCollectionAccess(uid, null, token);
  if (!access) notFound();
  return access;
});

export async function generateMetadata({ params }: SharedCollectionProps): Promise<Metadata> {
  const access = await sharedCollection((await params).uid);
  const t = await getTranslations('shelf');
  if (access.state !== 'available') {
    const title = t(
      access.state === 'expired' ? 'collectionExpiredTitle' : 'collectionProtectedTitle',
    );
    return {
      title,
      referrer: 'no-referrer',
      robots: { index: false, follow: false },
      openGraph: { title, type: 'website' },
      twitter: { card: 'summary', title },
    };
  }
  // A pasted collection link embeds real media, exactly like a pasted file link.
  const collection = access.collection;
  const embed = collection.preview
    ? mediaEmbed(collection.preview, await getAppUrlFromHeaders(await headers()))
    : null;
  const text = {
    title: collection.name,
    ...(collection.description ? { description: collection.description } : {}),
  };
  return {
    ...text,
    referrer: 'no-referrer',
    openGraph: { type: 'website', ...embed?.openGraph, ...text },
    twitter: { card: 'summary', ...embed?.twitter, ...text },
  };
}

export default async function SharedCollectionPage({ params }: SharedCollectionProps) {
  const uid = (await params).uid;
  const access = await sharedCollection(uid);
  return access.state === 'available' ? (
    <RecipientCollection collection={access.collection} />
  ) : (
    <RecipientCollectionGate state={access.state} uid={uid} />
  );
}
