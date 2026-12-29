import type { ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
import type { LibraryCollection } from '@/types/library';

export function LibraryIntro({
  favorites,
  collectionId,
  activeCollection,
  children,
}: {
  favorites: boolean;
  collectionId?: string;
  activeCollection?: LibraryCollection;
  /** What sits at the end of the title's line. */
  children: ReactNode;
}) {
  const t = useTranslations('shelf');
  const title = collectionId
    ? activeCollection?.name || t('collections')
    : favorites
      ? t('favorites')
      : t('library');
  return (
    <section className="intro">
      {collectionId && (
        <Link className="text-button" href="/collections">
          <ArrowLeft size={14} />
          {t('collections')}
        </Link>
      )}
      <div className="intro-title">
        <h1
          className={collectionId ? 'collection-title' : undefined}
          title={collectionId ? title : undefined}
        >
          {title}
        </h1>
        {children}
      </div>
      {collectionId && activeCollection?.description && (
        <p className="collection-description">{activeCollection.description}</p>
      )}
      {favorites && <p>{t('favoritesIntro')}</p>}
    </section>
  );
}
