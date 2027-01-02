import createNextIntlPlugin from 'next-intl/plugin';
import { networkInterfaces } from 'node:os';

const withNextIntl = createNextIntlPlugin();

// Every path except the routes that send a stored file: those set their own, stricter policy, and
// a header set here would replace it. `/c/<link>/` has the same routes.
const PAGES = '/((?!(?:c/[^/]+/)?(?:raw|dl|thumb|cover|preview|live)/[^/]+/?$).*)';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep local performance builds separate from the running development server.
  distDir: process.env.PIXB_PERF_BUILD === '1' ? '.local/next-pixb/performance' : '.next',
  // Automatically memoizes components, reducing unnecessary re-renders
  reactCompiler: true,
  agentRules: false,
  devIndicators: false,
  compiler: {
    // Strip console.* in production builds (keep errors and warnings)
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
    // Drop test ids from production markup
    reactRemoveProperties:
      process.env.NODE_ENV === 'production' ? { properties: ['^data-testid$'] } : false,
  },
  experimental: {
    // Import only what is used; Next already does this for lucide-react.
    optimizePackageImports: ['formik', 'yup'],
  },
  // Produce a smaller, self-contained production output
  output: 'standalone',
  // The PDF worker is started by path, so tracing can't see it or the engine it loads.
  outputFileTracingIncludes: {
    '/**': [
      './lib/server/medias/pdfPage.worker.mjs',
      './lib/server/medias/documentText.worker.mjs',
      './node_modules/@hyzyla/pdfium/{package.json,*.md}',
      './node_modules/@hyzyla/pdfium/dist/{index.esm.js,pdfium.wasm}',
    ],
  },
  outputFileTracingExcludes: {
    '/**': ['./node_modules/ffmpeg-static/**/*'],
  },
  webpack: (config) => {
    config.infrastructureLogging = {
      ...(config.infrastructureLogging || {}),
      level: 'error',
    };
    config.ignoreWarnings = [
      ...(config.ignoreWarnings || []),
      {
        module: /node_modules\/file-type\/source\/index\.js/,
        message: /Critical dependency: the request of a dependency is an expression/,
      },
    ];
    return config;
  },
  poweredByHeader: false,
  generateBuildId: async () => {
    // Generate a unique build ID to prevent stale Server Action references
    return process.env.BUILD_ID || `build-${Date.now()}`;
  },
  allowedDevOrigins: [
    'localhost',
    '127.0.0.1',
    ...Object.values(networkInterfaces())
      .flat()
      .filter((address) => address?.family === 'IPv4' && !address.internal)
      .map((address) => address.address),
  ],
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        source: PAGES,
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              // React uses eval for its error details in development only.
              `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "font-src 'self' data:",
              "connect-src 'self'",
              "media-src 'self' blob:",
              "frame-ancestors 'self'",
            ].join('; '),
          },
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
  },
};

export default withNextIntl(nextConfig);
