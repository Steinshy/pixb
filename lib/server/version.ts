import release from '@/package.json';

/** The running release, such as "1.4.0". Shown to signed-in people only, never to visitors. */
export const APP_VERSION: string = release.version;
