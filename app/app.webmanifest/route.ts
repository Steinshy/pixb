import { getLocale, getTranslations } from 'next-intl/server';
import { themeBackgrounds } from '@/lib/utils/theme';

const icon = (src: string, size: number, purpose = 'any') => ({
  src,
  sizes: `${size}x${size}`,
  type: 'image/png',
  purpose,
});
const appIcon = icon('/android-chrome-192x192.png?v=2', 192);

// The root layout links this with credentials, so shortcuts follow the visitor's chosen language.
export async function GET() {
  const [lang, t] = await Promise.all([getLocale(), getTranslations('meta')]);
  const shortcut = (name: string, url: string) => ({ name, url, icons: [appIcon] });
  return Response.json(
    {
      // Matches the identity browsers derived before `id` was set, so installed apps stay the same app.
      id: '/',
      name: 'PixB',
      short_name: 'PixB',
      description: t('appDescription'),
      lang,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: themeBackgrounds.light,
      background_color: themeBackgrounds.light,
      icons: [
        appIcon,
        icon('/android-chrome-384x384.png?v=2', 384),
        icon('/icon-512.png?v=2', 512),
        icon('/icon-maskable-512.png', 512, 'maskable'),
      ],
      shortcuts: [
        shortcut(t('favoritesTitle'), '/favorites'),
        shortcut(t('collectionsTitle'), '/collections'),
      ],
    },
    {
      headers: {
        'Content-Type': 'application/manifest+json',
        'Cache-Control': 'private, no-cache',
      },
    },
  );
}
