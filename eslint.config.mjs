import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import nextPlugin from '@next/eslint-plugin-next';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import pixb from './lint/eslint-pixb.mjs';

// PixB's house rules, checked mechanically. They are warnings, which `npm run lint` refuses.
const nativeControls = [
  {
    selector: 'JSXOpeningElement[name.name=/^(textarea|select)$/]',
    message: 'Use the shared animated components instead of a native control.',
  },
  {
    selector:
      "JSXOpeningElement[name.name='input']:not(:has(JSXAttribute[name.name='type'][value.value=/^(file|hidden)$/]))",
    message: 'Use the shared animated components instead of a native control.',
  },
];
const hardcodedText = [
  {
    // The brand name and code samples are not translated.
    selector:
      'JSXText[value=/[A-Za-z]{2,}/]:not([value=/^[^A-Za-z]*PixB[^A-Za-z]*$/]):not(JSXElement[openingElement.name.name=/^(code|kbd|pre)$/] > JSXText)',
    message: 'Visible text goes through next-intl, in English and French.',
  },
  {
    selector:
      "JSXAttribute[name.name=/^(aria-label|title|placeholder|alt)$/] > Literal[value=/[A-Za-z]{2,}/]:not([value='PixB'])",
    message: 'Visible text goes through next-intl, in English and French.',
  },
];
// Safari before 16.4 can't read this, and then the whole script of the page doesn't load.
const lookbehind = [
  {
    selector: 'Literal[regex.pattern=/\\(\\?<[=!]/]',
    message: 'Older Safari cannot load a lookbehind, (?<=…) or (?<!…), in browser code.',
  },
];
export default defineConfig(
  // Global ignores
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'out/**',
      'build/**',
      'next-env.d.ts',
      'storage/**',
      '.local/**',
    ],
  },

  // Base JavaScript config
  js.configs.recommended,

  // TypeScript configs
  ...tseslint.configs.recommended,

  // Next.js config
  {
    plugins: {
      '@next/next': nextPlugin,
    },
    rules: {
      ...nextPlugin.configs['core-web-vitals'].rules,
    },
  },

  // Global config for all files
  {
    files: ['**/*.{js,mjs,cjs,ts,jsx,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parser: tseslint.parser,
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2021,
        React: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: {
      // TypeScript rules
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-require-imports': 'off',
      'no-undef': 'off', // TypeScript handles this

      // General rules
      'no-useless-escape': 'warn',
      'no-empty': 'warn',
      'no-useless-assignment': 'off',
      'no-console': 'off', // Allow console in this project
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },

  // PixB's house rules. Each file group lists every selector it needs, because a later
  // no-restricted-syntax entry replaces an earlier one instead of merging with it.
  {
    files: ['components/**/*.tsx', 'app/**/*.tsx'],
    ignores: ['components/ui/**'],
    rules: { 'no-restricted-syntax': ['warn', ...nativeControls, ...hardcodedText, ...lookbehind] },
  },
  {
    files: ['components/ui/**/*.tsx'],
    rules: { 'no-restricted-syntax': ['warn', ...hardcodedText, ...lookbehind] },
  },
  {
    files: ['components/**/*.ts', 'lib/{contexts,hooks,import,utils}/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['warn', ...lookbehind] },
  },
  {
    files: ['app/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'],
    plugins: { pixb },
    rules: { 'pixb/bounded-find-many': 'warn' },
  },
  {
    // Standard buttons use the shared button components.
    files: ['components/**/*.tsx', 'app/**/*.tsx'],
    ignores: ['components/ui/**'],
    plugins: { pixb },
    rules: { 'pixb/shared-buttons': 'warn' },
  },
  {
    // A component past ~200 lines is a sign to rethink the design.
    files: ['components/**/*.tsx', 'app/**/*.tsx'],
    rules: { 'max-lines': ['warn', { max: 200, skipBlankLines: true, skipComments: true }] },
  },
);
