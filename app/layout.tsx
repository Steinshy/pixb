import '@/styles/index.css';
// Load the shared shell's module styles with the document, not during hydration.
import '@/components/shelf/StorageUsage.module.css';
import { cookies } from 'next/headers';
import { getLocale, getMessages } from 'next-intl/server';
import { NextIntlClientProvider } from 'next-intl';
import { RootThemeProvider } from '@/components/providers/RootThemeProvider';
import { getPageAuth } from '@/lib/server/pageAuth';
import { getSiteMetadata } from '@/lib/server/pageMetadata';
import { isThemeMode, themeBackgrounds } from '@/lib/utils/theme';

// Color the browser canvas before the stylesheet and application are ready.
const earlyThemeStyles = `
  :root { color-scheme: light; background-color: var(--page, ${themeBackgrounds.light}); }
  :root[data-theme='dark'] { color-scheme: dark; background-color: var(--page, ${themeBackgrounds.dark}); }
`;
const initializeSystemTheme = `
  (() => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name="theme-color"]').content =
      dark ? '${themeBackgrounds.dark}' : '${themeBackgrounds.light}';
  })();
`;
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};
export async function generateMetadata() {
  return {
    ...(await getSiteMetadata()),
    icons: {
      icon: [
        { url: '/favicon.svg?v=2', type: 'image/svg+xml', sizes: 'any' },
        { url: '/favicon-32x32.png?v=2', type: 'image/png', sizes: '32x32' },
        { url: '/favicon-16x16.png?v=2', type: 'image/png', sizes: '16x16' },
      ],
      shortcut: '/favicon.ico?v=2',
      apple: { url: '/apple-touch-icon.png?v=3', sizes: '180x180' },
    },
  };
}
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, messages, cookieStore] = await Promise.all([
    getLocale(),
    getMessages(),
    cookies(),
  ]);
  const stored = cookieStore.get('pixb_theme')?.value;
  const accountTheme =
    !isThemeMode(stored) && cookieStore.has('pixb_session')
      ? (await getPageAuth())?.user?.theme
      : undefined;
  const theme = isThemeMode(stored) ? stored : isThemeMode(accountTheme) ? accountTheme : 'system';
  return (
    <html
      lang={locale}
      data-theme={theme === 'system' ? undefined : theme}
      className={theme === 'dark' ? 'dark' : undefined}
      suppressHydrationWarning
    >
      <head>
        <meta name="theme-color" content={themeBackgrounds[theme === 'dark' ? 'dark' : 'light']} />
        {/* Browsers omit cookies from manifest requests by default, which would lose the language. */}
        <link rel="manifest" href="/app.webmanifest" crossOrigin="use-credentials" />
        <style>{earlyThemeStyles}</style>
        {theme === 'system' && (
          <script dangerouslySetInnerHTML={{ __html: initializeSystemTheme }} />
        )}
        <link
          rel="preload"
          href="/fonts/source-sans-3.latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/lora.latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <RootThemeProvider initialTheme={theme}>{children}</RootThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
