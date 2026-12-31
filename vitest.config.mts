import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': import.meta.dirname } },
  test: {
    // Exercise the real TUS metadata conversion while mocking only its HTTP transport.
    server: { deps: { inline: ['@uppy/tus'] } },
    environment: 'node',
    globals: true,
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reportsDirectory: '.local/coverage',
      reporter: ['text', ['html', { skipEmpty: true }], 'lcovonly', 'json-summary'],
      thresholds: {
        statements: 90,
        branches: 90,
        functions: 90,
        lines: 90,
      },
      include: [
        'app/**/*.{ts,tsx}',
        'components/**/*.{ts,tsx}',
        'i18n/**/*.{ts,tsx}',
        'instrumentation.ts',
        'lib/**/*.{ts,tsx}',
        'proxy.ts',
      ],
      exclude: ['app/**/{loading,error,layout}.tsx'],
    },
  },
});
