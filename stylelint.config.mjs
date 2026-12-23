// PixB's house rules, checked mechanically. They are warnings, which `npm run lint` refuses.

// A shadow with a non-zero blur radius is a glow. Zero-blur inset borders stay allowed.
const blurredShadow =
  '/(?:^|,)\\s*(?:inset\\s+)?-?[\\d.]+[a-z%]*\\s+-?[\\d.]+[a-z%]*\\s+(?!0(?:[a-z%]*)?(?:\\s|,|$))[\\d.]+/i';
const glow = {
  'box-shadow': [blurredShadow],
  'text-shadow': [blurredShadow],
  '/^(-webkit-)?filter$/': ['/drop-shadow\\(/i'],
};

// Transitions take their durations and curves from the motion tokens in styles/motion.css.
// Keyframe animations (the liquid heart, loaders) keep their own choreography.
const rawTime = '/(?:^|[\\s,(])\\d*\\.?\\d+m?s(?=$|[\\s,)])/';
const rawCurve = '/cubic-bezier\\(|steps\\(|(?:^|[\\s,])ease(?:-in|-out|-in-out)?(?=$|[\\s,])/';
const motion = {
  '/^transition(-duration|-timing-function)?$/': [rawTime, rawCurve],
};

function message(property) {
  return /shadow|filter/.test(property)
    ? 'No glow: use crisp borders, flat surfaces and motion instead.'
    : 'Use the shared motion tokens (--motion-*) instead of a raw duration or curve.';
}

export default {
  plugins: [
    './lint/stylelint-pixb.mjs',
    './lint/stylelint-single-focus.mjs',
    './lint/stylelint-shared-states.mjs',
    './lint/stylelint-no-text-nudge.mjs',
  ],
  ignoreFiles: ['site/**', 'node_modules/**', '.next*/**', 'coverage/**', 'storage/**'],
  defaultSeverity: 'warning',
  rules: {
    'pixb/no-hover-scale': true,
    'pixb/single-focus-indicator': true,
    'pixb/shared-interaction-states': true,
    'pixb/no-text-nudge': true,
    'declaration-property-value-disallowed-list': [{ ...glow, ...motion }, { message }],
  },
  overrides: [
    {
      // The motion tokens and the transitions built from them live here.
      files: ['styles/motion.css'],
      rules: { 'declaration-property-value-disallowed-list': [glow, { message }] },
    },
    {
      // The one shared hover, focus and press rule.
      files: ['styles/interactions.css'],
      rules: { 'pixb/shared-interaction-states': null },
    },
  ],
};
